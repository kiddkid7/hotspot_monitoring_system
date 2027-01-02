from __future__ import annotations

import asyncio
import base64
import ipaddress
import os
import re
import time
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from email.utils import parsedate_to_datetime
from html.parser import HTMLParser
from typing import Any, Iterator
from urllib.parse import parse_qs, quote, quote_plus, urlsplit, urlunsplit

import html as html_lib
import xml.etree.ElementTree as ET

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
SOGOU_MIN_INTERVAL_SECONDS = 3.0
SOGOU_COOLDOWN_SECONDS = 15 * 60
FRESHNESS_DAYS = 7
OFFICIAL_HEAT_MIN = 32
ZHIHU_HEAT_MIN = 40
BILIBILI_HEAT_MIN = 10
WEIBO_HEAT_MIN = 20
HACKERNEWS_HEAT_MIN = 10
SEARCH_PROVIDERS: dict[str, str] = {
    "bing": "https://www.bing.com/search?q={query}&count=10&setlang=zh-CN",
    "duckduckgo": "https://html.duckduckgo.com/html/?q={query}",
    "sogou": "https://www.sogou.com/web?query={query}&ie=utf-8",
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
    "msn.cn",
    "msn.com",
    "qq.com",
    "sina.com.cn",
    "ifeng.com",
    "163.com",
    "sohu.com",
    "people.com.cn",
    "xinhuanet.com",
    "cctv.com",
    "thepaper.cn",
    "36kr.com",
    "ithome.com",
    "huxiu.com",
    "tmtpost.com",
    "cls.cn",
    "caixin.com",
    "jiqizhixin.com",
    "leiphone.com",
    "infoq.cn",
    "sspai.com",
    "geekpark.net",
    "yicai.com",
    "stcn.com",
    "eastmoney.com",
    "wallstreetcn.com",
    "jiemian.com",
    "guancha.cn",
}
SEARCH_SOURCE_LABELS = {"bing": "Bing", "duckduckgo": "DuckDuckGo", "baidu": "百度", "sogou": "搜狗"}
CRAWL_SOURCE_LABELS = {
    "bing": "Bing",
    "sogou": "搜狗",
    "zhihu": "知乎",
    "bilibili": "哔哩哔哩",
    "weibo": "微博",
    "hackernews": "Hacker News",
}
BROWSER_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"
    ),
    "Accept": "application/json,text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.7",
}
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
    "weibo.cn": "weibo",
    "douyin.com": "douyin",
    "github.com": "github",
    "ycombinator.com": "hackernews",
}
CHANNEL_LABELS = {
    **SEARCH_SOURCE_LABELS,
    **CRAWL_SOURCE_LABELS,
    "baidu": "百度",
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
SOURCE_KIND_LABELS = {"official": "官网", "platform": "平台"}
OFFICIAL_PUBLISHER_DOMAINS = {
    "openai.com": "OpenAI",
    "anthropic.com": "Anthropic",
    "deepseek.com": "DeepSeek",
    "google.com": "Google",
    "microsoft.com": "Microsoft",
    "nvidia.com": "NVIDIA",
    "meta.com": "Meta",
    "fb.com": "Meta",
    "huggingface.co": "Hugging Face",
    "apple.com": "Apple",
    "fly.io": "Fly.io",
    "arxiv.org": "arXiv",
}
MEDIA_PUBLISHER_DOMAINS = {
    "reuters.com": "路透社",
    "apnews.com": "美联社",
    "bbc.com": "BBC",
    "bbc.co.uk": "BBC",
    "theverge.com": "The Verge",
    "techcrunch.com": "TechCrunch",
    "wired.com": "Wired",
    "arstechnica.com": "Ars Technica",
    "404media.co": "404 Media",
    "bloomberg.com": "彭博",
    "cnbc.com": "CNBC",
    "nytimes.com": "纽约时报",
    "ft.com": "金融时报",
    "theguardian.com": "卫报",
    "semianalysis.com": "SemiAnalysis",
    "stackexchange.com": "Stack Exchange",
    "msn.cn": "MSN",
    "msn.com": "MSN",
    "qq.com": "腾讯新闻",
    "sina.com.cn": "新浪",
    "ifeng.com": "凤凰网",
    "163.com": "网易",
    "sohu.com": "搜狐",
    "people.com.cn": "人民网",
    "xinhuanet.com": "新华网",
    "cctv.com": "央视网",
    "thepaper.cn": "澎湃新闻",
    "36kr.com": "36氪",
    "ithome.com": "IT之家",
    "huxiu.com": "虎嗅",
    "tmtpost.com": "钛媒体",
    "cls.cn": "财联社",
    "caixin.com": "财新",
    "jiqizhixin.com": "机器之心",
    "leiphone.com": "雷锋网",
    "infoq.cn": "InfoQ",
    "sspai.com": "少数派",
    "geekpark.net": "极客公园",
    "yicai.com": "第一财经",
    "stcn.com": "证券时报",
    "eastmoney.com": "东方财富",
    "wallstreetcn.com": "华尔街见闻",
    "jiemian.com": "界面新闻",
    "guancha.cn": "观察者网",
}
SEARCH_CHANNEL_CODES = set(SEARCH_SOURCE_LABELS)
_rate_limiter_locks: dict[str, asyncio.Lock] = {}
_last_search_request: dict[str, float] = {}
_sogou_blocked_until = 0.0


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
    if provider == "sogou":
        return [
            node
            for node in _walk(root)
            if node.tag == "div" and _classes(node).intersection({"vrwrap", "rb"})
        ]
    selectors = {
        "bing": ("li", "b_algo"),
        "duckduckgo": ("div", "result"),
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
                    if provider == "sogou":
                        data_url = child.attrs.get("data-url", "").strip()
                        if data_url.startswith(("http://", "https://")):
                            return title, data_url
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
            provider == "sogou"
            and classes.intersection({"space-txt", "str-text-info", "str_info", "text-layout", "fz-mid"})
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
    if provider == "bing" and params.get("url"):
        target = params["url"][0]
        if target.startswith(("http://", "https://")):
            return target
    if provider == "sogou" and url.startswith("/"):
        return f"https://www.sogou.com{url}"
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


def _hostname_matches_domain(hostname: str, domain: str) -> bool:
    return hostname == domain or hostname.endswith("." + domain)


def _publisher_hostname_from_item(item: dict[str, Any]) -> str:
    url = str(item.get("url") or "")
    if url:
        return _publisher(url, "bing") or ""
    publisher = str(item.get("publisher") or "").strip().lower()
    if publisher and _publisher(f"https://{publisher}/", "bing"):
        return publisher[:64]
    legacy_source = str(item.get("source") or "").strip().lower()
    if (
        legacy_source
        and "," not in legacy_source
        and legacy_source not in CHANNEL_LABELS
        and _publisher(f"https://{legacy_source}/", "bing")
    ):
        return legacy_source[:64]
    return ""


def _legacy_discovered_by_codes(item: dict[str, Any]) -> list[str]:
    raw = str(item.get("source") or "").strip().lower()
    if not raw:
        return []
    return [code for code in raw.split(",") if code in CHANNEL_LABELS]


def discovered_by_codes(item: dict[str, Any]) -> list[str]:
    providers = item.get("discovered_by")
    if providers:
        if isinstance(providers, str):
            providers = [part.strip() for part in providers.split(",") if part.strip()]
        return [code for code in providers if code in CHANNEL_LABELS]
    if item.get("search_provider") in SEARCH_SOURCE_LABELS:
        return [str(item.get("search_provider"))]
    return _legacy_discovered_by_codes(item)


def source_channel_codes(item: dict[str, Any]) -> list[str]:
    url = str(item.get("url") or "")
    hostname = _publisher_hostname_from_item(item)
    if url and not hostname:
        return []

    codes = list(dict.fromkeys(discovered_by_codes(item)))
    direct_channel = next(
        (
            channel
            for domain, channel in DIRECT_CHANNEL_DOMAINS.items()
            if hostname and _hostname_matches_domain(hostname, domain)
        ),
        "",
    )
    if direct_channel and direct_channel not in codes:
        codes.append(direct_channel)
    if not codes:
        codes.append(direct_channel or "media")
    return codes


def _publisher_display_name(hostname: str, platform: str = "") -> str:
    if platform and platform in CHANNEL_LABELS:
        return CHANNEL_LABELS[platform]
    for mapping in (OFFICIAL_PUBLISHER_DOMAINS, MEDIA_PUBLISHER_DOMAINS):
        for domain, label in sorted(mapping.items(), key=lambda pair: len(pair[0]), reverse=True):
            if _hostname_matches_domain(hostname, domain):
                return label
    return hostname


def classify_publisher(hostname: str) -> tuple[str, str, str]:
    host = (hostname or "").lower().strip()
    if not host:
        return "media", "", ""
    platform = next(
        (
            channel
            for domain, channel in sorted(DIRECT_CHANNEL_DOMAINS.items(), key=lambda pair: len(pair[0]), reverse=True)
            if _hostname_matches_domain(host, domain)
        ),
        "",
    )
    if platform:
        return "platform", _publisher_display_name(host, platform), platform
    for domain, label in sorted(OFFICIAL_PUBLISHER_DOMAINS.items(), key=lambda pair: len(pair[0]), reverse=True):
        if _hostname_matches_domain(host, domain):
            return "official", label, ""
    for domain, label in sorted(MEDIA_PUBLISHER_DOMAINS.items(), key=lambda pair: len(pair[0]), reverse=True):
        if _hostname_matches_domain(host, domain):
            return "official", label, ""
    return "official", host, ""


def _parse_metric_token(raw: str) -> int:
    token = (raw or "").replace(",", "").strip()
    if not token:
        return 0
    multiplier = 1.0
    if token.endswith("亿"):
        multiplier = 100_000_000
        token = token[:-1]
    elif token.endswith("万"):
        multiplier = 10_000
        token = token[:-1]
    elif token.endswith("w") or token.endswith("W"):
        multiplier = 10_000
        token = token[:-1]
    try:
        return max(0, int(float(token) * multiplier))
    except ValueError:
        return 0


def parse_engagement_metrics(*chunks: str) -> dict[str, int]:
    text = " ".join(part for part in chunks if part)
    metrics = {"view_count": 0, "like_count": 0, "favorite_count": 0, "comment_count": 0}
    patterns = [
        ("view_count", re.compile(r"(?:播放|浏览|阅读量|观看量|播放量)[:：\s]*([\d.,]+(?:\.\d+)?[万亿wW]?)", re.I)),
        ("view_count", re.compile(r"([\d.,]+(?:\.\d+)?[万亿wW]?)\s*(?:次播放|播放|浏览|观看|阅读)", re.I)),
        ("like_count", re.compile(r"(?:点赞|喜欢|赞同|赞)[:：\s]*([\d.,]+(?:\.\d+)?[万亿wW]?)", re.I)),
        ("like_count", re.compile(r"([\d.,]+(?:\.\d+)?[万亿wW]?)\s*(?:点赞|喜欢|赞同|个赞)", re.I)),
        ("favorite_count", re.compile(r"(?:收藏|喜欢收藏)[:：\s]*([\d.,]+(?:\.\d+)?[万亿wW]?)", re.I)),
        ("favorite_count", re.compile(r"([\d.,]+(?:\.\d+)?[万亿wW]?)\s*(?:收藏)", re.I)),
        ("comment_count", re.compile(r"(?:评论|回复)[:：\s]*([\d.,]+(?:\.\d+)?[万亿wW]?)", re.I)),
        ("comment_count", re.compile(r"([\d.,]+(?:\.\d+)?[万亿wW]?)\s*(?:条评论|评论|回复)", re.I)),
    ]
    for key, pattern in patterns:
        match = pattern.search(text)
        if match:
            metrics[key] = max(metrics[key], _parse_metric_token(match.group(1)))
    return metrics


def compute_engagement_score(metrics: dict[str, int], source_kind: str = "") -> int:
    if source_kind and source_kind != "platform":
        return 0
    views = int(metrics.get("view_count") or 0)
    likes = int(metrics.get("like_count") or 0)
    favorites = int(metrics.get("favorite_count") or 0)
    comments = int(metrics.get("comment_count") or 0)
    if views or likes or favorites or comments:
        return round(views * 0.2 + likes + favorites * 1.5 + comments * 2)
    return 0


def format_published_at(value: Any) -> str:
    if value in (None, "", 0, "0"):
        return ""
    if isinstance(value, datetime):
        return value.strftime("%Y-%m-%d %H:%M:%S")
    if isinstance(value, (int, float)) or (isinstance(value, str) and str(value).strip().isdigit()):
        timestamp = int(float(value))
        if timestamp > 10_000_000_000:
            timestamp //= 1000
        if timestamp <= 0:
            return ""
        try:
            return datetime.fromtimestamp(timestamp).strftime("%Y-%m-%d %H:%M:%S")
        except (OverflowError, OSError, ValueError):
            return ""
    text = str(value).strip().replace("T", " ").replace("/", "-")
    for size, fmt in ((19, "%Y-%m-%d %H:%M:%S"), (16, "%Y-%m-%d %H:%M"), (10, "%Y-%m-%d")):
        try:
            return datetime.strptime(text[:size], fmt).strftime("%Y-%m-%d %H:%M:%S")
        except ValueError:
            continue
    try:
        parsed = parsedate_to_datetime(str(value).strip())
    except (TypeError, ValueError, IndexError):
        return ""
    if parsed.tzinfo is not None:
        parsed = parsed.astimezone().replace(tzinfo=None)
    return parsed.strftime("%Y-%m-%d %H:%M:%S")


def parse_published_at_from_text(text: str) -> str:
    blob = str(text or "")
    if not blob:
        return ""
    now = datetime.now()
    relative = re.search(r"(\d+)\s*(分钟|小时|天|周|个月)前", blob)
    if relative:
        amount = int(relative.group(1))
        unit = relative.group(2)
        delta = {
            "分钟": timedelta(minutes=amount),
            "小时": timedelta(hours=amount),
            "天": timedelta(days=amount),
            "周": timedelta(weeks=amount),
            "个月": timedelta(days=amount * 30),
        }[unit]
        return (now - delta).strftime("%Y-%m-%d %H:%M:%S")
    english = re.search(r"(\d+)\s*(minute|hour|day|week|month)s?\s+ago", blob, re.I)
    if english:
        amount = int(english.group(1))
        unit = english.group(2).lower()
        delta = {
            "minute": timedelta(minutes=amount),
            "hour": timedelta(hours=amount),
            "day": timedelta(days=amount),
            "week": timedelta(weeks=amount),
            "month": timedelta(days=amount * 30),
        }[unit]
        return (now - delta).strftime("%Y-%m-%d %H:%M:%S")
    absolute = re.search(r"(20\d{2})[-/.年](\d{1,2})[-/.月](\d{1,2})", blob)
    if absolute:
        try:
            return datetime(
                int(absolute.group(1)),
                int(absolute.group(2)),
                int(absolute.group(3)),
            ).strftime("%Y-%m-%d %H:%M:%S")
        except ValueError:
            return ""
    return ""


def published_datetime(item: dict[str, Any]) -> datetime | None:
    raw = item.get("published_at") or item.get("publishedAt") or ""
    text = format_published_at(raw) or parse_published_at_from_text(
        f"{item.get('title', '')} {item.get('content', '')}"
    )
    if not text:
        return None
    try:
        return datetime.strptime(text, "%Y-%m-%d %H:%M:%S")
    except ValueError:
        return None


def is_shallow_official_url(url: str) -> bool:
    parsed = urlsplit(str(url or "").strip())
    path = (parsed.path or "/").strip("/")
    if not path:
        return True
    return bool(re.fullmatch(r"[A-Za-z]{2}(?:-[A-Za-z]{2})?", path))


def title_fingerprint(title: str) -> str:
    text = re.sub(r"\s+", "", str(title or "").lower())
    return re.sub(r"[^\w\u4e00-\u9fff]", "", text)


def _best_source_rank(item: dict[str, Any]) -> int | None:
    ranks: list[int] = []
    source_ranks = item.get("source_ranks")
    if isinstance(source_ranks, dict):
        for rank in source_ranks.values():
            if isinstance(rank, int) and not isinstance(rank, bool) and rank > 0:
                ranks.append(rank)
    source_rank = item.get("source_rank")
    if isinstance(source_rank, int) and not isinstance(source_rank, bool) and source_rank > 0:
        ranks.append(source_rank)
    return min(ranks) if ranks else None


def compute_official_heat(item: dict[str, Any]) -> int:
    rank = _best_source_rank(item) or 10
    rank_score = round((11 - min(max(rank, 1), 10)) / 10 * 40)
    providers = item.get("discovered_by") or (
        [item.get("search_provider")] if item.get("search_provider") else []
    )
    if isinstance(providers, str):
        providers = [part.strip() for part in providers.split(",") if part.strip()]
    provider_count = len(
        {provider for provider in providers if provider in SEARCH_PROVIDERS or provider in CRAWL_SOURCE_LABELS}
    )
    corroboration = min(40, max(0, provider_count - 1) * 20)
    published = published_datetime(item)
    if published is None:
        freshness = 8
    else:
        age_hours = max(0.0, (datetime.now() - published).total_seconds() / 3600)
        if age_hours <= 24:
            freshness = 20
        elif age_hours <= 72:
            freshness = 12
        elif age_hours <= 24 * FRESHNESS_DAYS:
            freshness = 6
        else:
            freshness = 0
    return min(100, rank_score + corroboration + freshness)


def is_zhihu_url(url: str) -> bool:
    host = (urlsplit(str(url or "")).hostname or "").lower()
    return host.endswith("zhihu.com")


def zhihu_item_from_api(item: dict[str, Any]) -> bool:
    if not is_zhihu_url(str(item.get("url") or "")):
        return True
    providers = item.get("discovered_by") or []
    if isinstance(providers, str):
        providers = [part.strip() for part in providers.split(",") if part.strip()]
    return "zhihu" in providers or item.get("search_provider") == "zhihu"


def compute_weibo_heat(num: Any, rank: Any = None) -> int:
    heat_num = _as_int(num)
    try:
        heat_rank = int(rank or 50)
    except (TypeError, ValueError):
        heat_rank = 50
    rank_score = round((51 - min(max(heat_rank, 1), 50)) / 50 * 40)
    num_score = min(60, round(heat_num / 20000))
    return min(100, rank_score + num_score)


def _item_host(item: dict[str, Any]) -> str:
    return (urlsplit(str(item.get("url") or "")).hostname or "").lower()


def _is_weibo_item(item: dict[str, Any]) -> bool:
    platform = str(item.get("platform") or "")
    host = _item_host(item)
    return platform == "weibo" or host.endswith("weibo.com") or host.endswith("weibo.cn")


def _is_hackernews_item(item: dict[str, Any]) -> bool:
    platform = str(item.get("platform") or "")
    host = _item_host(item)
    providers = item.get("discovered_by") or []
    if isinstance(providers, str):
        providers = [part.strip() for part in providers.split(",") if part.strip()]
    return (
        platform == "hackernews"
        or host.endswith("ycombinator.com")
        or item.get("search_provider") == "hackernews"
        or "hackernews" in providers
    )


def platform_heat_floor(item: dict[str, Any]) -> int | None:
    if not uses_platform_metrics(item):
        return None
    platform = str(item.get("platform") or "")
    host = _item_host(item)
    if platform == "zhihu" or host.endswith("zhihu.com"):
        return ZHIHU_HEAT_MIN
    if platform == "bilibili" or host.endswith("bilibili.com"):
        return BILIBILI_HEAT_MIN
    if _is_weibo_item(item):
        return WEIBO_HEAT_MIN
    if _is_hackernews_item(item):
        return HACKERNEWS_HEAT_MIN
    return None


def passes_platform_heat(item: dict[str, Any]) -> bool:
    floor = platform_heat_floor(item)
    if floor is None:
        return True
    return int(item.get("engagement_score") or 0) >= floor


def uses_platform_metrics(item: dict[str, Any]) -> bool:
    url = str(item.get("url") or "")
    host = (urlsplit(url).hostname or "").lower()
    platform = str(item.get("platform") or "")
    return (
        platform in {"zhihu", "bilibili", "weibo", "hackernews"}
        or host.endswith("zhihu.com")
        or host.endswith("bilibili.com")
        or host.endswith("weibo.com")
        or host.endswith("weibo.cn")
        or host.endswith("ycombinator.com")
        or _is_hackernews_item(item)
    )


def apply_monitor_heat(item: dict[str, Any]) -> dict[str, Any]:
    enrich_publisher_fields(item)
    published = published_datetime(item)
    if published:
        stamp = published.strftime("%Y-%m-%d %H:%M:%S")
        item["publishedAt"] = stamp
        item["published_at"] = stamp
    url = _canonical_content_url(str(item.get("url") or ""))
    if url:
        item["url"] = url
        item["canonical_url"] = url
    if uses_platform_metrics(item):
        if _is_weibo_item(item):
            item["engagement_score"] = compute_weibo_heat(
                item.get("like_count") or item.get("view_count"),
                item.get("source_rank") or _best_source_rank(item),
            )
        return item
    item["engagement_score"] = compute_official_heat(item)
    return item


def select_monitor_items(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    kept: list[dict[str, Any]] = []
    by_title: dict[str, int] = {}
    cutoff = datetime.now() - timedelta(days=FRESHNESS_DAYS)
    for raw in items:
        item = apply_monitor_heat(dict(raw))
        url = str(item.get("url") or "")
        if not zhihu_item_from_api(item):
            continue
        if not uses_platform_metrics(item) and is_shallow_official_url(url):
            continue
        published = published_datetime(item)
        if published and published < cutoff:
            continue
        if uses_platform_metrics(item):
            if not passes_platform_heat(item):
                continue
        elif int(item.get("engagement_score") or 0) < OFFICIAL_HEAT_MIN:
            continue
        fingerprint = title_fingerprint(str(item.get("title") or ""))
        if fingerprint and fingerprint in by_title:
            previous = kept[by_title[fingerprint]]
            if int(item.get("engagement_score") or 0) > int(previous.get("engagement_score") or 0):
                kept[by_title[fingerprint]] = item
            continue
        if fingerprint:
            by_title[fingerprint] = len(kept)
        kept.append(item)
    return kept


def drop_seen_hotspots(items: list[dict[str, Any]], seen_urls: set[str]) -> list[dict[str, Any]]:
    fresh = []
    for item in items:
        key = _canonical_content_url(str(item.get("canonical_url") or item.get("url") or ""))
        if key and key in seen_urls:
            continue
        fresh.append(item)
    return fresh


def enrich_publisher_fields(item: dict[str, Any]) -> dict[str, Any]:
    hostname = _publisher_hostname_from_item(item)
    if hostname and not item.get("publisher"):
        item["publisher"] = hostname
    kind, label, platform = classify_publisher(hostname)
    stored_kind = str(item.get("source_kind") or "")
    if stored_kind == "media":
        stored_kind = "official"
    item["source_kind"] = stored_kind or kind
    item["publisher_label"] = item.get("publisher_label") or label
    item["platform"] = item.get("platform") or platform
    metrics = parse_engagement_metrics(item.get("title", ""), item.get("content", ""), item.get("summary", ""))
    for key in ("view_count", "like_count", "favorite_count", "comment_count"):
        current = int(item.get(key) or 0)
        parsed = int(metrics.get(key) or 0)
        item[key] = max(current, parsed)
    item["engagement_score"] = max(
        int(item.get("engagement_score") or 0),
        compute_engagement_score(
            {
                "view_count": item.get("view_count", 0),
                "like_count": item.get("like_count", 0),
                "favorite_count": item.get("favorite_count", 0),
                "comment_count": item.get("comment_count", 0),
            },
            str(item.get("source_kind") or ""),
        ),
    )
    if _is_weibo_item(item):
        item["engagement_score"] = compute_weibo_heat(
            item.get("like_count") or item.get("view_count"),
            item.get("source_rank") or _best_source_rank(item),
        )
    if not item.get("discovered_by"):
        legacy_codes = _legacy_discovered_by_codes(item)
        search_code = item.get("search_provider")
        if search_code in SEARCH_SOURCE_LABELS:
            legacy_codes = list(dict.fromkeys([*legacy_codes, str(search_code)]))
        if legacy_codes:
            item["discovered_by"] = legacy_codes
    published = format_published_at(item.get("published_at") or item.get("publishedAt") or "")
    if not published:
        published = parse_published_at_from_text(f"{item.get('title', '')} {item.get('content', '')}")
    if published:
        item["publishedAt"] = published
        item["published_at"] = published
    url = _canonical_content_url(str(item.get("url") or ""))
    if url:
        item["url"] = url
        item["canonical_url"] = item.get("canonical_url") or url
    return item


PLACEHOLDER_SUMMARIES = {
    "本轮未生成事件摘要，请查看原文。",
    "AI 摘要生成失败，请查看原文。",
    "未获取到正文内容，暂时无法确认事件经过。",
}


def fallback_hotspot_summary(item: dict[str, Any]) -> str:
    title = str(item.get("title") or "").strip()
    snippet = str(item.get("content") or "").strip()
    if snippet and snippet not in {"-", "—", "无", "暂无"} and snippet != title:
        return snippet
    return title


def is_placeholder_summary(summary: str) -> bool:
    text = str(summary or "").strip()
    return (not text) or text in PLACEHOLDER_SUMMARIES or "未生成事件摘要" in text or "摘要生成失败" in text


def normalize_hotspot_record(row: dict[str, Any]) -> dict[str, Any]:
    item = dict(row)
    enrich_publisher_fields(item)
    if is_placeholder_summary(str(item.get("summary") or "")):
        item["summary"] = fallback_hotspot_summary(item)
    return item


def visible_hotspot_record(item: dict[str, Any]) -> bool:
    return zhihu_item_from_api(item) and passes_platform_heat(item)


def _hn_item_id(url: str) -> str | None:
    parsed = urlsplit(url)
    hostname = (parsed.hostname or "").lower()
    if not hostname.endswith("ycombinator.com"):
        return None
    if parsed.path.rstrip("/") != "/item":
        return None
    item_id = (parse_qs(parsed.query).get("id") or [None])[0]
    return str(item_id) if item_id else None


def _apply_metrics(item: dict[str, Any], metrics: dict[str, int]) -> None:
    for key in ("view_count", "like_count", "favorite_count", "comment_count"):
        item[key] = max(int(item.get(key) or 0), int(metrics.get(key) or 0))
    item["engagement_score"] = max(
        int(item.get("engagement_score") or 0),
        compute_engagement_score(
            {
                "view_count": item.get("view_count", 0),
                "like_count": item.get("like_count", 0),
                "favorite_count": item.get("favorite_count", 0),
                "comment_count": item.get("comment_count", 0),
            },
            str(item.get("source_kind") or "platform"),
        ),
    )


def _bilibili_bvid(url: str) -> str | None:
    match = re.search(r"(BV[0-9A-Za-z]{10})", url or "")
    return match.group(1) if match else None


def _parse_zhihu_metrics(html: str) -> dict[str, int]:
    metrics = {"view_count": 0, "like_count": 0, "favorite_count": 0, "comment_count": 0}
    patterns = {
        "like_count": [r'"voteupCount"\s*:\s*(\d+)', r'"voteup_count"\s*:\s*(\d+)'],
        "comment_count": [r'"commentCount"\s*:\s*(\d+)', r'"comment_count"\s*:\s*(\d+)'],
        "favorite_count": [r'"favlistsCount"\s*:\s*(\d+)', r'"favoriteCount"\s*:\s*(\d+)'],
        "view_count": [r'"visitCount"\s*:\s*(\d+)', r'"readCount"\s*:\s*(\d+)', r'"pv"\s*:\s*(\d+)'],
    }
    for key, regexes in patterns.items():
        for pattern in regexes:
            match = re.search(pattern, html)
            if match:
                metrics[key] = max(metrics[key], int(match.group(1)))
    parsed = parse_engagement_metrics(html)
    for key, value in parsed.items():
        metrics[key] = max(metrics.get(key, 0), int(value or 0))
    return metrics


def _record_comment_sample(item: dict[str, Any], value: Any) -> None:
    # Parsed text and the default 0 in comment_count are not observations.
    if value is not None and str(value).isascii() and str(value).isdigit():
        item["comment_sample"] = {
            "count": int(value), "time": datetime.now().isoformat(timespec="seconds"),
        }


async def enrich_hotspot_engagement(items: list[dict[str, Any]]) -> None:
    hn_targets: list[tuple[int, str]] = []
    bili_targets: list[tuple[int, str]] = []
    zhihu_targets: list[int] = []
    for index, item in enumerate(items):
        enrich_publisher_fields(item)
        if item.get("source_kind") != "platform":
            continue
        url = str(item.get("url") or "")
        hn_id = _hn_item_id(url)
        if hn_id:
            hn_targets.append((index, hn_id))
            continue
        bvid = _bilibili_bvid(url)
        if bvid and (int(item.get("engagement_score") or 0) <= 0 or item.get("recheck")):
            bili_targets.append((index, bvid))
            continue
        hostname = _publisher_hostname_from_item(item)
        if hostname.endswith("zhihu.com") and int(item.get("engagement_score") or 0) <= 0:
            zhihu_targets.append(index)

    async with httpx.AsyncClient(timeout=8.0, follow_redirects=True, headers=BROWSER_HEADERS) as client:
        for index, hn_id in hn_targets:
            try:
                response = await client.get(f"https://hacker-news.firebaseio.com/v0/item/{hn_id}.json")
                response.raise_for_status()
                payload = response.json() or {}
            except Exception:
                continue
            _record_comment_sample(items[index], payload.get("descendants"))
            _apply_metrics(
                items[index],
                {
                    "like_count": int(payload.get("score") or 0),
                    "comment_count": int(payload.get("descendants") or 0),
                },
            )
        if bili_targets:
            try:
                await client.get("https://www.bilibili.com/")
            except Exception:
                pass
        for index, bvid in bili_targets:
            try:
                await _wait_for_search_slot("api.bilibili.com")
                response = await client.get(f"https://api.bilibili.com/x/web-interface/view?bvid={bvid}")
                response.raise_for_status()
                payload = response.json() or {}
                stat = ((payload.get("data") or {}).get("stat") or {})
            except Exception:
                continue
            _record_comment_sample(items[index], stat.get("reply"))
            _apply_metrics(
                items[index],
                {
                    "view_count": int(stat.get("view") or 0),
                    "like_count": int(stat.get("like") or 0),
                    "favorite_count": int(stat.get("favorite") or 0),
                    "comment_count": int(stat.get("reply") or 0),
                },
            )
        for index in zhihu_targets:
            item = items[index]
            filled = await _enrich_zhihu_item_metrics(item)
            if filled:
                continue
            url = str(item.get("url") or "")
            if not url:
                continue
            try:
                await _wait_for_search_slot("www.zhihu.com")
                response = await client.get(url)
                if response.status_code != 200:
                    continue
                _apply_metrics(item, _parse_zhihu_metrics(response.text[:1_000_000]))
            except Exception:
                continue


def source_channel_labels(item: dict[str, Any]) -> list[str]:
    return [CHANNEL_LABELS[code] for code in source_channel_codes(item)]


def parse_bing_news_rss(xml_text: str, queries: list[str]) -> list[dict[str, Any]]:
    try:
        root = ET.fromstring(xml_text)
    except ET.ParseError:
        return []
    items = []
    seen_urls: set[str] = set()
    for source_rank, node in enumerate(root.findall("./channel/item"), start=1):
        title = _clean_result_text(node.findtext("title") or "")
        raw_url = (node.findtext("link") or "").strip()
        url = _canonical_content_url(_unwrap_result_url(raw_url, "bing"))
        source = _publisher(url, "bing")
        if not title or not source or url in seen_urls:
            continue
        seen_urls.add(url)
        snippet = _clean_result_text(node.findtext("description") or "")
        published = format_published_at(node.findtext("pubDate") or "")
        items.append(
            {
                "title": title,
                "content": snippet,
                "url": url,
                "source": source,
                "publishedAt": published,
                "published_at": published,
                "engagement": 0,
                "tags": queries,
                "search_provider": "bing",
                "discovered_by": ["bing"],
                "source_rank": source_rank,
                "live": True,
            }
        )
        if len(items) == 10:
            break
    return items


def parse_search_results(provider: str, html: str, queries: list[str]) -> list[dict[str, Any]]:
    if provider not in SEARCH_PROVIDERS:
        raise ValueError(f"不支持的网页搜索来源：{provider}")
    parser = _SearchHTMLParser()
    parser.feed(html)
    items = []
    seen_urls: set[str] = set()
    for source_rank, container in enumerate(_result_containers(parser.root, provider), start=1):
        title, raw_url = _result_title(container, provider)
        if provider == "sogou" and "大家还在搜" in title:
            continue
        unwrapped = _unwrap_result_url(raw_url, provider)
        pending_redirect = provider == "sogou" and _is_sogou_redirect_url(unwrapped)
        url = unwrapped if pending_redirect else _canonical_content_url(unwrapped)
        source = _publisher(url, provider)
        if not title or url in seen_urls or (not source and not pending_redirect):
            continue
        seen_urls.add(url)
        snippet = _result_snippet(container, provider)
        items.append(
            {
                "title": title,
                "content": snippet,
                "url": url,
                "source": source or "sogou.com",
                "publishedAt": parse_published_at_from_text(f"{title} {snippet}"),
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


async def _wait_for_search_slot(host: str, min_interval: float | None = None) -> None:
    interval = SEARCH_MIN_INTERVAL_SECONDS if min_interval is None else min_interval
    lock = _rate_limiter_locks.setdefault(host, asyncio.Lock())
    async with lock:
        now = asyncio.get_running_loop().time()
        wait = interval - (now - _last_search_request.get(host, 0))
        if wait > 0:
            await asyncio.sleep(wait)
        _last_search_request[host] = asyncio.get_running_loop().time()


async def _fetch_search_page(provider: str, query: str) -> str:
    template = SEARCH_PROVIDERS[provider]
    url = template.format(query=quote_plus(query))
    host = urlsplit(url).hostname or provider
    await _wait_for_search_slot(host)
    headers = {
        **BROWSER_HEADERS,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    }
    async with httpx.AsyncClient(timeout=10.0, follow_redirects=False, headers=headers) as client:
        response = await client.get(url)
        response.raise_for_status()
        return response.text[:2_000_000]


def usable_hotspot_text(item: dict[str, Any], article_text: str = "") -> str:
    title = str(item.get("title") or "").strip()
    snippet = str(item.get("content") or "").strip()
    if article_text.strip():
        return article_text.strip()
    if snippet and snippet not in {"-", "—", "无", "暂无"} and snippet != title:
        return snippet
    return ""


async def _fetch_bilibili_video_text(url: str) -> str:
    bvid = _bilibili_bvid(url)
    if not bvid:
        return ""
    headers = {**BROWSER_HEADERS, "Referer": "https://www.bilibili.com/"}
    try:
        async with httpx.AsyncClient(timeout=10.0, follow_redirects=True, headers=headers) as client:
            await client.get("https://www.bilibili.com/")
            await _wait_for_search_slot("api.bilibili.com")
            response = await client.get(f"https://api.bilibili.com/x/web-interface/view?bvid={bvid}")
            response.raise_for_status()
            payload = response.json() or {}
    except (httpx.HTTPError, OSError, ValueError):
        return ""
    data = payload.get("data") if isinstance(payload, dict) else None
    if not isinstance(data, dict):
        return ""
    title = _clean_result_text(str(data.get("title") or ""))
    desc = _clean_result_text(str(data.get("desc") or data.get("description") or ""))
    if desc and desc not in {"-", "—"} and desc != title:
        return desc[:12_000]
    return ""


async def fetch_article_text(url: str) -> tuple[str, str | None]:
    if not _publisher(url, "bing"):
        return "", "原文地址不在可信发布方范围内"

    headers = {
        **BROWSER_HEADERS,
        "Accept": "text/html,application/xhtml+xml",
        "Referer": "https://www.bilibili.com/" if "bilibili.com" in url else "https://www.bing.com/",
    }
    html_error = ""
    html = ""
    try:
        async with httpx.AsyncClient(timeout=10.0, follow_redirects=True, headers=headers) as client:
            async with client.stream("GET", url) as response:
                if response.status_code != 200:
                    html_error = f"原文网页返回 HTTP {response.status_code}"
                else:
                    content_type = response.headers.get("content-type", "").lower()
                    if "text/html" not in content_type and "application/xhtml+xml" not in content_type:
                        html_error = "原文不是可读取的网页"
                    else:
                        body = bytearray()
                        async for chunk in response.aiter_bytes():
                            body.extend(chunk[: max(0, 1_000_000 - len(body))])
                            if len(body) >= 1_000_000:
                                break
                        html = bytes(body).decode(response.encoding or "utf-8", errors="replace")
    except httpx.HTTPError as exc:
        html_error = f"原文抓取失败：{exc}"

    text = extract_article_text(html) if html else ""
    if text:
        return text, None

    bili_text = await _fetch_bilibili_video_text(url)
    if bili_text:
        return bili_text, None
    return "", html_error or "网页未提取到正文或摘要"


def _as_int(value: Any) -> int:
    if isinstance(value, bool):
        return 0
    if isinstance(value, int):
        return max(0, value)
    if isinstance(value, float):
        return max(0, int(value))
    return _parse_metric_token(str(value or ""))


def _clean_result_text(value: str) -> str:
    text = html_lib.unescape(re.sub(r"<[^>]+>", "", value or ""))
    return re.sub(r"\s+", " ", text).strip()


def _first_query(queries: list[str]) -> str:
    return next((item.strip() for item in queries if item.strip()), "AI")


def _platform_item(
    *,
    title: str,
    content: str,
    url: str,
    source: str,
    rank: int,
    metrics: dict[str, int] | None = None,
    published_at: Any = "",
) -> dict[str, Any] | None:
    publisher = _publisher(url, "bing")
    url = _canonical_content_url(url)
    if not title or not publisher or not url:
        return None
    published = format_published_at(published_at)
    item = {
        "title": title,
        "content": content,
        "url": url,
        "canonical_url": url,
        "source": publisher,
        "publishedAt": published,
        "published_at": published,
        "engagement": 0,
        "tags": [],
        "search_provider": source,
        "discovered_by": [source],
        "source_rank": rank,
        "live": True,
        "view_count": 0,
        "like_count": 0,
        "favorite_count": 0,
        "comment_count": 0,
        "engagement_score": 0,
    }
    if metrics:
        _apply_metrics(item, metrics)
    return item


def _bilibili_search_items(videos: list[dict[str, Any]]) -> list[dict[str, Any]]:
    items = []
    for rank, video in enumerate(videos[:10], start=1):
        if not isinstance(video, dict):
            continue
        bvid = str(video.get("bvid") or "")
        url = f"https://www.bilibili.com/video/{bvid}" if bvid else str(video.get("arcurl") or "").replace("http://", "https://")
        item = _platform_item(
            title=_clean_result_text(str(video.get("title") or "")),
            content=_clean_result_text(str(video.get("description") or video.get("desc") or "")),
            url=url,
            source="bilibili",
            rank=rank,
            published_at=video.get("pubdate") or video.get("created") or "",
            metrics={
                "view_count": _as_int(video.get("play")),
                "like_count": _as_int(video.get("like")),
                "favorite_count": _as_int(video.get("favorites")),
                "comment_count": _as_int(video.get("review")),
            },
        )
        if item:
            _record_comment_sample(item, video.get("review"))
            items.append(item)
    return items


async def _search_bilibili(queries: list[str]) -> dict[str, Any]:
    query = _first_query(queries)
    headers = {
        **BROWSER_HEADERS,
        "Referer": "https://search.bilibili.com/",
        "Cookie": f"buvid3={uuid.uuid4()}infoc",
    }
    videos: list[dict[str, Any]] = []
    try:
        await _wait_for_search_slot("api.bilibili.com")
        async with httpx.AsyncClient(timeout=12.0, follow_redirects=True, headers=headers) as client:
            await client.get("https://www.bilibili.com/")
            response = await client.get(
                "https://api.bilibili.com/x/web-interface/search/type",
                params={
                    "keyword": query,
                    "search_type": "video",
                    "order": "pubdate",
                    "page": 1,
                    "pagesize": 20,
                },
            )
            response.raise_for_status()
            payload = response.json() or {}
            if int(payload.get("code") or 0) == 0:
                videos = list(((payload.get("data") or {}).get("result") or []))
            if not videos:
                fallback = await client.get(
                    "https://api.bilibili.com/x/web-interface/search/all/v2",
                    params={"keyword": query},
                )
                fallback.raise_for_status()
                groups = (((fallback.json() or {}).get("data") or {}).get("result") or [])
                videos = next((group.get("data") or [] for group in groups if group.get("result_type") == "video"), [])
    except (httpx.HTTPError, OSError, ValueError) as exc:
        return {"ok": False, "source": "bilibili", "count": 0, "items": [], "error": f"哔哩哔哩搜索失败：{exc}"}
    items = _bilibili_search_items(videos)
    return {"ok": True, "source": "bilibili", "count": len(items), "items": items, "live": True}


def _zhihu_item_matches(item: dict[str, Any], query: str) -> bool:
    blob = f"{item.get('title', '')} {item.get('content', '')}".lower()
    needle = query.strip().lower()
    if not needle:
        return True
    if needle in blob:
        return True
    return any(part and part in blob for part in needle.split())


async def _search_zhihu_via_bing(query: str) -> list[dict[str, Any]]:
    await _wait_for_search_slot("www.bing.com")
    url = f"https://www.bing.com/search?q={quote_plus('site:zhihu.com ' + query)}&format=rss"
    async with httpx.AsyncClient(timeout=12.0, follow_redirects=True, headers=BROWSER_HEADERS) as client:
        response = await client.get(url)
        response.raise_for_status()
        root = ET.fromstring(response.text)
    items = []
    for rank, node in enumerate(root.findall("./channel/item"), start=1):
        link = (node.findtext("link") or "").strip()
        hostname = (urlsplit(link).hostname or "").lower()
        if not hostname.endswith("zhihu.com"):
            continue
        item = _platform_item(
            title=_clean_result_text(node.findtext("title") or ""),
            content=_clean_result_text(node.findtext("description") or ""),
            url=link,
            source="zhihu",
            rank=rank,
        )
        if item and _zhihu_item_matches(item, query):
            items.append(item)
        if len(items) >= 10:
            break
    return items


def _load_local_env() -> None:
    from .db import load_env_file

    load_env_file()


def _zhihu_access_secret() -> str:
    _load_local_env()
    return os.getenv("ZHIHU_ACCESS_SECRET", "").strip()


def _canonical_content_url(url: str) -> str:
    parsed = urlsplit(str(url or "").strip())
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        return str(url or "").strip()
    host = parsed.netloc.lower()
    if host.startswith("www."):
        host = host[4:]
    bvid = _bilibili_bvid(url)
    if bvid and host.endswith("bilibili.com"):
        return f"https://www.bilibili.com/video/{bvid}"
    path = parsed.path or "/"
    if path != "/" and path.endswith("/"):
        path = path.rstrip("/")
    if path == "/":
        path = ""
    keep_query = (
        host == "mp.weixin.qq.com"
        or (host.endswith("sogou.com") and path.startswith("/link"))
        or (host.endswith("ycombinator.com") and path.rstrip("/") == "/item")
        or (host.endswith("weibo.com") and (path.startswith("/weibo") or path.startswith("/search")))
        or host.endswith("weibo.cn")
    )
    query = parsed.query if keep_query else ""
    return urlunsplit(("https", host, path, query, ""))


def _zhihu_openapi_headers() -> dict[str, str] | None:
    secret = _zhihu_access_secret()
    if not secret:
        return None
    return {
        "Authorization": f"Bearer {secret}",
        "X-Request-Timestamp": str(int(time.time())),
        "Content-Type": "application/json",
    }


def _zhihu_openapi_items(payload: dict[str, Any]) -> list[dict[str, Any]]:
    rows = ((payload.get("Data") or {}).get("Items") or []) if isinstance(payload, dict) else []
    items: list[dict[str, Any]] = []
    for rank, row in enumerate(rows, start=1):
        if not isinstance(row, dict):
            continue
        item = _platform_item(
            title=_clean_result_text(str(row.get("Title") or "")),
            content=_clean_result_text(str(row.get("ContentText") or "")),
            url=_canonical_content_url(str(row.get("Url") or "")),
            source="zhihu",
            rank=rank,
            published_at=row.get("EditTime") or row.get("CreateTime") or "",
            metrics={
                "like_count": _as_int(row.get("VoteUpCount")),
                "comment_count": _as_int(row.get("CommentCount")),
            },
        )
        if item:
            items.append(item)
    return items


async def _search_zhihu_openapi(query: str) -> list[dict[str, Any]]:
    headers = _zhihu_openapi_headers()
    if not headers:
        return []
    await _wait_for_search_slot("developer.zhihu.com")
    cutoff = int(time.time()) - FRESHNESS_DAYS * 24 * 3600
    async with httpx.AsyncClient(timeout=12.0, follow_redirects=True, headers=headers) as client:
        response = await client.get(
            "https://developer.zhihu.com/api/v1/content/zhihu_search",
            params={"Query": query, "Count": 10, "SortBy": f"EditTime:desc:({cutoff},)"},
        )
        response.raise_for_status()
        payload = response.json() or {}
        if int(payload.get("Code") or 0) != 0:
            response = await client.get(
                "https://developer.zhihu.com/api/v1/content/zhihu_search",
                params={"Query": query, "Count": 10, "SortBy": "EditTime:desc"},
            )
            response.raise_for_status()
            payload = response.json() or {}
    if int(payload.get("Code") or 0) != 0:
        raise ValueError(payload.get("Message") or f"知乎开放平台返回 Code {payload.get('Code')}")
    return _zhihu_openapi_items(payload)


async def _enrich_zhihu_item_metrics(item: dict[str, Any]) -> bool:
    title = str(item.get("title") or "").strip()
    url = _canonical_content_url(str(item.get("url") or ""))
    if not title:
        return False
    try:
        rows = await _search_zhihu_openapi(title)
    except (httpx.HTTPError, OSError, ValueError):
        return False
    matched = next(
        (
            row
            for row in rows
            if _canonical_content_url(str(row.get("url") or "")) == url
            or str(row.get("title") or "").strip() == title
        ),
        rows[0] if len(rows) == 1 else None,
    )
    if not matched:
        return False
    _apply_metrics(
        item,
        {
            "like_count": int(matched.get("like_count") or 0),
            "comment_count": int(matched.get("comment_count") or 0),
        },
    )
    if not str(item.get("content") or "").strip() and matched.get("content"):
        item["content"] = matched["content"]
    return int(item.get("engagement_score") or 0) > 0


async def _search_zhihu(queries: list[str]) -> dict[str, Any]:
    query = _first_query(queries)
    try:
        items = await _search_zhihu_openapi(query)
    except (httpx.HTTPError, OSError, ValueError) as exc:
        return {"ok": False, "source": "zhihu", "count": 0, "items": [], "error": f"知乎开放平台搜索失败：{exc}"}
    return {"ok": True, "source": "zhihu", "count": len(items), "items": items, "live": True}


def _query_matches_text(text: str, queries: list[str]) -> bool:
    blob = str(text or "").lower()
    if not blob:
        return False
    for query in queries:
        needle = str(query or "").strip().lower()
        if needle and needle in blob:
            return True
    return False


def _weibo_hot_items(rows: list[dict[str, Any]], queries: list[str]) -> list[dict[str, Any]]:
    items = []
    for row in rows:
        if not isinstance(row, dict) or row.get("is_ad"):
            continue
        word = _clean_result_text(str(row.get("word") or row.get("note") or ""))
        note = _clean_result_text(str(row.get("note") or word))
        scheme = _clean_result_text(str(row.get("word_scheme") or word))
        if not word or not _query_matches_text(f"{word} {note} {scheme}", queries):
            continue
        rank = _as_int(row.get("realpos") or row.get("rank")) or (len(items) + 1)
        heat_num = _as_int(row.get("num"))
        item = _platform_item(
            title=word,
            content=note or f"微博热搜：{word}",
            url=f"https://s.weibo.com/weibo?q={quote(scheme or word)}",
            source="weibo",
            rank=rank,
            metrics={"like_count": heat_num},
        )
        if item:
            item["engagement_score"] = compute_weibo_heat(heat_num, rank)
            items.append(item)
        if len(items) >= 10:
            break
    return items


def _hackernews_search_items(hits: list[dict[str, Any]]) -> list[dict[str, Any]]:
    items = []
    for rank, hit in enumerate(hits[:20], start=1):
        if not isinstance(hit, dict):
            continue
        item_id = str(hit.get("objectID") or hit.get("story_id") or "").strip()
        title = _clean_result_text(str(hit.get("title") or ""))
        original = str(hit.get("url") or "").strip()
        discussion = f"https://news.ycombinator.com/item?id={item_id}" if item_id else ""
        url = discussion or original
        content = _clean_result_text(str(hit.get("story_text") or ""))
        if original and original not in content:
            content = f"{content} {original}".strip() if content else original
        item = _platform_item(
            title=title,
            content=content,
            url=url,
            source="hackernews",
            rank=rank,
            published_at=hit.get("created_at") or hit.get("created_at_i") or "",
            metrics={
                "like_count": _as_int(hit.get("points")),
                "comment_count": _as_int(hit.get("num_comments")),
            },
        )
        if item:
            _record_comment_sample(item, hit.get("num_comments"))
            items.append(item)
        if len(items) >= 10:
            break
    return items


async def _search_weibo(queries: list[str]) -> dict[str, Any]:
    headers = {**BROWSER_HEADERS, "Referer": "https://weibo.com/"}
    try:
        await _wait_for_search_slot("weibo.com")
        async with httpx.AsyncClient(timeout=12.0, follow_redirects=True, headers=headers) as client:
            response = await client.get("https://weibo.com/ajax/side/hotSearch")
            response.raise_for_status()
            payload = response.json() or {}
    except (httpx.HTTPError, OSError, ValueError) as exc:
        return {"ok": False, "source": "weibo", "count": 0, "items": [], "error": f"微博热搜读取失败：{exc}"}
    if int(payload.get("ok") or 0) != 1:
        return {"ok": False, "source": "weibo", "count": 0, "items": [], "error": "微博热搜接口返回异常"}
    rows = list(((payload.get("data") or {}).get("realtime") or []))
    items = _weibo_hot_items(rows, queries)
    return {"ok": True, "source": "weibo", "count": len(items), "items": items, "live": True}


async def _search_hackernews(queries: list[str]) -> dict[str, Any]:
    query = _first_query(queries)
    cutoff = int(time.time()) - FRESHNESS_DAYS * 86400
    try:
        await _wait_for_search_slot("hn.algolia.com")
        async with httpx.AsyncClient(timeout=12.0, follow_redirects=True, headers=BROWSER_HEADERS) as client:
            response = await client.get(
                "https://hn.algolia.com/api/v1/search",
                params={
                    "query": query,
                    "tags": "story",
                    "hitsPerPage": 20,
                    "numericFilters": f"created_at_i>{cutoff}",
                },
            )
            response.raise_for_status()
            hits = list((response.json() or {}).get("hits") or [])
    except (httpx.HTTPError, OSError, ValueError) as exc:
        return {"ok": False, "source": "hackernews", "count": 0, "items": [], "error": f"Hacker News 搜索失败：{exc}"}
    items = _hackernews_search_items(hits)
    return {"ok": True, "source": "hackernews", "count": len(items), "items": items, "live": True}


async def _search_bing_news(query: str, queries: list[str]) -> list[dict[str, Any]]:
    await _wait_for_search_slot("www.bing.com")
    url = f"https://www.bing.com/news/search?q={quote_plus(query)}&format=rss"
    async with httpx.AsyncClient(timeout=12.0, follow_redirects=True, headers=BROWSER_HEADERS) as client:
        response = await client.get(url)
        response.raise_for_status()
        return parse_bing_news_rss(response.text, queries)


async def _search_bing(queries: list[str]) -> dict[str, Any]:
    query = _first_query(queries)
    news_error = ""
    try:
        items = await _search_bing_news(query, queries)
        if items:
            return {"ok": True, "source": "bing", "count": len(items), "items": items, "live": True}
    except (httpx.HTTPError, OSError, ET.ParseError, ValueError) as exc:
        news_error = str(exc)
    try:
        html = await _fetch_search_page("bing", query)
    except (httpx.HTTPError, OSError) as exc:
        detail = str(exc) if not news_error else f"{news_error}; {exc}"
        return {
            "ok": False,
            "source": "bing",
            "count": 0,
            "items": [],
            "error": f"bing 网页搜索失败：{detail}",
        }
    items = parse_search_results("bing", html, queries)
    return {"ok": True, "source": "bing", "count": len(items), "items": items, "live": True}


def _is_sogou_redirect_url(url: str) -> bool:
    parsed = urlsplit(str(url or ""))
    hostname = (parsed.hostname or "").lower()
    return hostname.endswith("sogou.com") and parsed.path.startswith("/link")


def _sogou_blocked(html: str, url: str = "") -> bool:
    blob = f"{url}\n{html[:8000]}".lower()
    return any(
        marker in blob
        for marker in (
            "sogou.com/captcha",
            "antispider",
            "anti-captcha",
            "此验证码用于确认",
            "请输入验证码",
        )
    )


def _sogou_in_cooldown() -> bool:
    return time.time() < _sogou_blocked_until


def _mark_sogou_blocked() -> None:
    global _sogou_blocked_until
    _sogou_blocked_until = time.time() + SOGOU_COOLDOWN_SECONDS


async def _fetch_sogou_page(query: str) -> tuple[str, str]:
    url = SEARCH_PROVIDERS["sogou"].format(query=quote_plus(query))
    await _wait_for_search_slot("www.sogou.com", SOGOU_MIN_INTERVAL_SECONDS)
    headers = {
        **BROWSER_HEADERS,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Referer": "https://www.sogou.com/",
    }
    async with httpx.AsyncClient(timeout=12.0, follow_redirects=True, headers=headers) as client:
        response = await client.get(url)
        response.raise_for_status()
        return response.text[:2_000_000], str(response.url)


async def _resolve_sogou_redirects(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    pending = [item for item in items if _is_sogou_redirect_url(str(item.get("url") or ""))]
    if not pending:
        return items
    headers = {
        **BROWSER_HEADERS,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Referer": "https://www.sogou.com/",
    }
    resolved: list[dict[str, Any]] = []
    async with httpx.AsyncClient(timeout=8.0, follow_redirects=True, headers=headers) as client:
        for item in items:
            url = str(item.get("url") or "")
            if not _is_sogou_redirect_url(url):
                resolved.append(item)
                continue
            try:
                await _wait_for_search_slot("www.sogou.com", SOGOU_MIN_INTERVAL_SECONDS)
                response = await client.get(url)
                final_url = _canonical_content_url(str(response.url))
            except (httpx.HTTPError, OSError):
                continue
            source = _publisher(final_url, "sogou")
            if not source:
                continue
            item["url"] = final_url
            item["canonical_url"] = final_url
            item["source"] = source
            resolved.append(item)
    return resolved


async def _search_sogou(queries: list[str]) -> dict[str, Any]:
    if _sogou_in_cooldown():
        return {
            "ok": False,
            "source": "sogou",
            "count": 0,
            "items": [],
            "error": "sogou 搜索失败：触发安全验证，冷却中",
        }
    query = _first_query(queries)
    try:
        html, final_url = await _fetch_sogou_page(query)
    except (httpx.HTTPError, OSError) as exc:
        return {
            "ok": False,
            "source": "sogou",
            "count": 0,
            "items": [],
            "error": f"sogou 搜索失败：{exc}",
        }
    if _sogou_blocked(html, final_url):
        _mark_sogou_blocked()
        return {
            "ok": False,
            "source": "sogou",
            "count": 0,
            "items": [],
            "error": "sogou 搜索失败：触发安全验证",
        }
    items = await _resolve_sogou_redirects(parse_search_results("sogou", html, queries))
    return {"ok": True, "source": "sogou", "count": len(items), "items": items, "live": True}


async def search_source(source: str, queries: list[str], fail: bool = False) -> dict[str, Any]:
    if source == "bilibili":
        if fail:
            return {"ok": False, "source": source, "count": 0, "items": [], "error": f"{source} 源暂时超时"}
        return await _search_bilibili(queries)
    if source == "zhihu":
        if fail:
            return {"ok": False, "source": source, "count": 0, "items": [], "error": f"{source} 源暂时超时"}
        return await _search_zhihu(queries)
    if source == "bing":
        if fail:
            return {"ok": False, "source": source, "count": 0, "items": [], "error": f"{source} 源暂时超时"}
        return await _search_bing(queries)
    if source == "sogou":
        if fail:
            return {"ok": False, "source": source, "count": 0, "items": [], "error": f"{source} 源暂时超时"}
        return await _search_sogou(queries)
    if source == "weibo":
        if fail:
            return {"ok": False, "source": source, "count": 0, "items": [], "error": f"{source} 源暂时超时"}
        return await _search_weibo(queries)
    if source == "hackernews":
        if fail:
            return {"ok": False, "source": source, "count": 0, "items": [], "error": f"{source} 源暂时超时"}
        return await _search_hackernews(queries)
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
        url = _canonical_content_url(str(item.get("url") or ""))
        if url:
            item["url"] = url
            item["canonical_url"] = url
        key = url or item.get("title") or ""
        if not key:
            continue
        item_ranks = {
            str(provider): int(rank)
            for provider, rank in (item.get("source_ranks") or {}).items()
            if (str(provider) in CRAWL_SOURCE_LABELS or str(provider) in SEARCH_PROVIDERS)
            and isinstance(rank, int)
            and not isinstance(rank, bool)
            and rank > 0
        } if isinstance(item.get("source_ranks"), dict) else {}
        provider = item.get("search_provider")
        source_rank = item.get("source_rank")
        if (
            (provider in SEARCH_PROVIDERS or provider in CRAWL_SOURCE_LABELS)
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
        if "comment_sample" in item:
            current["comment_sample"] = item["comment_sample"]
        providers = list(dict.fromkeys(current.get("discovered_by", []) + item.get("discovered_by", [])))
        ranks = current.setdefault("source_ranks", {})
        for source, rank in item_ranks.items():
            ranks[source] = min(ranks.get(source, rank), rank)
        if len(item.get("content") or "") > len(current.get("content") or ""):
            current.update(item)
        if not (current.get("published_at") or current.get("publishedAt")) and (item.get("published_at") or item.get("publishedAt")):
            current["publishedAt"] = item.get("published_at") or item.get("publishedAt")
            current["published_at"] = current["publishedAt"]
        for metric in ("view_count", "like_count", "favorite_count", "comment_count", "engagement_score"):
            current[metric] = max(int(current.get(metric) or 0), int(item.get(metric) or 0))
        current["discovered_by"] = providers
        current["source_ranks"] = ranks
        enrich_publisher_fields(current)
    return list(merged.values())


def analyze_hotspots(keyword: str, items: list[dict[str, Any]]) -> dict[str, Any]:
    analyzed = []
    for item in items:
        enrich_publisher_fields(item)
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
        engagement_score = int(item.get("engagement_score") or item.get("engagement") or 0)
        if engagement_score >= 3000:
            relevance += 8
        elif engagement_score >= 500:
            relevance += 4
        if item.get("live"):
            relevance += 5

        providers = item.get("discovered_by") or (
            [item.get("search_provider")] if item.get("search_provider") else []
        )
        if isinstance(providers, str):
            providers = providers.split(",")
        provider_count = len(
            {provider for provider in providers if provider in SEARCH_PROVIDERS or provider in CRAWL_SOURCE_LABELS}
        )
        corroboration_bonus = min(8, max(0, provider_count - 1) * 4)

        source_ranks = item.get("source_ranks")
        if not isinstance(source_ranks, dict):
            source_ranks = {}
        source_rank = item.get("source_rank")
        provider = item.get("search_provider")
        if (
            (provider in SEARCH_PROVIDERS or provider in CRAWL_SOURCE_LABELS)
            and isinstance(source_rank, int)
            and not isinstance(source_rank, bool)
            and source_rank > 0
        ):
            source_ranks = {**source_ranks, provider: source_rank}
        valid_ranks = [
            rank
            for source, rank in source_ranks.items()
            if (source in SEARCH_PROVIDERS or source in CRAWL_SOURCE_LABELS)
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
        elif relevance >= 70 and any(
            marker in title for marker in ("紧急", "重大事故", "数据泄露", "服务中断")
        ):
            importance = "urgent"
        elif relevance >= 85 or (engagement_score >= 3000 and relevance >= 78):
            importance = "high"
        elif relevance >= 68:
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
        f"- 抓取来源：{', '.join(CRAWL_SOURCE_LABELS.get(source, SEARCH_SOURCE_LABELS.get(source, source)) for source in sources) if sources else '无'}",
        f"- 有效热点：{len(items)} 条",
        f"- 是否触发补搜：{'是' if retried else '否'}",
        "",
    ]
    if failed_sources:
        lines.insert(
            4,
            f"- 暂不可用渠道：{', '.join(CRAWL_SOURCE_LABELS.get(source, SEARCH_SOURCE_LABELS.get(source, source)) for source in failed_sources)}",
        )
    labels = [("urgent", "紧急"), ("high", "重要"), ("medium", "一般"), ("low", "低优先级")]
    for key, label in labels:
        if not groups[key]:
            continue
        lines.append(f"## {label}")
        for item in groups[key]:
            lines.append(f"- {item['title']}")
            lines.append(f"  - 摘要：{item.get('summary', '')}")
            kind = SOURCE_KIND_LABELS.get(str(item.get("source_kind") or ""), "官网")
            publisher = item.get("publisher_label") or item.get("publisher") or "未知来源"
            engagement = ""
            if int(item.get("engagement_score") or 0) > 0:
                engagement = f" ｜ 热度 {item.get('engagement_score')}"
            lines.append(
                f"  - 来源：{kind} · {publisher} ｜ 相关性：{item.get('relevance')}{engagement} ｜ 链接：{item.get('url')}"
            )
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
    official_count = sum(1 for item in items if item.get("source_kind") != "platform")
    platform_count = sum(1 for item in items if item.get("source_kind") == "platform")
    top = items[0].get("title") or topic
    summary = (
        f"围绕「{topic}」，{scope}共整理 {len(items)} 条有效热点，"
        f"其中官网 {official_count} 条、平台 {platform_count} 条。"
        f"紧急 {len(urgent)} 条、重要 {len(high)} 条。"
        f"当前最值得先看的是「{top}」。"
    )
    if urgent:
        suggestion = f"建议优先核对紧急条目，并继续跟踪「{topic}」的后续进展。"
    elif high:
        suggestion = f"建议把「{topic}」留在监测主题中，重点看重要动态是否继续发酵。"
    else:
        suggestion = f"「{topic}」目前以一般动态为主，可维持现有抓取节奏。"
    return {"summary": summary, "suggestion": suggestion}
