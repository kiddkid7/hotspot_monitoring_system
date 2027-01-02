from __future__ import annotations

import asyncio
import re
from typing import Any, AsyncIterator, Callable, Awaitable

from . import llm, store, tools
from .logutil import get_logger, log_items
from .notify import notify_hotspots
from .tools import (
    analyze_hotspots,
    compose_briefing,
    enrich_hotspot_engagement,
    expand_query,
    merge_search_items,
    search_source,
    select_monitor_items,
)

Emit = Callable[[dict[str, Any]], Awaitable[None]]
logger = get_logger()

SOURCE_PLAN = ["bing", "sogou", "zhihu", "bilibili", "weibo", "hackernews"]
KNOWN_TOPICS = [
    "DeepSeek",
    "深度求索",
    "Claude",
    "Anthropic",
    "OpenAI",
    "GPT",
    "Cursor",
    "AI编程",
    "Vibe Coding",
    "智能体",
    "大模型",
    "人工智能",
    "AI",
]
STOPWORDS = [
    "帮我",
    "看看",
    "最近",
    "有没有",
    "什么",
    "动态",
    "热点",
    "一下",
    "请",
    "生成",
    "简报",
    "报告",
    "整理成",
    "整理",
    "关注",
    "追踪",
    "监测",
    "盯着",
    "持续",
    "重要",
    "今日",
    "今天",
    "进展",
    "最新",
    "的",
    "有",
]
CHAT_HINTS = [
    "你好",
    "您好",
    "嗨",
    "hello",
    "hi",
    "谢谢",
    "感谢",
    "你是谁",
    "你能做什么",
    "你会什么",
    "介绍一下",
    "帮助",
    "怎么用",
    "在吗",
]
SEARCH_HINTS = [
    "热点",
    "动态",
    "看看",
    "检索",
    "搜索",
    "查询",
    "监测",
    "追踪",
    "关注",
    "有没有",
    "最新",
    "进展",
    "新闻",
    "消息",
]
FOLLOWUP_HINTS = [
    "刚才",
    "这些",
    "上面",
    "第一条",
    "第1条",
    "总结",
    "详细",
    "还有吗",
    "再说",
    "结果",
    "继续",
]


def _extract_keyword(raw: str) -> str:
    lowered = raw.lower()
    for topic in KNOWN_TOPICS:
        if topic.lower() in lowered:
            return topic
    keyword = raw
    for word in STOPWORDS:
        keyword = keyword.replace(word, " ")
    keyword = re.sub(r"[，。？?！!、,.]", " ", keyword)
    return re.sub(r"\s+", " ", keyword).strip()


def parse_intent(text: str, has_history: bool = False, has_hotspots: bool = False) -> dict[str, Any]:
    raw = text.strip()
    lowered = raw.lower()
    keyword = _extract_keyword(raw)
    has_topic = any(topic.lower() in lowered for topic in KNOWN_TOPICS)
    wants_search = has_topic or any(word in raw for word in SEARCH_HINTS)
    wants_track = any(word in raw for word in ["关注", "追踪", "监测", "盯着", "持续"])
    is_chat = any(word in lowered for word in CHAT_HINTS) and not wants_search
    is_followup = has_history and any(word in raw for word in FOLLOWUP_HINTS) and not has_topic

    intent = "chat"
    if wants_track:
        intent = "track"
    elif wants_search:
        intent = "discover"
    elif is_followup and has_hotspots:
        intent = "followup"
    elif is_chat or not keyword:
        intent = "chat"
    else:
        intent = "discover"

    if intent in {"discover", "track"} and not keyword:
        keyword = "AI"
    return {"intent": intent, "keyword": keyword, "raw": raw}


def build_chat_reply(text: str) -> str:
    raw = text.strip()
    lowered = raw.lower()
    if any(word in lowered for word in ["你好", "您好", "嗨", "hello", "hi", "在吗"]):
        return "你好。我是热点检索助手。直接说出主题即可，例如“帮我看看最近 DeepSeek 有没有重要动态”。"
    if any(word in raw for word in ["你是谁", "你能做什么", "你会什么", "介绍一下", "帮助", "怎么用"]):
        return "我主要按你给出的主题检索热点，并给出本轮结果。主题简报仍由定时抓取生成。直接说出要查的主题即可。"
    if any(word in raw for word in ["谢谢", "感谢"]):
        return "不客气。还想继续查哪个主题，直接说就行。"
    return "请直接说出要检索的主题，例如“帮我看看最近 DeepSeek 有没有重要动态”。"


