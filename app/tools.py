from __future__ import annotations

import asyncio
import base64
import ipaddress
import re
from dataclasses import dataclass, field
from html.parser import HTMLParser
from typing import Any, Iterator
from urllib.parse import parse_qs, quote_plus, urlsplit

import httpx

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

SEARCH_MIN_INTERVAL_SECONDS = 2.0
SEARCH_PROVIDERS: dict[str, str] = {
    "bing": "https://www.bing.com/search?q={query}&count=10&setlang=zh-CN",
    "duckduckgo": "https://html.duckduckgo.com/html/?q={query}",
    "sogou": "https://www.sogou.com/web?query={query}",
}
TRUSTED_PUBLISHER_DOMAINS = {
    "openai.com",
    "anthropic.com",
    "deepseek.com",
    "google.com",
    "microsoft.com",
    "nvidia.com",
    "meta.com",
    "fb.com",
    "huggingface.co",
    "apple.com",
    "fly.io",
    "reuters.com",
    "apnews.com",
    "bbc.com",
    "bbc.co.uk",
    "theverge.com",
    "techcrunch.com",
    "wired.com",
    "arstechnica.com",
    "404media.co",
    "bloomberg.com",
    "cnbc.com",
    "nytimes.com",
    "ft.com",
    "theguardian.com",
    "semianalysis.com",
    "github.com",
    "arxiv.org",
    "ycombinator.com",
    "stackexchange.com",
    "x.com",
    "twitter.com",
    "bilibili.com",
    "b23.tv",
    "reddit.com",
    "youtube.com",
    "youtu.be",
    "zhihu.com",
    "weibo.com",
    "douyin.com",
}
SEARCH_SOURCE_LABELS = {"bing": "Bing", "duckduckgo": "DuckDuckGo", "sogou": "搜狗"}
DIRECT_CHANNEL_DOMAINS = {
    "x.com": "x",
    "twitter.com": "x",
    "bilibili.com": "bilibili",
    "b23.tv": "bilibili",
    "reddit.com": "reddit",
    "youtube.com": "youtube",
    "youtu.be": "youtube",
    "zhihu.com": "zhihu",
    "weibo.com": "weibo",
    "douyin.com": "douyin",
    "github.com": "github",
    "ycombinator.com": "hackernews",
}
CHANNEL_LABELS = {
    **SEARCH_SOURCE_LABELS,
    "media": "媒体监测抓取",
    "x": "X / Twitter",
    "bilibili": "哔哩哔哩",
    "reddit": "Reddit",
    "youtube": "YouTube",
    "zhihu": "知乎",
    "weibo": "微博",
    "douyin": "抖音",
    "github": "GitHub",
    "hackernews": "Hacker News",
    "custom_url": "指定网址",
}
_rate_limiter_locks: dict[str, asyncio.Lock] = {}
_last_search_request: dict[str, float] = {}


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


@dataclass
class _HtmlNode:
    tag: str
    attrs: dict[str, str]
    children: list[_HtmlNode | str] = field(default_factory=list)

    def text(self) -> str:
        parts = [child if isinstance(child, str) else child.text() for child in self.children]
        return re.sub(r"\s+", " ", " ".join(parts)).strip()


class _SearchHTMLParser(HTMLParser):
    _VOID_TAGS = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.root = _HtmlNode("document", {})
        self.stack = [self.root]

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        node = _HtmlNode(tag, {key: value or "" for key, value in attrs})
        self.stack[-1].children.append(node)
        if tag not in self._VOID_TAGS:
            self.stack.append(node)

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self.handle_starttag(tag, attrs)
        if tag not in self._VOID_TAGS:
            self.handle_endtag(tag)

    def handle_endtag(self, tag: str) -> None:
        for index in range(len(self.stack) - 1, 0, -1):
            if self.stack[index].tag == tag:
                del self.stack[index:]
                break

    def handle_data(self, data: str) -> None:
        self.stack[-1].children.append(data)


def _walk(node: _HtmlNode) -> Iterator[_HtmlNode]:
    yield node
    for child in node.children:
        if isinstance(child, _HtmlNode):
            yield from _walk(child)


def _classes(node: _HtmlNode) -> set[str]:
    return set(node.attrs.get("class", "").split())


def _result_containers(root: _HtmlNode, provider: str) -> list[_HtmlNode]:
    selectors = {
        "bing": ("li", "b_algo"),
        "duckduckgo": ("div", "result"),
        "sogou": ("div", "vrwrap"),
    }
    tag, class_name = selectors[provider]
    return [
        node
        for node in _walk(root)
        if node.tag == tag and class_name in _classes(node)
    ]


