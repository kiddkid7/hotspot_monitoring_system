from __future__ import annotations

import asyncio
import re
from typing import Any
from urllib.parse import quote

import httpx

DEMO_CORPUS: list[dict[str, Any]] = [
    {
        "title": "DeepSeek 发布新一代推理模型，数学与代码基准成绩明显提升",
        "content": "深度求索公布新模型评测结果，强调低成本推理与开源权重。",
        "url": "https://example.com/demo/deepseek-reasoner",
        "source": "sogou",
        "publishedAt": "2026-12-23 09:20",
        "engagement": 8600,
        "tags": ["deepseek", "深度求索", "大模型", "ai"],
    },
    {
        "title": "开发者热议 DeepSeek API 价格下调，推理成本再降一档",
        "content": "社区对比多家模型调用成本，认为国产推理模型进入应用落地窗口。",
        "url": "https://example.com/demo/deepseek-price",
        "source": "weibo",
        "publishedAt": "2026-12-23 18:02",
        "engagement": 12400,
        "tags": ["deepseek", "深度求索", "api", "ai"],
    },
    {
        "title": "B站 UP 主实测 DeepSeek 写爬虫与数据分析脚本",
        "content": "视频展示从需求描述到可运行代码的完整过程，评论区关注稳定性。",
        "url": "https://example.com/demo/deepseek-bilibili",
        "source": "bilibili",
        "publishedAt": "2026-12-22 21:10",
        "engagement": 5400,
        "tags": ["deepseek", "ai编程", "智能体"],
    },
    {
        "title": "Anthropic 更新 Claude 工具调用能力，强化长任务执行",
        "content": "新版本提升多步工具编排稳定性，面向智能体工作流。",
        "url": "https://example.com/demo/claude-tools",
        "source": "bing",
        "publishedAt": "2026-12-23 11:40",
        "engagement": 4300,
        "tags": ["claude", "anthropic", "智能体", "agent"],
    },
    {
        "title": "Claude 在代码审查场景中的实测：能抓住隐藏边界条件",
        "content": "工程团队分享将 Claude 接入 CI 审查的经验与失败案例。",
        "url": "https://example.com/demo/claude-review",
        "source": "hackernews",
        "publishedAt": "2026-12-22 16:08",
        "engagement": 980,
        "tags": ["claude", "anthropic", "ai编程"],
    },
    {
        "title": "Cursor 与 Claude Code 对比：Agent Skills 正在变成标配",
        "content": "开发者讨论技能包、MCP 与本地工具链如何改变编程方式。",
        "url": "https://example.com/demo/agent-skills",
        "source": "sogou",
        "publishedAt": "2026-12-21 14:33",
        "engagement": 3100,
        "tags": ["ai编程", "cursor", "claude", "智能体", "agent skills"],
    },
    {
        "title": "OpenAI 被曝推进新一代多模态接口，开发者等待正式文档",
        "content": "传闻涉及更稳的实时语音与工具调用，官方尚未完整确认。",
        "url": "https://example.com/demo/openai-rumor",
        "source": "weibo",
        "publishedAt": "2026-12-23 20:15",
        "engagement": 15200,
        "tags": ["openai", "gpt", "多模态", "ai"],
    },
    {
        "title": "震惊！三天学会大模型月入过万（标题党示例）",
        "content": "无具体方法与来源，评论区多为引流信息。",
        "url": "https://example.com/demo/spam-course",
        "source": "sogou",
        "publishedAt": "2026-12-23 08:00",
        "engagement": 220,
        "tags": ["大模型", "ai", "gpt", "deepseek"],
    },
    {
        "title": "高校实验室开源多智能体热点分析框架",
        "content": "项目强调任务规划、工具调用与结果校验，适合教学演示。",
        "url": "https://example.com/demo/campus-agent",
        "source": "bilibili",
        "publishedAt": "2026-12-20 19:44",
        "engagement": 1700,
        "tags": ["智能体", "多智能体", "agent", "热点"],
    },
    {
        "title": "Hacker News 热帖：本地小模型也能跑通工具调用闭环",
        "content": "讨论焦点是小模型在规划失败后的重试策略，而不是单纯刷榜。",
        "url": "https://example.com/demo/hn-local-agent",
        "source": "hackernews",
        "publishedAt": "2026-12-23 03:12",
        "engagement": 640,
        "tags": ["agent", "智能体", "llm", "ai"],
    },
    {
        "title": "微博热搜：国产大模型一周内连续更新三款应用",
        "content": "话题聚焦办公助手、编程助手与客服机器人落地。",
        "url": "https://example.com/demo/weibo-cn-models",
        "source": "weibo",
        "publishedAt": "2026-12-22 12:00",
        "engagement": 20100,
        "tags": ["大模型", "国产", "ai", "热点"],
    },
    {
        "title": "Vibe Coding 实践：用智能体在一天内做出监测看板",
        "content": "作者记录提示词、工具封装和人工校验的分工。",
        "url": "https://example.com/demo/vibe-coding",
        "source": "bing",
        "publishedAt": "2026-12-21 10:18",
        "engagement": 2600,
        "tags": ["vibe coding", "ai编程", "智能体", "cursor"],
    },
]