def build_followup_reply(text: str, keyword: str, items: list[dict[str, Any]]) -> str:
    if not items:
        return "这一轮还没有检索结果。你可以先让我查一个主题，我再根据结果继续说明。"
    if any(word in text for word in ["第一条", "第1条", "详细"]):
        item = items[0]
        summary = item.get("summary") or item.get("title") or ""
        source = item.get("publisher_label") or item.get("publisher") or "未知来源"
        return f"当前最靠前的一条是「{item.get('title', '')}」。采集渠道 {source}，相关性 {item.get('relevance', '-')}。{summary}"
    briefing = compose_briefing(keyword or "当前主题", items)
    titles = "；".join(f"{index}. {item.get('title', '')}" for index, item in enumerate(items[:3], start=1))
    return f"{briefing['summary']} 先看这几条：{titles}。{briefing['suggestion']}"


def build_search_reply(keyword: str, items: list[dict[str, Any]], notification: dict[str, Any] | None) -> str:
    if not items:
        reply = f"我检索了「{keyword}」相关信息，这一轮没有筛到足够可靠的热点。你可以换个更具体的主题，或稍后再问我。"
    else:
        urgent = sum(1 for item in items if item.get("importance") == "urgent")
        high = sum(1 for item in items if item.get("importance") == "high")
        titles = "\n".join(
            f"{index}. {item.get('title', '')}"
            for index, item in enumerate(items[:5], start=1)
        )
        reply = (
            f"我检索了「{keyword}」相关信息，筛出 {len(items)} 条有效热点，"
            f"其中紧急 {urgent} 条、重要 {high} 条。\n{titles}\n详细卡片在下方，可以继续问我某一条或让我总结。"
        )
    email_result = (notification or {}).get("email") if notification else None
    if email_result:
        reply += f"\n通知结果：{email_result.get('message', '')}。"
    elif notification:
        reply += "\n达到门槛的热点已写入站内通知。"
    return reply


SUMMARY_BATCH_SIZE = 8


def _apply_title_fallback(item: dict[str, Any]) -> None:
    item["summary"] = tools.fallback_hotspot_summary(item) or str(item.get("title") or "").strip()