def _result_title(container: _HtmlNode, provider: str) -> tuple[str, str]:
    for node in _walk(container):
        if node.tag not in {"h2", "h3"}:
            continue
        for child in _walk(node):
            if child.tag == "a":
                title = child.text()
                href = child.attrs.get("href", "")
                if title and href:
                    return title, href
    if provider == "duckduckgo":
        for node in _walk(container):
            if "result__a" in _classes(node):
                return node.text(), node.attrs.get("href", "")
    return "", ""


def _result_snippet(container: _HtmlNode, provider: str) -> str:
    candidates: list[str] = []
    for node in _walk(container):
        classes = _classes(node)
        if node.tag == "p" or (
            provider == "duckduckgo" and "result__snippet" in classes
        ) or (
            provider == "sogou" and classes.intersection({"str_info", "ft", "fb"})
        ):
            text = node.text()
            if text:
                candidates.append(text)
    return max(candidates, key=len, default="")


def extract_article_text(html: str) -> str:
    parser = _SearchHTMLParser()
    parser.feed(html)
    paragraphs = list(
        dict.fromkeys(
            node.text()
            for node in _walk(parser.root)
            if node.tag == "p" and len(node.text()) >= 30
        )
    )
    if paragraphs:
        return " ".join(paragraphs)[:12_000]

    descriptions = [
        node.attrs.get("content", "").strip()
        for node in _walk(parser.root)
        if node.tag == "meta"
        and (
            node.attrs.get("property", "").lower() in {"og:description", "twitter:description"}
            or node.attrs.get("name", "").lower() == "description"
        )
    ]
    description = max(descriptions, key=len, default="")
    if description:
        return description[:12_000]

    main_content = [
        node.text()
        for node in _walk(parser.root)
        if node.tag in {"article", "main"} and len(node.text()) >= 100
    ]
    return max(main_content, key=len, default="")[:12_000]


def _unwrap_result_url(url: str, provider: str) -> str:
    parsed = urlsplit(url)
    params = parse_qs(parsed.query)
    if provider == "duckduckgo" and params.get("uddg"):
        return params["uddg"][0]
    if provider == "bing" and params.get("u"):
        encoded = params["u"][0]
        if encoded.startswith("a1"):
            try:
                decoded = base64.urlsafe_b64decode(encoded[2:] + "=" * (-len(encoded[2:]) % 4)).decode()
                if decoded.startswith(("http://", "https://")):
                    return decoded
            except (ValueError, UnicodeDecodeError):
                pass
    return url


def _publisher(url: str, provider: str) -> str | None:
    parsed = urlsplit(url)
    hostname = (parsed.hostname or "").lower().rstrip(".")
    if parsed.scheme not in {"http", "https"} or not hostname or parsed.username or parsed.password:
        return None
    search_hosts = {
        "bing": ("bing.com",),
        "duckduckgo": ("duckduckgo.com",),
        "sogou": ("sogou.com",),
    }
    if any(hostname == suffix or hostname.endswith("." + suffix) for suffix in search_hosts[provider]):
        return None
    if (
        hostname == "localhost"
        or hostname.endswith((".localhost", ".local"))
        or "." not in hostname
        or hostname.endswith((".invalid", ".test"))
    ):
        return None
    if any(
        hostname == suffix or hostname.endswith("." + suffix)
        for suffix in ("example.com", "example.org", "example.net")
    ):
        return None
    try:
        parsed.port
    except ValueError:
        return None
    try:
        if ipaddress.ip_address(hostname).is_private:
            return None
    except ValueError:
        pass
    if not any(
        hostname == domain or hostname.endswith("." + domain)
        for domain in TRUSTED_PUBLISHER_DOMAINS
    ):
        return None
    return hostname.removeprefix("www.")[:32]


def source_channel_codes(item: dict[str, Any]) -> list[str]:
    url = str(item.get("url") or "")
    hostname = _publisher(url, "bing") if url else ""
    if url and not hostname:
        return []

    providers = item.get("discovered_by") or ([item.get("search_provider")] if item.get("search_provider") else [])
    if isinstance(providers, str):
        providers = providers.split(",")
    codes = list(dict.fromkeys(provider for provider in providers if provider in SEARCH_SOURCE_LABELS))
    if not codes:
        source = str(item.get("source") or "").strip().lower()
        codes = [code for code in source.split(",") if code in CHANNEL_LABELS]

    direct_channel = next(
        (
            channel
            for domain, channel in DIRECT_CHANNEL_DOMAINS.items()
            if hostname and (hostname == domain or hostname.endswith("." + domain))
        ),
        "",
    )
    if direct_channel and direct_channel not in codes:
        codes.append(direct_channel)
    if not codes:
        codes.append(direct_channel or "media")
    return codes


def source_channel_labels(item: dict[str, Any]) -> list[str]:
    return [CHANNEL_LABELS[code] for code in source_channel_codes(item)]