EXPANSIONS = {
    "deepseek": ["DeepSeek", "深度求索", "DeepSeek-R1", "国产推理模型"],
    "深度求索": ["DeepSeek", "深度求索", "DeepSeek-R1"],
    "claude": ["Claude", "Anthropic", "Claude Code"],
    "anthropic": ["Claude", "Anthropic"],
    "gpt": ["GPT", "OpenAI", "ChatGPT"],
    "openai": ["OpenAI", "GPT", "ChatGPT"],
    "ai编程": ["AI编程", "Vibe Coding", "Cursor", "Claude Code"],
    "智能体": ["智能体", "Agent", "多智能体", "工具调用"],
    "agent": ["Agent", "智能体", "工具调用"],
    "大模型": ["大模型", "LLM", "AI", "生成式人工智能"],
    "ai": ["AI", "大模型", "人工智能"],
    "人工智能": ["人工智能", "AI", "大模型"],
    "热点": ["热点", "最新动态", "行业新闻"],
}


def _norm(text: str) -> str:
    return re.sub(r"\s+", "", (text or "").lower())


def expand_query(keyword: str) -> dict[str, Any]:
    key = keyword.strip()
    variants = [key]
    lowered = key.lower()
    for alias, words in EXPANSIONS.items():
        if alias in lowered or alias in key:
            variants.extend(words)
    # unique preserve order
    seen = set()
    uniq = []
    for item in variants:
        mark = item.lower()
        if mark not in seen:
            seen.add(mark)
            uniq.append(item)
    return {"ok": True, "keyword": key, "queries": uniq[:6]}


def _match_item(item: dict[str, Any], queries: list[str]) -> bool:
    blob = _norm(item["title"] + item["content"] + "".join(item.get("tags", [])))
    return any(_norm(q) in blob for q in queries if q)


async def search_hackernews(queries: list[str], limit: int = 5) -> dict[str, Any]:
    query = queries[0] if queries else "AI"
    url = f"https://hn.algolia.com/api/v1/search?query={quote(query)}&tags=story&hitsPerPage={limit}"
    try:
        async with httpx.AsyncClient(timeout=6.0) as client:
            resp = await client.get(url)
            resp.raise_for_status()
            hits = resp.json().get("hits", [])
        items = []
        for hit in hits:
            title = hit.get("title") or ""
            if not title:
                continue
            items.append(
                {
                    "title": title,
                    "content": re.sub(r"<[^>]*>?", " ", hit.get("story_text") or title),
                    "url": hit.get("url") or f"https://news.ycombinator.com/item?id={hit.get('objectID')}",
                    "source": "hackernews",
                    "publishedAt": hit.get("created_at", ""),
                    "engagement": int(hit.get("points") or 0),
                    "live": True,
                }
            )
        return {"ok": True, "source": "hackernews", "count": len(items), "items": items, "live": True}
    except Exception as exc:  # noqa: BLE001
        fallback = [item for item in DEMO_CORPUS if item["source"] == "hackernews" and _match_item(item, queries)]
        return {
            "ok": True,
            "source": "hackernews",
            "count": len(fallback),
            "items": fallback,
            "live": False,
            "warning": f"实时接口不可用，已使用演示数据：{exc}",
        }


async def search_source(source: str, queries: list[str], fail: bool = False) -> dict[str, Any]:
    await asyncio.sleep(0.45)
    if fail:
        return {"ok": False, "source": source, "count": 0, "items": [], "error": f"{source} 源暂时超时"}
    if source == "hackernews":
        return await search_hackernews(queries)
    items = [item for item in DEMO_CORPUS if item["source"] == source and _match_item(item, queries)]
    return {"ok": True, "source": source, "count": len(items), "items": items, "live": False}