async def _summarize_hotspots(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    pages = await asyncio.gather(
        *(tools.fetch_article_text(str(item.get("url") or "")) for item in items)
    )
    kept: list[dict[str, Any]] = []
    article_texts: list[str] = []
    for item, (article_text, error) in zip(items, pages):
        title = str(item.get("title") or "").strip()
        content = tools.usable_hotspot_text(item, article_text) or title
        if not content:
            logger.info("[摘要] 丢弃无标题热点，原因=%s", error or "搜索结果没有标题")
            continue
        _apply_title_fallback(item)
        kept.append(item)
        article_texts.append(content)

    dropped = len(items) - len(kept)
    if dropped:
        logger.info("[摘要] 已过滤 %s 条无标题热点", dropped)
        items[:] = kept

    pending = [
        (index, item)
        for index, item in enumerate(kept)
        if article_texts[index] and article_texts[index] != str(item.get("title") or "").strip()
    ]
    if not pending:
        return kept

    for start in range(0, len(pending), SUMMARY_BATCH_SIZE):
        batch = pending[start : start + SUMMARY_BATCH_SIZE]
        sources = [
            {
                "id": local_id,
                "title": str(item.get("title") or "").strip(),
                "content": article_texts[index],
            }
            for local_id, (index, item) in enumerate(batch)
        ]
        try:
            summaries = await llm.summarize_articles(sources)
        except llm.LlmError as exc:
            logger.info("[摘要] AI 事件摘要生成失败，改用标题兜底：%s", exc)
            continue
        for local_id, summary in summaries.items():
            if 0 <= local_id < len(batch) and str(summary or "").strip():
                batch[local_id][1]["summary"] = str(summary).strip()
    return kept


class HotspotAgent:
    def __init__(self) -> None:
        self.step_no = 0

    async def _emit_step(
        self,
        session_id: int,
        kind: str,
        title: str,
        detail: str = "",
        payload: Any = None,
    ) -> None:
        self.step_no += 1
        store.add_step(session_id, self.step_no, kind, title, detail, payload)
        extra = f"  {detail}" if detail else ""
        logger.info("[智能体] #%s %s  %s%s", self.step_no, kind, title, extra)
        await asyncio.sleep(0.12)

    async def _stream_text(self, emit: Emit, text: str) -> None:
        chunk = ""
        for char in text:
            chunk += char
            if len(chunk) >= 2 or char in "，。！？；\n":
                await emit({"type": "delta", "text": chunk})
                chunk = ""
                await asyncio.sleep(0.018)
        if chunk:
            await emit({"type": "delta", "text": chunk})

    async def _finish_reply(self, emit: Emit, session_id: int, text: str, extra: dict[str, Any] | None = None) -> None:
        await self._stream_text(emit, text)
        store.save_message(session_id, "assistant", text)
        store.update_session(session_id, status="done")
        payload = {"type": "done", "session_id": session_id, "reply": text}
        if extra:
            payload.update(extra)
        await emit(payload)

    async def _finish_llm_reply(
        self,
        emit: Emit,
        session_id: int,
        fallback: str,
        extra: dict[str, Any] | None = None,
        extra_system: str = "",
    ) -> None:
        history = store.list_messages(session_id)
        text = ""
        try:
            logger.info("[智能体] 调用大模型生成回复  session=%s", session_id)
            async for delta in llm.stream_chat(llm.build_messages(history, extra_system)):
                text += delta
                await emit({"type": "delta", "text": delta})
        except llm.LlmError as exc:
            logger.info("[智能体] 大模型不可用，改用本地回复：%s", exc)
            text = fallback
            await self._stream_text(emit, text)
        if not text.strip():
            text = fallback
            await self._stream_text(emit, text)
        store.save_message(session_id, "assistant", text)
        store.update_session(session_id, status="done")
        logger.info("[智能体] 完成  session=%s  回复长度=%s", session_id, len(text))
        payload = {"type": "done", "session_id": session_id, "reply": text}
        if extra:
            payload.update(extra)
        await emit(payload)

    async def run(self, session_id: int, user_goal: str, emit: Emit) -> None:
        detail = store.get_session_detail(session_id) or {}
        history = detail.get("messages") or []
        previous_hotspots = detail.get("hotspots") or []
        parsed = parse_intent(user_goal, has_history=bool(history), has_hotspots=bool(previous_hotspots))
        intent = parsed["intent"]
        previous_keyword = (detail.get("session") or {}).get("keyword") or ""
        keyword = parsed["keyword"] if intent in {"discover", "track"} else previous_keyword
        logger.info("[智能体] 开始  session=%s  输入=%s", session_id, user_goal)
        logger.info("[智能体] 意图=%s  主题=%s", intent, keyword or "未指定")
        store.save_message(session_id, "user", user_goal)
        next_intent = intent if intent not in {"chat", "followup"} else ((detail.get("session") or {}).get("intent") or intent)
        store.update_session(session_id, intent=next_intent, keyword=keyword or None)

        if intent == "chat":
            await emit({"type": "status", "text": "正在确认检索主题…"})
            await self._finish_llm_reply(
                emit,
                session_id,
                build_chat_reply(user_goal),
                {"intent": "chat", "keyword": keyword, "hotspots": previous_hotspots},
            )
            return

        if intent == "followup":
            await emit({"type": "status", "text": "正在根据刚才的结果回复…"})
            current_keyword = (detail.get("session") or {}).get("keyword") or keyword
            hotspot_lines = "\n".join(
                f"- {item.get('title', '')}｜{item.get('publisher_label') or item.get('publisher') or '未知来源'}｜{item.get('summary', '')}"
                for item in previous_hotspots[:8]
            ) or "暂无检索结果"
            await self._finish_llm_reply(
                emit,
                session_id,
                build_followup_reply(user_goal, current_keyword, previous_hotspots),
                {"intent": "followup", "keyword": current_keyword, "hotspots": previous_hotspots},
                extra_system=f"当前主题：{current_keyword or '未指定'}。可用热点如下，只能依据这些内容回答：\n{hotspot_lines}",
            )
            return

        await self._run_search(session_id, intent, keyword, emit)

    async def _run_search(self, session_id: int, intent: str, keyword: str, emit: Emit) -> None:
        store.update_session(session_id, intent=intent, keyword=keyword)
        await emit({"type": "status", "text": f"正在检索「{keyword}」相关信息…"})
        await self._emit_step(session_id, "thought", "理解用户意图", f"开始检索「{keyword}」。", {"intent": intent, "keyword": keyword})

        expanded = expand_query(keyword)
        await self._emit_step(session_id, "tool", "调用工具 expand_query", "扩展检索词。", expanded)

        queries = expanded["queries"]
        collected: list[dict[str, Any]] = []
        failed_sources: list[str] = []
        used_sources: list[str] = []
        for source in SOURCE_PLAN:
            await emit({"type": "status", "text": f"正在检索「{keyword}」相关信息，已查看 {len(used_sources) + len(failed_sources)} 个来源…"})
            await self._emit_step(
                session_id,
                "tool",
                f"调用工具 search_{source}",
                f"使用检索词：{', '.join(queries[:3])}",
                {"source": source, "queries": queries[:3]},
            )
            result = await search_source(source, queries)
            if result.get("ok"):
                used_sources.append(source)
                collected.extend(result.get("items") or [])
                log_items(f"[检索] {source}", result.get("items") or [])
                await self._emit_step(
                    session_id,
                    "observation",
                    f"{source} 返回 {result.get('count', 0)} 条",
                    "检索完成",
                    result,
                )
            else:
                failed_sources.append(source)
                logger.info("[检索] %s 失败：%s", source, result.get("error") or "未知错误")
                await self._emit_step(session_id, "observation", f"{source} 调用失败", result.get("error", "未知错误"), result)

        await emit({"type": "status", "text": "正在筛选有效热点…"})
        collected = merge_search_items(collected)
        await enrich_hotspot_engagement(collected)
        collected = select_monitor_items(collected)
        analysis = analyze_hotspots(keyword, collected)
        await self._emit_step(
            session_id,
            "tool",
            "调用工具 analyze_hotspots",
            f"保留 {analysis['kept_count']} 条，丢弃 {analysis['dropped_count']} 条。",
            {"kept_count": analysis["kept_count"], "dropped_count": analysis["dropped_count"]},
        )

        await emit({"type": "status", "text": "正在读取原文并生成事件摘要…"})
        analysis["items"] = await _summarize_hotspots(analysis["items"])
        log_items(f"[筛选] {keyword}", analysis["items"])
        store.clear_session_hotspots(session_id)
        store.save_hotspots(session_id, analysis["items"], topic=keyword)
        session = store.get_session_detail(session_id)
        user_id = (session or {}).get("session", {}).get("user_id")
        briefing = compose_briefing(keyword, analysis["items"])
        notification = notify_hotspots(
            keyword,
            analysis["items"],
            session_id,
            summary=briefing["summary"],
            suggestion=briefing["suggestion"],
            user_id=user_id,
        )

        task = None
        if intent == "track":
            task = store.create_task(keyword, session_id, user_id=user_id)
        else:
            store.write_memory("topic", keyword)

        reply = build_search_reply(keyword, analysis["items"], notification)
        hotspot_lines = "\n".join(
            f"- {item.get('title', '')}｜{item.get('publisher_label') or item.get('publisher') or '未知来源'}｜{item.get('importance', '')}｜{item.get('summary', '')}"
            for item in analysis["items"][:8]
        ) or "本轮没有筛到可靠热点"
        await emit({"type": "status", "text": "正在整理检索结果…"})
        await self._finish_llm_reply(
            emit,
            session_id,
            reply,
            {
                "intent": intent,
                "keyword": keyword,
                "retried": False,
                "hotspots": analysis["items"],
                "task": task,
                "failed_sources": failed_sources,
                "notification": notification,
            },
            extra_system=(
                f"你刚完成「{keyword}」热点检索。只能依据下列真实结果作答，不要编造条目。"
                f"先用两三句话概括，再列出最多 5 条标题。\n{hotspot_lines}"
            ),
        )


async def run_session(session_id: int, user_goal: str) -> AsyncIterator[dict[str, Any]]:
    queue: asyncio.Queue[dict[str, Any] | None] = asyncio.Queue()

    async def emit(event: dict[str, Any]) -> None:
        await queue.put(event)

    async def worker() -> None:
        agent = HotspotAgent()
        try:
            await agent.run(session_id, user_goal, emit)
        except Exception as exc:  # noqa: BLE001
            logger.info("[智能体] 失败  session=%s  错误=%s", session_id, exc)
            store.update_session(session_id, status="failed")
            await queue.put({"type": "error", "message": str(exc)})
        finally:
            await queue.put(None)

    task = asyncio.create_task(worker())
    while True:
        event = await queue.get()
        if event is None:
            break
        yield event
    await task