def parse_search_results(provider: str, html: str, queries: list[str]) -> list[dict[str, Any]]:
    if provider not in SEARCH_PROVIDERS:
        raise ValueError(f"不支持的网页搜索来源：{provider}")
    parser = _SearchHTMLParser()
    parser.feed(html)
    items = []
    seen_urls: set[str] = set()
    for source_rank, container in enumerate(_result_containers(parser.root, provider), start=1):
        title, raw_url = _result_title(container, provider)
        url = _unwrap_result_url(raw_url, provider)
        source = _publisher(url, provider)
        if not title or not source or url in seen_urls:
            continue
        seen_urls.add(url)
        items.append(
            {
                "title": title,
                "content": _result_snippet(container, provider),
                "url": url,
                "source": source,
                "publishedAt": "",
                "engagement": 0,
                "tags": queries,
                "search_provider": provider,
                "discovered_by": [provider],
                "source_rank": source_rank,
                "live": True,
            }
        )
        if len(items) == 10:
            break
    return items


async def _wait_for_search_slot(host: str) -> None:
    lock = _rate_limiter_locks.setdefault(host, asyncio.Lock())
    async with lock:
        now = asyncio.get_running_loop().time()
        wait = SEARCH_MIN_INTERVAL_SECONDS - (now - _last_search_request.get(host, 0))
        if wait > 0:
            await asyncio.sleep(wait)
        _last_search_request[host] = asyncio.get_running_loop().time()


async def _fetch_search_page(provider: str, query: str) -> str:
    template = SEARCH_PROVIDERS[provider]
    url = template.format(query=quote_plus(query))
    host = urlsplit(url).hostname or provider
    await _wait_for_search_slot(host)
    headers = {
        "User-Agent": "HotspotMonitor/1.0 (+web search result reader)",
        "Accept": "text/html,application/xhtml+xml",
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.7",
    }
    async with httpx.AsyncClient(timeout=10.0, follow_redirects=False, headers=headers) as client:
        response = await client.get(url)
        response.raise_for_status()
        return response.text[:2_000_000]


async def fetch_article_text(url: str) -> tuple[str, str | None]:
    if not _publisher(url, "bing"):
        return "", "原文地址不在可信发布方范围内"

    headers = {
        "User-Agent": "HotspotMonitor/1.0 (+article text reader)",
        "Accept": "text/html,application/xhtml+xml",
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.7",
    }
    try:
        async with httpx.AsyncClient(timeout=10.0, follow_redirects=False, headers=headers) as client:
            async with client.stream("GET", url) as response:
                if response.status_code != 200:
                    return "", f"原文网页返回 HTTP {response.status_code}"
                content_type = response.headers.get("content-type", "").lower()
                if "text/html" not in content_type and "application/xhtml+xml" not in content_type:
                    return "", "原文不是可读取的网页"
                body = bytearray()
                async for chunk in response.aiter_bytes():
                    body.extend(chunk[: max(0, 1_000_000 - len(body))])
                    if len(body) >= 1_000_000:
                        break
                html = bytes(body).decode(response.encoding or "utf-8", errors="replace")
    except httpx.HTTPError as exc:
        return "", f"原文抓取失败：{exc}"

    text = extract_article_text(html)
    if not text:
        return "", "网页未提取到正文或摘要"
    return text, None


async def search_source(source: str, queries: list[str], fail: bool = False) -> dict[str, Any]:
    if source not in SEARCH_PROVIDERS:
        return {"ok": False, "source": source, "count": 0, "items": [], "error": f"不支持的网页搜索来源：{source}"}
    if fail:
        return {"ok": False, "source": source, "count": 0, "items": [], "error": f"{source} 源暂时超时"}
    query = next((item.strip() for item in queries if item.strip()), "AI")
    try:
        html = await _fetch_search_page(source, query)
    except (httpx.HTTPError, OSError) as exc:
        return {
            "ok": False,
            "source": source,
            "count": 0,
            "items": [],
            "error": f"{source} 网页搜索失败：{exc}",
        }
    items = parse_search_results(source, html, queries)
    return {"ok": True, "source": source, "count": len(items), "items": items, "live": True}


