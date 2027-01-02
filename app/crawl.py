from __future__ import annotations

import re
from datetime import datetime, timedelta
from typing import Any

from . import store
from .agent import SOURCE_PLAN, _summarize_hotspots
from .logutil import get_logger, log_items
from .notify import notify_hotspots
from .tools import (
    FRESHNESS_DAYS,
    analyze_hotspots,
    drop_seen_hotspots,
    enrich_hotspot_engagement,
    expand_query,
    generate_report,
    merge_search_items,
    published_datetime,
    search_source,
    select_monitor_items,
)

logger = get_logger()

DEFAULT_KEYWORDS = ["AI", "大模型", "DeepSeek", "Claude", "智能体"]


def parse_keywords(raw: str | None) -> list[str]:
    items = []
    for part in (raw or "").replace("，", ",").split(","):
        keyword = part.strip()
        if keyword and keyword not in items:
            items.append(keyword)
    return items or list(DEFAULT_KEYWORDS)


def _merge_items(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return merge_search_items(items)


def trend_candidates(keyword: str, items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    cutoff = datetime.now() - timedelta(days=FRESHNESS_DAYS)
    candidates = []
    for item in items:
        if "comment_sample" not in item or not re.fullmatch(
            r"https://(?:www\.bilibili\.com/video/BV[A-Za-z0-9]{10}|news\.ycombinator\.com/item\?id=[0-9]{1,20})",
            item.get("url", ""),
        ):
            continue
        published = published_datetime(item)
        if published and published < cutoff:
            continue
        # The short topic "AI" must not trigger alerts for e.g. "airstrikes".
        if keyword.lower() == "ai" and not re.search(
            r"(?<![a-z])ai(?![a-z])|openai|人工智能", f"{item['title']} {item.get('content', '')}", re.I
        ):
            continue
        candidates.append(dict(item, topic=keyword))
    return [item for item in analyze_hotspots(keyword, candidates)["items"] if item["keyword_mentioned"]]


async def track_trends(user_id: int, job_id: int, keywords: list[str], samples: dict,
                       settings: dict[str, str]) -> int:
    missing = store.trend_rechecks(user_id, keywords, set(samples))
    if missing:
        await enrich_hotspot_engagement(missing)
        samples.update({item["url"]: item for item in missing if "comment_sample" in item})
    alerts = store.save_trends(user_id, job_id, samples)
    if alerts and settings.get("notify_enabled") == "true" and settings.get("notify_min_importance") != "urgent":
        body = "\n\n".join(
            f"{a['title']}\n评论增速 {a['rate']:.1f} 条/小时，历史基线 {a['baseline']:.1f} 条/小时\n{a['url']}"
            for a in alerts
        )
        store.create_notification(
            title=f"升温预警：{len(alerts)} 条讨论加速", content=body,
            channel="inbox", status="unread", user_id=user_id,
        )
    return len(alerts)


async def crawl_keyword(keyword: str) -> dict[str, Any]:
    queries = expand_query(keyword)["queries"]
    logger.info("[抓取] 主题=%s  检索词=%s", keyword, "、".join(queries[:4]))
    collected: list[dict[str, Any]] = []
    used_sources: list[str] = []
    failed_sources: list[str] = []
    for source in SOURCE_PLAN:
        result = await search_source(source, queries, fail=False)
        if result.get("ok"):
            used_sources.append(source)
            items = result.get("items") or []
            collected.extend(items)
            log_items(f"[抓取] {keyword} / {source}", items)
        else:
            failed_sources.append(source)
            logger.info("[抓取] %s / %s 失败：%s", keyword, source, result.get("error") or "未知错误")
    merged = _merge_items(collected)
    await enrich_hotspot_engagement(merged)
    samples = trend_candidates(keyword, merged)
    monitored = select_monitor_items(merged)
    logger.info("[抓取] %s 新鲜度/热度筛选后  %s -> %s", keyword, len(merged), len(monitored))
    analysis = analyze_hotspots(keyword, monitored)
    log_items(f"[抓取] {keyword} 筛选后", analysis["items"])
    return {
        "keyword": keyword,
        "used_sources": used_sources,
        "failed_sources": failed_sources,
        "samples": samples,
        "items": analysis["items"],
    }


async def run_user_crawl(user: dict[str, Any], trigger_type: str = "schedule") -> dict[str, Any]:
    user_id = user["id"]
    settings = store.get_user_settings(user_id)
    keywords = parse_keywords(settings.get("schedule_keywords"))
    job = store.create_crawl_job(trigger_type, ",".join(keywords), user_id)
    logger.info(
        "[抓取] 开始  user=%s  trigger=%s  主题=%s",
        user.get("username") or user_id,
        trigger_type,
        "、".join(keywords),
    )
    session_ids: list[int] = []

    try:
        seen_urls = store.seen_hotspot_urls(user_id)
        all_items: list[dict[str, Any]] = []
        notifications: list[dict[str, Any]] = []
        samples = {}
        for keyword in keywords:
            session_id = store.create_session(f"定时抓取 {keyword}", user_id)
            session_ids.append(session_id)
            store.update_session(session_id, intent="schedule", keyword=keyword)
            result = await crawl_keyword(keyword)
            for sample in result.get("samples", []):
                samples[sample["url"]] = sample
            items = result["items"]
            report_items = drop_seen_hotspots(items, seen_urls)
            skipped = len(items) - len(report_items)
            if skipped:
                logger.info("[抓取] %s 跳过 %s 条已入库热点", keyword, skipped)
            report_items = await _summarize_hotspots(report_items)
            report = generate_report(
                keyword,
                report_items,
                result["used_sources"],
                retried=False,
                failed_sources=result["failed_sources"],
            )
            store.save_report(
                session_id,
                "定时抓取 · " + report["title"],
                report["content"],
                topic=keyword,
                summary=report["summary"],
                suggestion=report["suggestion"],
                user_id=user_id,
            )
            store.save_hotspots(session_id, report_items, topic=keyword, user_id=user_id)
            notification = notify_hotspots(
                keyword,
                report_items,
                session_id,
                summary=report["summary"],
                suggestion=report["suggestion"],
                user_id=user_id,
            )
            store.update_session(session_id, status="done")
            all_items.extend(report_items)
            if notification:
                notifications.append(notification)
            for item in report_items:
                if item.get("url"):
                    seen_urls.add(item["url"])

        display_name = user.get("display_name") or user.get("username") or str(user_id)
        message = f"{display_name}：完成 {len(keywords)} 个主题抓取，保留 {len(all_items)} 条热点"
        try:
            alert_count = await track_trends(user_id, job["id"], keywords, samples, settings)
            if alert_count:
                message += f"，新增 {alert_count} 条升温预警"
        except Exception:
            logger.exception("[抓取] 升温监测失败，保留本轮常规简报")
            message += "，升温监测失败"
        if notifications:
            message += f"，生成 {len(notifications)} 条主题通知"
        finished = store.finish_crawl_job(job["id"], "done", len(all_items), message)
        logger.info("[抓取] 完成  %s", message)
        return {
            "ok": True,
            "job": finished,
            "user_id": user_id,
            "session_id": session_ids[-1] if session_ids else None,
            "keywords": keywords,
            "hotspots": all_items,
            "notification": notifications[0] if notifications else None,
            "message": message,
        }
    except Exception as exc:  # noqa: BLE001
        for session_id in session_ids:
            store.update_session(session_id, status="failed")
        finished = store.finish_crawl_job(job["id"], "failed", 0, str(exc))
        logger.info("[抓取] 失败  user=%s  错误=%s", user_id, exc)
        return {"ok": False, "job": finished, "user_id": user_id, "message": str(exc)}


def select_active_users(user_ids: list[int] | None = None) -> tuple[list[dict[str, Any]], list[int]]:
    users = store.list_active_users()
    if user_ids is None:
        return users, []
    by_id = {int(user["id"]): user for user in users}
    selected: list[dict[str, Any]] = []
    missing: list[int] = []
    seen: set[int] = set()
    for raw in user_ids:
        try:
            user_id = int(raw)
        except (TypeError, ValueError):
            continue
        if user_id in seen:
            continue
        seen.add(user_id)
        user = by_id.get(user_id)
        if user:
            selected.append(user)
        else:
            missing.append(user_id)
    return selected, missing


async def run_scheduled_crawl(
    trigger_type: str = "schedule",
    user_ids: list[int] | None = None,
) -> dict[str, Any]:
    users, missing_ids = select_active_users(user_ids)
    if not users:
        return {"ok": False, "message": "没有可抓取的启用用户", "missing_user_ids": missing_ids}

    results = []
    all_items: list[dict[str, Any]] = []
    failed = 0
    for user in users:
        result = await run_user_crawl(user, trigger_type)
        results.append(result)
        all_items.extend(result.get("hotspots") or [])
        if not result.get("ok"):
            failed += 1

    now = store.now_text()
    store.update_settings({"schedule_last_run": now})
    ok_count = len(users) - failed
    message = f"已为 {ok_count} 个用户完成抓取，共保留 {len(all_items)} 条热点"
    if failed:
        message += f"，{failed} 个用户失败"
    if missing_ids:
        message += f"，跳过 {len(missing_ids)} 个未启用或不存在的用户"
    last_ok = next((item for item in reversed(results) if item.get("ok")), results[-1])
    return {
        "ok": failed == 0,
        "job": last_ok.get("job"),
        "session_id": last_ok.get("session_id"),
        "keywords": last_ok.get("keywords") or [],
        "hotspots": all_items,
        "notification": last_ok.get("notification"),
        "results": results,
        "message": message,
    }