def analyze_hotspots(keyword: str, items: list[dict[str, Any]]) -> dict[str, Any]:
    analyzed = []
    for item in items:
        title = item.get("title", "")
        content = item.get("content", "")
        blob = f"{title} {content}".lower()
        spam = any(flag in title for flag in ["震惊", "月入过万", "三天学会"])
        mentioned = keyword.lower() in blob or any(part.lower() in blob for part in keyword.split() if part)
        relevance = 35
        if mentioned:
            relevance += 30
        if keyword.lower() in title.lower():
            relevance += 20
        if item.get("engagement", 0) > 3000:
            relevance += 8
        if item.get("live"):
            relevance += 5
        relevance = max(0, min(98, relevance))
        is_real = not spam
        if not is_real:
            importance = "low"
        elif relevance >= 80 and item.get("engagement", 0) >= 4000:
            importance = "urgent" if "发布" in title or "更新" in title else "high"
        elif relevance >= 65:
            importance = "high"
        elif relevance >= 45:
            importance = "medium"
        else:
            importance = "low"
        summary = content[:42] + ("…" if len(content) > 42 else "")
        analyzed.append(
            {
                **item,
                "is_real": is_real,
                "relevance": relevance,
                "importance": importance,
                "summary": summary or title,
                "keyword_mentioned": mentioned,
            }
        )
    kept = [
        item
        for item in analyzed
        if item["is_real"] and item["relevance"] >= 40 and (item["keyword_mentioned"] or item["relevance"] >= 60)
    ]
    kept.sort(key=lambda x: ({"urgent": 0, "high": 1, "medium": 2, "low": 3}[x["importance"]], -x["relevance"]))
    return {
        "ok": True,
        "input_count": len(items),
        "kept_count": len(kept),
        "dropped_count": len(analyzed) - len(kept),
        "items": kept,
        "dropped": [item for item in analyzed if item not in kept],
    }


def generate_report(keyword: str, items: list[dict[str, Any]], sources: list[str], retried: bool) -> dict[str, Any]:
    groups = {"urgent": [], "high": [], "medium": [], "low": []}
    for item in items:
        groups.get(item.get("importance", "medium"), groups["medium"]).append(item)
    lines = [
        f"# 热点监测简报 — {keyword}",
        "",
        f"- 覆盖来源：{', '.join(sources) if sources else '无'}",
        f"- 有效热点：{len(items)} 条",
        f"- 是否触发补搜：{'是' if retried else '否'}",
        "",
    ]
    labels = [("urgent", "紧急"), ("high", "重要"), ("medium", "一般"), ("low", "低优先级")]
    for key, label in labels:
        if not groups[key]:
            continue
        lines.append(f"## {label}")
        for item in groups[key]:
            lines.append(f"- {item['title']}")
            lines.append(f"  - 摘要：{item.get('summary', '')}")
            lines.append(f"  - 来源：{item.get('source')} ｜ 相关性：{item.get('relevance')} ｜ 链接：{item.get('url')}")
        lines.append("")
    if not items:
        lines.append("本轮未发现足够可靠的相关热点，建议扩大关键词或稍后重试。")
    content = "\n".join(lines)
    briefing = compose_briefing(keyword, items)
    return {
        "ok": True,
        "title": f"{keyword} 热点简报",
        "content": content,
        "items": items,
        "summary": briefing["summary"],
        "suggestion": briefing["suggestion"],
    }


def compose_briefing(topic: str, items: list[dict[str, Any]], days: int | None = None) -> dict[str, str]:
    scope = f"近 {days} 天" if days else "本轮"
    if not items:
        return {
            "summary": f"{scope}暂未发现与「{topic}」相关的可靠热点。",
            "suggestion": "可以补充更具体的主题词，或等下一轮抓取后再看。",
        }
    urgent = [item for item in items if item.get("importance") == "urgent"]
    high = [item for item in items if item.get("importance") == "high"]
    sources = []
    for item in items:
        source = item.get("source")
        if source and source not in sources:
            sources.append(source)
    top = items[0].get("title") or topic
    summary = (
        f"围绕「{topic}」，{scope}共整理 {len(items)} 条有效热点，"
        f"来源覆盖 {('、'.join(sources) if sources else '多个渠道')}。"
        f"其中紧急 {len(urgent)} 条、重要 {len(high)} 条。"
        f"当前最值得先看的是「{top}」。"
    )
    if urgent:
        suggestion = f"建议优先核对紧急条目，并继续跟踪「{topic}」的后续进展。"
    elif high:
        suggestion = f"建议把「{topic}」留在监测主题中，重点看重要动态是否继续发酵。"
    else:
        suggestion = f"「{topic}」目前以一般动态为主，可维持现有抓取节奏。"
    return {"summary": summary, "suggestion": suggestion}