def merge_search_items(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    merged: dict[str, dict[str, Any]] = {}
    for item in items:
        key = item.get("url") or item.get("title") or ""
        if not key:
            continue
        item_ranks = {
            str(provider): int(rank)
            for provider, rank in (item.get("source_ranks") or {}).items()
            if str(provider) in SEARCH_PROVIDERS
            and isinstance(rank, int)
            and not isinstance(rank, bool)
            and rank > 0
        } if isinstance(item.get("source_ranks"), dict) else {}
        provider = item.get("search_provider")
        source_rank = item.get("source_rank")
        if (
            provider in SEARCH_PROVIDERS
            and isinstance(source_rank, int)
            and not isinstance(source_rank, bool)
            and source_rank > 0
        ):
            item_ranks[provider] = min(item_ranks.get(provider, source_rank), source_rank)
        if key not in merged:
            merged[key] = {
                **item,
                "discovered_by": list(item.get("discovered_by") or []),
                "source_ranks": item_ranks,
            }
            continue
        current = merged[key]
        providers = list(dict.fromkeys(current.get("discovered_by", []) + item.get("discovered_by", [])))
        ranks = current.setdefault("source_ranks", {})
        for source, rank in item_ranks.items():
            ranks[source] = min(ranks.get(source, rank), rank)
        if len(item.get("content") or "") > len(current.get("content") or ""):
            current.update(item)
        current["discovered_by"] = providers
        current["source_ranks"] = ranks
    return list(merged.values())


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

        providers = item.get("discovered_by") or (
            [item.get("search_provider")] if item.get("search_provider") else []
        )
        if isinstance(providers, str):
            providers = providers.split(",")
        provider_count = len({provider for provider in providers if provider in SEARCH_PROVIDERS})
        corroboration_bonus = min(8, max(0, provider_count - 1) * 4)

        source_ranks = item.get("source_ranks")
        if not isinstance(source_ranks, dict):
            source_ranks = {}
        source_rank = item.get("source_rank")
        provider = item.get("search_provider")
        if (
            provider in SEARCH_PROVIDERS
            and isinstance(source_rank, int)
            and not isinstance(source_rank, bool)
            and source_rank > 0
        ):
            source_ranks = {**source_ranks, provider: source_rank}
        valid_ranks = [
            rank
            for source, rank in source_ranks.items()
            if source in SEARCH_PROVIDERS
            and isinstance(rank, int)
            and not isinstance(rank, bool)
            and 1 <= rank <= 10
        ]
        best_rank = min(valid_ranks, default=None)
        position_bonus = round((10 - best_rank) / 9 * 6) if best_rank is not None else 0
        keyword_relevance = max(0, min(98, relevance))
        relevance = min(
            100,
            round(keyword_relevance * 0.85 + corroboration_bonus + position_bonus),
        )

        is_real = not spam
        if not is_real:
            importance = "low"
        elif keyword_relevance >= 80 and any(
            marker in title for marker in ("紧急", "重大事故", "数据泄露", "服务中断")
        ):
            importance = "urgent"
        elif keyword_relevance >= 65:
            importance = "high"
        elif keyword_relevance >= 45:
            importance = "medium"
        else:
            importance = "low"
        summary = content or title
        analyzed.append(
            {
                **item,
                "is_real": is_real,
                "relevance": relevance,
                "keyword_relevance": keyword_relevance,
                "corroboration_bonus": corroboration_bonus,
                "position_bonus": position_bonus,
                "importance": importance,
                "summary": summary,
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


def generate_report(
    keyword: str,
    items: list[dict[str, Any]],
    sources: list[str],
    retried: bool,
    failed_sources: list[str] | None = None,
) -> dict[str, Any]:
    groups = {"urgent": [], "high": [], "medium": [], "low": []}
    for item in items:
        groups.get(item.get("importance", "medium"), groups["medium"]).append(item)
    lines = [
        f"# 热点监测简报 — {keyword}",
        "",
        f"- 网页搜索渠道：{', '.join(SEARCH_SOURCE_LABELS.get(source, source) for source in sources) if sources else '无'}",
        f"- 有效热点：{len(items)} 条",
        f"- 是否触发补搜：{'是' if retried else '否'}",
        "",
    ]
    if failed_sources:
        lines.insert(
            4,
            f"- 暂不可用渠道：{', '.join(SEARCH_SOURCE_LABELS.get(source, source) for source in failed_sources)}",
        )
    labels = [("urgent", "紧急"), ("high", "重要"), ("medium", "一般"), ("low", "低优先级")]
    for key, label in labels:
        if not groups[key]:
            continue
        lines.append(f"## {label}")
        for item in groups[key]:
            lines.append(f"- {item['title']}")
            lines.append(f"  - 摘要：{item.get('summary', '')}")
            labels = "、".join(source_channel_labels(item)) or "媒体监测抓取"
            lines.append(f"  - 采集渠道：{labels} ｜ 相关性：{item.get('relevance')} ｜ 链接：{item.get('url')}")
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
        for source in source_channel_labels(item):
            if source not in sources:
                sources.append(source)
    top = items[0].get("title") or topic
    summary = (
        f"围绕「{topic}」，{scope}共整理 {len(items)} 条有效热点，"
        f"采集渠道覆盖 {('、'.join(sources) if sources else '多个渠道')}。"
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
