import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowCounterClockwise,
  ChatCircle,
  Clock,
  Envelope,
  Funnel,
  GearSix,
  Lightning,
  ListChecks,
  Newspaper,
  PencilSimple,
  Plus,
  SignOut,
  TrendUp,
  Trash,
  User,
  Warning,
} from "@phosphor-icons/react";
import { BentoGrid } from "@/components/ui/bento-grid";
import { Card, CardDescription, CardTitle } from "@/components/ui/card-hover-effect";
import { Spotlight } from "@/components/ui/spotlight";
import { Avatar } from "@/components/Avatar";
import TrendMonitor from "@/components/TrendMonitor";
import { Field, PageHead, Shell, StatCard, buttonClass, ghostButtonClass, inputClass } from "@/components/Shell";
import { apiFetch, apiJson } from "@/lib/api";
import {
  IMPORTANCE_LABEL,
  ROLE_LABEL,
  SESSION_STATUS,
  STATUS_LABEL,
  cleanText,
  countBy,
  parseList,
} from "@/lib/format";
import {
  SOURCE_KIND_LABELS,
  formatEngagementLine,
  heatBadgeText,
  publisherBadgeText,
  sourceFilterKey,
  sourceKindOf,
} from "@/lib/publisher";

const DEFAULT_GREETING = "你好。我是热点检索助手。直接说出主题即可，例如“帮我看看最近 DeepSeek 有没有重要动态”。";
const PROMPTS = [
  ["打个招呼", "你好"],
  ["DeepSeek 热点", "帮我看看最近 DeepSeek 有没有重要动态"],
  ["追踪 Claude", "帮我持续关注 Claude 的最新进展"],
  ["宽泛发现", "最近 AI 有什么热点"],
];

function Bars({ counts, labels = {} }) {
  const entries = Object.entries(counts);
  const max = Math.max(1, ...entries.map(([, value]) => value));
  if (!entries.length) return <p className="text-sm text-slate-500">暂无数据</p>;
  return (
    <div className="flex flex-col gap-2">
      {entries.map(([key, value]) => (
        <div key={key} className="grid grid-cols-[72px_1fr_28px] items-center gap-2 text-sm">
          <span className="text-slate-600">{labels[key] || key}</span>
          <div className="h-2 rounded-full bg-blue-50">
            <div className="h-2 rounded-full bg-blue-600" style={{ width: `${Math.round((value / max) * 100)}%` }} />
          </div>
          <span className="font-mono text-xs text-slate-500">{value}</span>
        </div>
      ))}
    </div>
  );
}

const IMPORTANCE_RANK = { urgent: 4, high: 3, medium: 2, low: 1 };
const TRUSTED_PUBLISHER_DOMAINS = new Set([
  "openai.com", "anthropic.com", "deepseek.com", "google.com", "microsoft.com",
  "nvidia.com", "meta.com", "fb.com", "huggingface.co", "apple.com", "fly.io",
  "reuters.com", "apnews.com", "bbc.com", "bbc.co.uk", "theverge.com",
  "techcrunch.com", "wired.com", "arstechnica.com", "404media.co", "bloomberg.com",
  "cnbc.com", "nytimes.com", "ft.com", "theguardian.com", "semianalysis.com",
  "github.com", "arxiv.org",
  "ycombinator.com", "stackexchange.com", "x.com", "twitter.com", "bilibili.com",
  "b23.tv", "reddit.com", "youtube.com", "youtu.be", "zhihu.com", "weibo.com",
  "douyin.com",
]);
const CHANNEL_LABELS = {
  bing: "Bing",
  duckduckgo: "DuckDuckGo",
  baidu: "百度",
  sogou: "搜狗",
  media: "媒体监测抓取",
  x: "X / Twitter",
  bilibili: "哔哩哔哩",
  reddit: "Reddit",
  youtube: "YouTube",
  zhihu: "知乎",
  weibo: "微博",
  douyin: "抖音",
  github: "GitHub",
  hackernews: "Hacker News",
  custom_url: "指定网址",
};
const DIRECT_CHANNEL_DOMAINS = [
  ["x.com", "x"],
  ["twitter.com", "x"],
  ["bilibili.com", "bilibili"],
  ["b23.tv", "bilibili"],
  ["reddit.com", "reddit"],
  ["youtube.com", "youtube"],
  ["youtu.be", "youtube"],
  ["zhihu.com", "zhihu"],
  ["weibo.com", "weibo"],
  ["douyin.com", "douyin"],
  ["github.com", "github"],
  ["ycombinator.com", "hackernews"],
];
const SEARCH_CHANNEL_HOSTS = [
  ["bing.com", "bing"],
  ["duckduckgo.com", "duckduckgo"],
  ["baidu.com", "baidu"],
  ["sogou.com", "sogou"],
];

function todayKey() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function channelForHostname(hostname) {
  const normalizedHost = hostname.toLowerCase().replace(/^www\./, "");
  const directChannel = DIRECT_CHANNEL_DOMAINS.find(
    ([domain]) => normalizedHost === domain || normalizedHost.endsWith(`.${domain}`),
  )?.[1];
  if (directChannel) return directChannel;
  const searchChannel = SEARCH_CHANNEL_HOSTS.find(
    ([domain]) => normalizedHost === domain || normalizedHost.endsWith(`.${domain}`),
  )?.[1];
  if (searchChannel) return searchChannel;
  return [...TRUSTED_PUBLISHER_DOMAINS].some(
    (domain) => normalizedHost === domain || normalizedHost.endsWith(`.${domain}`),
  ) ? "media" : "";
}

function sourceChannels(item) {
  const destination = getSafeExternalUrl(item.url);
  if (item.url && (!destination || !isTrustedPublisherUrl(destination))) return [];

  let sourceCodes = String(item.discovered_by || "")
    .split(",")
    .map((code) => code.trim().toLowerCase())
    .filter((code) => Object.prototype.hasOwnProperty.call(CHANNEL_LABELS, code));
  if (!sourceCodes.length) {
    sourceCodes = String(item.source || "")
      .toLowerCase()
      .split(",")
      .filter((code) => Object.prototype.hasOwnProperty.call(CHANNEL_LABELS, code));
  }
  const hostname = destination ? new URL(destination).hostname.toLowerCase().replace(/^www\./, "") : "";
  const directChannel = hostname
    ? DIRECT_CHANNEL_DOMAINS.find(([domain]) => hostname === domain || hostname.endsWith(`.${domain}`))?.[1]
    : channelForHostname(String(item.source || ""));
  if (directChannel && !sourceCodes.includes(directChannel)) sourceCodes.push(directChannel);
  if (!sourceCodes.length && destination) sourceCodes.push(channelForHostname(hostname) || "media");
  return [...new Set(sourceCodes)];
}

const SEARCH_CHANNEL_CODES = new Set(["bing", "duckduckgo", "baidu", "sogou"]);

function discoveryChannels(item) {
  return sourceChannels(item).filter((code) => SEARCH_CHANNEL_CODES.has(code));
}

function channelOnlyText(value) {
  const tokens = /https?:\/\/[^\s，、；。）》]+|(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z]{2,}/gi;
  return String(value || "")
    .replace(tokens, (token) => {
      try {
        const url = new URL(token.includes("://") ? token : `https://${token}`);
        const code = channelForHostname(url.hostname.toLowerCase().replace(/^www\./, ""));
        return CHANNEL_LABELS[code] || "";
      } catch {
        return "";
      }
    })
    .replace(/(?:媒体监测抓取)(?:[、，]\s*媒体监测抓取)+/g, "媒体监测抓取")
    .replace(/(?:来源|平台)覆盖/g, "采集渠道覆盖")
    .replace(/([、，,])\s*(?=[、，,])/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function countByChannel(items) {
  return items.reduce((counts, item) => {
    for (const channel of sourceChannels(item)) counts[channel] = (counts[channel] || 0) + 1;
    return counts;
  }, {});
}

function getSafeExternalUrl(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) return "";
  try {
    const url = new URL(rawUrl);
    const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
    const reservedHosts = ["example.com", "example.org", "example.net"];
    if (!["http:", "https:"].includes(url.protocol) || !hostname || url.username || url.password) return "";
    if (hostname === "localhost" || hostname.endsWith(".localhost") || hostname.endsWith(".local")) return "";
    if (reservedHosts.some((host) => hostname === host || hostname.endsWith(`.${host}`))) return "";
    return url.href;
  } catch {
    return "";
  }
}

function isTrustedPublisherUrl(rawUrl) {
  const destination = getSafeExternalUrl(rawUrl);
  if (!destination) return false;
  const hostname = new URL(destination).hostname.toLowerCase().replace(/^www\./, "");
  return [...TRUSTED_PUBLISHER_DOMAINS].some(
    (domain) => hostname === domain || hostname.endsWith(`.${domain}`),
  );
}

function OriginalLink({ url, label = "查看原文", className = "" }) {
  const destination = getSafeExternalUrl(url);
  if (!destination) return null;
  return (
    <a className={className} href={destination} target="_blank" rel="noopener noreferrer">
      {label}
    </a>
  );
}

function DiscoveryHero({ latestHotspot, topics, canBrowseFeed, loading, onOpenTasks }) {
  const hasTopics = topics.length > 0;

  return (
    <div className="relative isolate mb-4 overflow-hidden rounded-[24px] border border-[#233f60] bg-[#102a43] p-5 text-white shadow-sm md:p-6">
      <Spotlight className="-left-24 -top-40 opacity-35 md:-left-36 md:-top-52" fill="#60a5fa" />
      <div className="relative z-10 grid gap-5 lg:grid-cols-[1.05fr_0.95fr] lg:items-center">
        <div>
          <p className="flex items-center gap-2 text-[11px] font-semibold tracking-[0.2em] text-[#bfdbfe]">
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#60a5fa]" />
            AI HOTSPOT RADAR · 最新动态
          </p>
          <h3 className="mt-3 text-2xl font-semibold leading-tight tracking-tight text-white md:text-3xl">
            新信号，先一步看见。
          </h3>
          <p className="mt-2 max-w-xl text-sm leading-6 text-[#c7d7e8]">
            聚合监测主题的最新热点，快速阅读摘要、判断重要程度并追溯原文。
          </p>
          {canBrowseFeed ? (
            <a
              className="mt-4 inline-flex min-h-11 items-center justify-center rounded-xl bg-[#93c5fd] px-4 text-sm font-semibold text-[#102a43] transition-colors hover:bg-[#bfdbfe] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              href="#hotspot-feed"
            >
              浏览热点流
            </a>
          ) : (
            <button
              className="mt-4 inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl bg-[#93c5fd] px-4 text-sm font-semibold text-[#102a43] transition-colors hover:bg-[#bfdbfe] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:cursor-not-allowed disabled:opacity-60"
              type="button"
              disabled={loading}
              onClick={onOpenTasks}
            >
              {loading ? "加载中…" : hasTopics ? "查看监测主题" : "添加监测主题"}
            </button>
          )}
        </div>
        <article className="rounded-2xl border border-white/15 bg-white/[0.06] p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium tracking-wide text-[#bfdbfe]">最新发现</span>
            {latestHotspot ? (
              <Badge tone={latestHotspot.importance || "medium"}>
                {IMPORTANCE_LABEL[latestHotspot.importance] || latestHotspot.importance || "热点"}
              </Badge>
            ) : (
              <span className="rounded-full border border-white/15 px-2.5 py-1 text-xs text-[#c7d7e8]">
                {loading ? "读取中" : hasTopics ? "等待更新" : "开始监测"}
              </span>
            )}
          </div>
          <h4 className="mt-3 text-base font-semibold leading-7 text-white">
            {latestHotspot
              ? cleanText(latestHotspot.title)
              : loading
                ? "正在加载热点动态"
              : hasTopics
                ? "已配置主题，等待热点更新"
                : "添加关注主题，开启热点追踪"}
          </h4>
          <p className="mt-2 text-sm leading-6 text-[#c7d7e8]">
            {latestHotspot
              ? `${latestHotspot.topic} · 抓取于 ${latestHotspot.created_at || "时间未知"}`
              : loading
                ? "正在读取监测主题与热点数据。"
              : hasTopics
                ? "抓取完成后，有价值的新信号会出现在这里。"
                : "保存主题后，系统会持续整理热点与来源。"}
          </p>
          {!latestHotspot && hasTopics && (
            <div className="mt-3 flex flex-wrap gap-2">
              {topics.slice(0, 3).map((topic) => (
                <span key={topic} className="rounded-full border border-white/15 bg-white/[0.04] px-2.5 py-1 text-xs text-[#e0ebf7]">{topic}</span>
              ))}
              {topics.length > 3 && <span className="px-1 py-1 text-xs text-[#c7d7e8]">+{topics.length - 3}</span>}
            </div>
          )}
          {latestHotspot?.url && (
            <OriginalLink
              className="mt-3 inline-flex min-h-9 items-center text-sm font-medium text-[#bfdbfe] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              url={latestHotspot.url}
              label="阅读原文"
            />
          )}
        </article>
      </div>
    </div>
  );
}

function useTrends() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const result = await apiJson("/api/trends", { signal: controller.signal });
        setData(result);
        setError(false);
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    }
    load();
    const timer = setInterval(load, 60000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [retry]);
  return { data, error, reload: () => setRetry(n => n + 1) };
}

function ReportsView({ briefings, topics, loading, onOpenTasks }) {
  const trends = useTrends();
  const [sortKey, setSortKey] = useState("time");
  const [topicFilter, setTopicFilter] = useState("");
  const [sourceKindFilter, setSourceKindFilter] = useState("");
  const [sourceFilter, setSourceFilter] = useState("");
  const [importanceFilter, setImportanceFilter] = useState("");
  const [timeFilter, setTimeFilter] = useState("");
  const [realFilter, setRealFilter] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(true);

  const currentBriefing = topicFilter ? briefings.find((item) => item.topic === topicFilter) : null;
  const allHotspots = useMemo(() => {
    const seen = new Set();
    return briefings.flatMap((briefing) => (briefing.hotspots || []).map((item) => ({ ...item, topic: briefing.topic }))).filter((item) => {
      if (!isTrustedPublisherUrl(item.url) || !sourceChannels(item).length) return false;
      const key = item.id || item.url || `${item.topic}-${item.title}-${item.created_at}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [briefings]);
  const latestHotspot = useMemo(
    () => [...allHotspots].sort((left, right) => String(right.created_at || "").localeCompare(String(left.created_at || "")))[0] || null,
    [allHotspots],
  );
  const today = todayKey();
  const todayCount = allHotspots.filter((item) => String(item.created_at || "").startsWith(today)).length;
  const urgentCount = allHotspots.filter((item) => item.importance === "urgent").length;
  const topicHotspots = useMemo(
    () => (topicFilter ? allHotspots.filter((item) => item.topic === topicFilter) : allHotspots),
    [allHotspots, topicFilter],
  );
  const sources = [...new Set(topicHotspots.map(sourceFilterKey).filter(Boolean))]
    .sort((left, right) => left.localeCompare(right, "zh-CN"));
  const activeFilterCount = [topicFilter, sourceKindFilter, sourceFilter, importanceFilter, timeFilter, realFilter].filter(
    Boolean,
  ).length;

  const visibleHotspots = useMemo(() => {
    let items = [...topicHotspots];
    if (sourceKindFilter) items = items.filter((item) => sourceKindOf(item) === sourceKindFilter);
    if (sourceFilter) items = items.filter((item) => sourceFilterKey(item) === sourceFilter);
    if (importanceFilter) items = items.filter((item) => item.importance === importanceFilter);
    if (timeFilter) {
      const hours = Number(timeFilter);
      const cutoff = Date.now() - hours * 60 * 60 * 1000;
      items = items.filter((item) => {
        const timestamp = Date.parse(String(item.created_at || "").replace(" ", "T"));
        return Number.isFinite(timestamp) && timestamp >= cutoff;
      });
    }
    if (realFilter !== "") items = items.filter((item) => String(Number(item.is_real)) === realFilter);
    items.sort((left, right) => {
      if (sortKey === "heat") {
        return (
          (Number(right.engagement_score) || 0) - (Number(left.engagement_score) || 0)
          || (right.relevance || 0) - (left.relevance || 0)
          || String(right.created_at || "").localeCompare(String(left.created_at || ""))
        );
      }
      if (sortKey === "importance") {
        return (IMPORTANCE_RANK[right.importance] || 0) - (IMPORTANCE_RANK[left.importance] || 0) || (right.relevance || 0) - (left.relevance || 0);
      }
      if (sortKey === "relevance") return (right.relevance || 0) - (left.relevance || 0);
      return String(right.created_at || "").localeCompare(String(left.created_at || ""));
    });
    return items;
  }, [topicHotspots, sourceKindFilter, sourceFilter, importanceFilter, timeFilter, realFilter, sortKey]);

  function resetFilters() {
    setTopicFilter("");
    setSourceKindFilter("");
    setSourceFilter("");
    setImportanceFilter("");
    setTimeFilter("");
    setRealFilter("");
    setSortKey("time");
  }

  function selectTopic(topic) {
    setTopicFilter(topic);
    setSourceFilter("");
  }

  const discovery = (
    <>
      <PageHead title="热点发现" description="关注正在升温的讨论，按关键词、平台、重要程度和发现时间筛选近 7 天热点。" />
      <DiscoveryHero latestHotspot={latestHotspot} topics={topics} canBrowseFeed={briefings.length > 0} loading={loading} onOpenTasks={onOpenTasks} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: "近7天热点", value: allHotspots.length, icon: <Lightning size={18} />, tone: "text-blue-700" },
          { label: "今日新增", value: todayCount, icon: <Clock size={18} />, tone: "text-sky-600" },
          { label: "紧急热点", value: urgentCount, icon: <Warning size={18} />, tone: "text-red-600" },
          { label: "升温预警", value: trends.data?.items.length ?? "—", icon: <TrendUp size={18} />, tone: "text-orange-700" },
        ].map((item) => (
          <div key={item.label} className="rounded-2xl border border-blue-100 bg-white p-4 shadow-sm">
            <div className={`mb-3 flex items-center gap-2 text-sm ${item.tone}`}>
              {item.icon}
              <span>{item.label}</span>
            </div>
            <p className="font-mono text-3xl font-semibold text-slate-900">{item.value}</p>
          </div>
        ))}
      </div>

      <TrendMonitor trends={trends} />
    </>
  );

  if (!briefings.length) return <section>{discovery}</section>;

  return (
    <section>
      {discovery}
      {currentBriefing && (
        <article className="mb-4 rounded-2xl border border-blue-100 bg-white p-5">
          <p className="text-xs tracking-wide text-blue-700">主题热点简报</p>
          <div className="mt-1 flex flex-col gap-1 md:flex-row md:items-end md:justify-between">
            <h3 className="text-xl font-semibold text-slate-900">{currentBriefing.topic} 近 {currentBriefing.days || 7} 天</h3>
            <p className="text-sm text-slate-500">{currentBriefing.updated_at || "尚未更新"} · {(currentBriefing.hotspots || []).length} 条热点</p>
          </div>
          <section className="mt-4 rounded-xl bg-slate-50 p-4">
            <h4 className="font-medium">Agent 总述</h4>
            <p className="mt-2 text-sm leading-6 text-slate-700">{channelOnlyText(currentBriefing.summary || "暂无总述。")}</p>
          </section>
        </article>
      )}

      <div id="hotspot-feed" className="mb-3 flex flex-col gap-3 rounded-2xl border border-blue-100 bg-white p-4">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="min-w-0">
            <h3 className="font-medium text-slate-900">主题热点流</h3>
            <p className="text-sm text-slate-500">当前显示 {visibleHotspots.length} 条近 7 天热点，支持按官网/平台筛选，平台内容可按热度排序。</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {[
              ["time", "最新发现"],
              ["importance", "重要程度"],
              ["relevance", "相关性"],
              ["heat", "平台热度"],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`h-9 cursor-pointer rounded-full px-3 text-sm ${sortKey === key ? "bg-blue-700 text-white" : "border border-blue-100 bg-white text-blue-800 hover:bg-blue-50"}`}
                onClick={() => setSortKey(key)}
              >
                {label}
              </button>
            ))}
            <button type="button" className={`${ghostButtonClass} h-9 gap-1 px-3`} onClick={() => setFiltersOpen((open) => !open)}>
              <Funnel size={16} /> 筛选{activeFilterCount ? ` ${activeFilterCount}` : ""}
            </button>
            <button type="button" className={`${ghostButtonClass} h-9 gap-1 px-3`} onClick={resetFilters}>
              <ArrowCounterClockwise size={16} /> 重置
            </button>
          </div>
        </div>
        {filtersOpen && (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-6">
            <Field label="关键词">
              <select className={inputClass} value={topicFilter} onChange={(event) => selectTopic(event.target.value)}>
                <option value="">全部关键词</option>
                {briefings.map((item) => <option key={item.topic} value={item.topic}>{item.topic}（{(item.hotspots || []).length}）</option>)}
              </select>
            </Field>
            <Field label="来源类型">
              <select className={inputClass} value={sourceKindFilter} onChange={(event) => setSourceKindFilter(event.target.value)}>
                <option value="">全部类型</option>
                {Object.entries(SOURCE_KIND_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </Field>
            <Field label="来源">
              <select className={inputClass} value={sourceFilter} onChange={(event) => setSourceFilter(event.target.value)}>
                <option value="">全部来源</option>
                {sources.map((source) => <option key={source} value={source}>{source}</option>)}
              </select>
            </Field>
            <Field label="重要程度">
              <select className={inputClass} value={importanceFilter} onChange={(event) => setImportanceFilter(event.target.value)}>
                <option value="">全部程度</option>
                {Object.entries(IMPORTANCE_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </Field>
            <Field label="时间范围">
              <select className={inputClass} value={timeFilter} onChange={(event) => setTimeFilter(event.target.value)}>
                <option value="">全部（近 7 天）</option>
                <option value="1">最近 1 小时</option>
                <option value="6">最近 6 小时</option>
                <option value="24">最近 24 小时</option>
              </select>
            </Field>
            <Field label="真实性">
              <select className={inputClass} value={realFilter} onChange={(event) => setRealFilter(event.target.value)}>
                <option value="">全部</option>
                <option value="1">可信</option>
                <option value="0">待核实</option>
              </select>
            </Field>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-3">
        {visibleHotspots.map((item) => {
          const summary = channelOnlyText(cleanText(item.summary || ""));
          return (
            <article key={item.id || `${item.title}-${item.created_at}`} className="rounded-2xl border border-blue-100 bg-white p-4 shadow-sm">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <Badge tone={item.importance || "medium"}>{IMPORTANCE_LABEL[item.importance] || item.importance}</Badge>
                <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-xs text-indigo-700">{publisherBadgeText(item)}</span>
                <span className="rounded-full bg-orange-50 px-2 py-0.5 text-xs text-orange-700">{heatBadgeText(item)}</span>
                <span className="rounded-full bg-blue-50 px-2 py-0.5 text-xs text-blue-800">{item.topic}</span>
                <span className={`rounded-full px-2 py-0.5 text-xs ${Number(item.is_real) ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>
                  {Number(item.is_real) ? "可信" : "待核实"}
                </span>
                <span className="rounded-full bg-slate-50 px-2 py-0.5 text-xs text-slate-600">相关 {item.relevance ?? "-"}</span>
              </div>
              <h4 className="text-base font-semibold leading-7 text-slate-900">{channelOnlyText(cleanText(item.title))}</h4>
              {summary && (
                <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-slate-600">
                  <span className="mr-2 text-xs font-medium text-blue-700">AI 摘要</span>
                  {summary}
                </p>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                <span>{item.published_at ? `发布于 ${item.published_at}` : "发布时间未知"}</span>
                <span>{item.created_at ? `收录于 ${item.created_at}` : "收录时间未知"}</span>
                {formatEngagementLine(item) && <span>{formatEngagementLine(item)}</span>}
                <OriginalLink className="text-blue-700" url={item.url} />
              </div>
            </article>
          );
        })}
        {!visibleHotspots.length && <p className="rounded-2xl border border-blue-100 bg-white px-4 py-6 text-sm text-slate-500">当前筛选下没有热点。可以重置筛选，或等待下一次抓取。</p>}
      </div>

      {currentBriefing && (
        <section className="mt-4 rounded-2xl border border-amber-100 bg-amber-50 p-5">
          <h4 className="font-medium">建议</h4>
          <p className="mt-2 text-sm leading-6 text-slate-700">{currentBriefing.suggestion || "可维持现有监测节奏。"}</p>
        </section>
      )}
    </section>
  );
}

function deliveryKey(item) {
  return String(item.session_id ?? item.email_id ?? item.created_at);
}

function validEmail(value) {
  const email = value.trim();
  return email.includes("@") && email.split("@")[1]?.includes(".");
}

const EMPTY_MAIL_FORM = {
  email: "",
  remark: "",
  smtp_host: "",
  smtp_port: 465,
  smtp_user: "",
  smtp_password: "",
  smtp_from: "",
  smtp_ssl: true,
};

function mailboxDefaults(email) {
  const domain = email.split("@")[1]?.toLowerCase() || "";
  if (domain === "qq.com" || domain === "foxmail.com") {
    return { smtp_host: "smtp.qq.com", smtp_port: 465, smtp_ssl: true, smtp_user: email, smtp_from: email };
  }
  if (domain === "163.com") {
    return { smtp_host: "smtp.163.com", smtp_port: 465, smtp_ssl: true, smtp_user: email, smtp_from: email };
  }
  if (domain === "gmail.com") {
    return { smtp_host: "smtp.gmail.com", smtp_port: 465, smtp_ssl: true, smtp_user: email, smtp_from: email };
  }
  return { smtp_user: email, smtp_from: email };
}

function MailSendView({
  deliveries,
  mailEmails,
  panel,
  emailNotificationsEnabled,
  emailHint,
  saving,
  onSaveEmail,
  onDeleteEmails,
  onTestEmail,
  onDeleteDeliveries,
}) {
  const [selectedEmailIds, setSelectedEmailIds] = useState([]);
  const [selectedDeliveryKeys, setSelectedDeliveryKeys] = useState([]);
  const [dialog, setDialog] = useState(null);
  const [form, setForm] = useState(EMPTY_MAIL_FORM);
  const [dialogHint, setDialogHint] = useState("");
  const showingConfig = panel === "config";
  const allEmailsSelected = mailEmails.length > 0 && mailEmails.every((item) => selectedEmailIds.includes(item.id));
  const allDeliveriesSelected = deliveries.length > 0 && deliveries.every((item) => selectedDeliveryKeys.includes(deliveryKey(item)));

  function openCreateDialog() {
    setForm(EMPTY_MAIL_FORM);
    setDialogHint("");
    setDialog({ mode: "create" });
  }

  function openEditDialog(item) {
    setForm({
      email: item.email || "",
      remark: item.remark || "",
      smtp_host: item.smtp_host || "",
      smtp_port: item.smtp_port || 465,
      smtp_user: item.smtp_user || item.email || "",
      smtp_password: "",
      smtp_from: item.smtp_from || item.email || "",
      smtp_ssl: item.smtp_ssl !== false,
    });
    setDialogHint(item.smtp_password_set ? "授权码已保存，留空则不修改。" : "");
    setDialog({ mode: "edit", id: item.id, passwordSet: Boolean(item.smtp_password_set) });
  }

  function updateForm(patch) {
    setForm((current) => ({ ...current, ...patch }));
  }

  function applyEmailDefaults(email) {
    const defaults = mailboxDefaults(email.trim());
    setForm((current) => ({
      ...current,
      email,
      smtp_host: current.smtp_host || defaults.smtp_host || "",
      smtp_port: current.smtp_host ? current.smtp_port : (defaults.smtp_port || current.smtp_port),
      smtp_ssl: current.smtp_host ? current.smtp_ssl : (defaults.smtp_ssl ?? current.smtp_ssl),
      smtp_user: current.smtp_user || defaults.smtp_user || "",
      smtp_from: current.smtp_from || defaults.smtp_from || "",
    }));
  }

  async function submitMailForm(event) {
    event.preventDefault();
    const email = form.email.trim();
    if (!validEmail(email)) {
      setDialogHint("请输入有效邮箱。");
      return;
    }
    if (!form.smtp_host.trim() || !form.smtp_user.trim()) {
      setDialogHint("请填写 SMTP 服务器和账号。");
      return;
    }
    if (dialog?.mode === "create" && !form.smtp_password.trim()) {
      setDialogHint("请填写邮箱授权码。");
      return;
    }
    try {
      await onSaveEmail(dialog?.mode === "edit" ? dialog.id : null, {
        ...form,
        email,
        smtp_port: Number(form.smtp_port || 465),
      });
      setDialog(null);
    } catch (error) {
      setDialogHint(error.message);
    }
  }

  async function deleteEmails(ids) {
    if (!ids.length) return;
    await onDeleteEmails(ids);
    setSelectedEmailIds((current) => current.filter((id) => !ids.includes(id)));
  }

  async function deleteSelectedDeliveries() {
    const selected = deliveries.filter((item) => selectedDeliveryKeys.includes(deliveryKey(item)));
    const recordIds = selected.flatMap((item) => item.record_ids || []);
    if (!recordIds.length) return;
    await onDeleteDeliveries(recordIds);
    setSelectedDeliveryKeys([]);
  }

  return (
    <section>
      <PageHead title="邮件发送" description="查看每次定时监测推送了多少热点、发给了谁，并维护用于链接发信的邮箱配置。" />
      {!emailNotificationsEnabled && (
        <p className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800" role="status">
          管理员已暂停自动邮件通知；站内通知仍正常。你仍可手动测试邮箱配置。
        </p>
      )}
      <div className="mb-4 flex justify-end">
        <div className="flex flex-wrap gap-2">
          {showingConfig && (
            <button type="button" className={buttonClass} onClick={openCreateDialog}>添加邮箱配置</button>
          )}
        </div>
        <button
          type="button"
          className={`${ghostButtonClass} gap-1 text-red-700 hover:bg-red-50`}
          disabled={saving || (showingConfig ? !selectedEmailIds.length : !selectedDeliveryKeys.length)}
          onClick={() => (showingConfig ? deleteEmails(selectedEmailIds) : deleteSelectedDeliveries())}
        >
          <Trash size={16} /> 删除所选
        </button>
      </div>

      {showingConfig ? (
        <div className="overflow-hidden rounded-2xl border border-blue-100 bg-white">
          <div className="overflow-x-auto">
            <table className="min-w-full whitespace-nowrap text-left text-sm">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="w-10 px-3 py-3 font-medium">
                    <input
                      type="checkbox"
                      className="h-4 w-4 cursor-pointer accent-blue-700"
                      aria-label="全选邮箱配置"
                      checked={allEmailsSelected}
                      ref={(element) => {
                        if (element) element.indeterminate = selectedEmailIds.length > 0 && !allEmailsSelected;
                      }}
                      onChange={() => setSelectedEmailIds(allEmailsSelected ? [] : mailEmails.map((item) => item.id))}
                    />
                  </th>
                  <th className="px-3 py-3 font-medium">邮箱</th>
                  <th className="px-3 py-3 font-medium">备注</th>
                  <th className="px-3 py-3 font-medium">SMTP 服务器</th>
                  <th className="px-3 py-3 font-medium">添加时间</th>
                  <th className="px-3 py-3 font-medium">操作</th>
                </tr>
              </thead>
              <tbody>
                {mailEmails.map((item) => (
                  <tr key={item.id} className="border-t border-blue-50">
                    <td className="px-3 py-3">
                      <input
                        type="checkbox"
                        className="h-4 w-4 cursor-pointer accent-blue-700"
                        aria-label={`选择邮箱 ${item.email}`}
                        checked={selectedEmailIds.includes(item.id)}
                        onChange={() => setSelectedEmailIds((current) => current.includes(item.id) ? current.filter((id) => id !== item.id) : [...current, item.id])}
                      />
                    </td>
                    <td className="px-3 py-3 text-slate-900">{item.email}</td>
                    <td className="px-3 py-3 text-slate-600">{item.remark || "-"}</td>
                    <td className="px-3 py-3 text-slate-600">{item.smtp_host || "未配置"}</td>
                    <td className="px-3 py-3 text-slate-600">{item.created_at || "-"}</td>
                    <td className="px-3 py-3">
                      <div className="flex gap-2">
                        <button type="button" className={`${ghostButtonClass} gap-1 px-3`} onClick={() => openEditDialog(item)}>
                          <PencilSimple size={16} /> 修改
                        </button>
                        <button
                          type="button"
                          className={`${ghostButtonClass} px-3`}
                          disabled={saving || !item.smtp_password_set}
                          onClick={() => onTestEmail(item.id)}
                        >
                          测试
                        </button>
                        <button
                          type="button"
                          className={`${ghostButtonClass} gap-1 px-3 text-red-700 hover:bg-red-50`}
                          disabled={saving}
                          onClick={() => deleteEmails([item.id])}
                        >
                          <Trash size={16} /> 删除
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!mailEmails.length && <p className="px-4 py-6 text-sm text-slate-500">还没有邮箱配置。请点击添加邮箱配置，填写用于链接邮箱的详细信息。</p>}
          </div>
          {emailHint && <p className="border-t border-blue-50 px-4 py-3 text-sm text-slate-500">{emailHint}</p>}
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-blue-100 bg-white">
          <div className="overflow-x-auto">
            <table className="min-w-full whitespace-nowrap text-left text-sm">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="w-10 px-3 py-3 font-medium">
                    <input
                      type="checkbox"
                      className="h-4 w-4 cursor-pointer accent-blue-700"
                      aria-label="全选邮件发送记录"
                      checked={allDeliveriesSelected}
                      ref={(element) => {
                        if (element) element.indeterminate = selectedDeliveryKeys.length > 0 && !allDeliveriesSelected;
                      }}
                      onChange={() => setSelectedDeliveryKeys(allDeliveriesSelected ? [] : deliveries.map(deliveryKey))}
                    />
                  </th>
                  <th className="px-3 py-3 font-medium">发送时间</th>
                  <th className="px-3 py-3 font-medium">监测主题</th>
                  <th className="px-3 py-3 font-medium">推送热点</th>
                  <th className="px-3 py-3 font-medium">收件人</th>
                  <th className="px-3 py-3 font-medium">状态</th>
                  <th className="px-3 py-3 font-medium">说明</th>
                </tr>
              </thead>
              <tbody>
                {deliveries.map((item) => {
                  const key = deliveryKey(item);
                  return (
                    <tr key={key} className="border-t border-blue-50">
                      <td className="px-3 py-3">
                        <input
                          type="checkbox"
                          className="h-4 w-4 cursor-pointer accent-blue-700"
                          aria-label={`选择发送记录 ${item.topic || item.created_at}`}
                          checked={selectedDeliveryKeys.includes(key)}
                          onChange={() => setSelectedDeliveryKeys((current) => current.includes(key) ? current.filter((value) => value !== key) : [...current, key])}
                        />
                      </td>
                      <td className="px-3 py-3 text-slate-600">{item.created_at || "-"}</td>
                      <td className="px-3 py-3 text-slate-900">{item.topic || "-"}</td>
                      <td className="px-3 py-3 font-mono text-slate-900">{item.hotspot_count ?? 0} 条</td>
                      <td className="px-3 py-3 text-slate-700">{(item.recipients || []).length ? item.recipients.join("、") : "未发送"}</td>
                      <td className="px-3 py-3">
                        <Badge tone={item.status === "sent" ? "ok" : item.status === "failed" ? "fail" : "warn"}>
                          {STATUS_LABEL[item.status] || item.status || "未发送"}
                        </Badge>
                      </td>
                      <td className="max-w-[280px] truncate px-3 py-3 text-slate-500" title={item.message || ""}>{item.message || "-"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!deliveries.length && <p className="px-4 py-6 text-sm text-slate-500">还没有定时监测的邮件发送记录。</p>}
          </div>
        </div>
      )}

      {dialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onClick={() => setDialog(null)}>
          <form
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-blue-100 bg-white p-5 shadow-xl"
            onClick={(event) => event.stopPropagation()}
            onSubmit={submitMailForm}
          >
            <h3 className="text-lg font-semibold text-slate-900">{dialog.mode === "create" ? "添加邮箱配置" : "编辑邮箱配置"}</h3>
            <p className="mt-1 text-sm text-slate-500">填写邮箱和 SMTP 信息以链接该邮箱。QQ 邮箱请使用授权码，不是 QQ 密码。</p>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <Field label="邮箱">
                <input className={inputClass} type="email" value={form.email} onChange={(event) => applyEmailDefaults(event.target.value)} />
              </Field>
              <Field label="备注">
                <input className={inputClass} maxLength={80} value={form.remark} placeholder="例如 工作邮箱" onChange={(event) => updateForm({ remark: event.target.value })} />
              </Field>
              <Field label="SMTP 服务器">
                <input className={inputClass} value={form.smtp_host} placeholder="smtp.qq.com" onChange={(event) => updateForm({ smtp_host: event.target.value })} />
              </Field>
              <Field label="SMTP 端口">
                <input className={inputClass} type="number" value={form.smtp_port} onChange={(event) => updateForm({ smtp_port: event.target.value })} />
              </Field>
              <Field label="SMTP 账号">
                <input className={inputClass} value={form.smtp_user} onChange={(event) => updateForm({ smtp_user: event.target.value })} />
              </Field>
              <Field label="授权码">
                <input
                  className={inputClass}
                  type="password"
                  value={form.smtp_password}
                  placeholder={dialog.passwordSet ? "已保存，留空则不修改" : "QQ 邮箱授权码"}
                  onChange={(event) => updateForm({ smtp_password: event.target.value })}
                />
              </Field>
              <Field label="发件人">
                <input className={inputClass} value={form.smtp_from} onChange={(event) => updateForm({ smtp_from: event.target.value })} />
              </Field>
              <label className="flex items-center gap-2 self-end pb-2 text-sm text-slate-700">
                <input type="checkbox" checked={Boolean(form.smtp_ssl)} onChange={(event) => updateForm({ smtp_ssl: event.target.checked })} />
                使用 SSL
              </label>
            </div>
            {dialogHint && <p className="mt-3 text-sm text-slate-500">{dialogHint}</p>}
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" className={ghostButtonClass} onClick={() => setDialog(null)}>取消</button>
              <button className={buttonClass} type="submit" disabled={saving}>{dialog.mode === "create" ? "保存" : "保存修改"}</button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}

function Badge({ children, tone = "slate" }) {
  const tones = {
    slate: "bg-slate-100 text-slate-700",
    urgent: "bg-red-50 text-red-700",
    high: "bg-amber-50 text-amber-700",
    medium: "bg-blue-50 text-blue-700",
    low: "bg-slate-100 text-slate-600",
    ok: "bg-emerald-50 text-emerald-700",
    fail: "bg-red-50 text-red-700",
    warn: "bg-amber-50 text-amber-700",
  };
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-xs ${tones[tone] || tones.slate}`}>{children}</span>;
}

export default function WorkbenchApp() {
  const [view, setView] = useState("reports");
  const [emailPanel, setEmailPanel] = useState("send");
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [overview, setOverview] = useState({ sessions: [], tasks: [], briefings: [], notifications: [], mail_deliveries: [], mail_emails: [], settings: {} });
  const [menuOpen, setMenuOpen] = useState(false);
  const [messages, setMessages] = useState([{ role: "agent", content: DEFAULT_GREETING }]);
  const [input, setInput] = useState("");
  const [running, setRunning] = useState(false);
  const [sessionId, setSessionId] = useState(null);
  const [keyword, setKeyword] = useState("");
  const [hotspots, setHotspots] = useState([]);
  const [showSaveTask, setShowSaveTask] = useState(false);
  const [profileDirty, setProfileDirty] = useState(false);
  const [profileName, setProfileName] = useState("");
  const [topics, setTopics] = useState([]);
  const [topicHint, setTopicHint] = useState("");
  const [editingTopic, setEditingTopic] = useState("");
  const [editingValue, setEditingValue] = useState("");
  const [topicSaving, setTopicSaving] = useState(false);
  const [selectedTopics, setSelectedTopics] = useState([]);
  const [topicInput, setTopicInput] = useState("");
  const [scheduleEnabled, setScheduleEnabled] = useState(true);
  const [scheduleMode, setScheduleMode] = useState("interval");
  const [scheduleHours, setScheduleHours] = useState(0);
  const [scheduleMinutes, setScheduleMinutes] = useState(30);
  const [scheduleDailyTime, setScheduleDailyTime] = useState("09:00");
  const [scheduleDirty, setScheduleDirty] = useState(false);
  const [scheduleSaving, setScheduleSaving] = useState(false);
  const [scheduleHint, setScheduleHint] = useState("");
  const [emailHint, setEmailHint] = useState("");
  const [emailSaving, setEmailSaving] = useState(false);
  const [notifyEnabled, setNotifyEnabled] = useState(false);
  const [notifyMin, setNotifyMin] = useState("high");
  const [profileHint, setProfileHint] = useState("");
  const chatRef = useRef(null);

  const briefings = overview.briefings || [];

  async function refreshOverview() {
    const data = await apiJson("/api/overview");
    setOverview(data);
    if (data.user) {
      setUser(data.user);
      if (!profileDirty) setProfileName(data.user.display_name || data.user.username);
    }
    if (data.settings) {
      if (!editingTopic) setTopics(parseList(data.settings.schedule_keywords));
      if (!scheduleDirty) {
        setScheduleEnabled(Boolean(data.settings.schedule_enabled));
        setScheduleMode(data.settings.schedule_mode || "interval");
        const interval = Number(data.settings.schedule_interval_minutes || 30);
        setScheduleHours(Math.floor(interval / 60));
        setScheduleMinutes(interval % 60);
        setScheduleDailyTime(data.settings.schedule_daily_time || "09:00");
      }
      if (!profileDirty) {
        setNotifyEnabled(Boolean(data.settings.notify_enabled));
        setNotifyMin(data.settings.notify_min_importance || "high");
      }
    }
    setReady(true);
  }

  useEffect(() => {
    refreshOverview().catch(() => setReady(true));
  }, []);

  useEffect(() => {
    if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight;
  }, [messages]);

  function normalizeTopic(value) {
    return value.trim().replaceAll(",", "").replaceAll("，", "");
  }

  async function persistTopics(nextTopics, successHint) {
    if (!nextTopics.length) {
      setTopicHint("请至少保留一个监测主题。");
      return false;
    }
    setTopicSaving(true);
    try {
      const saved = await apiJson("/api/me/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ schedule_keywords: nextTopics.join(",") }),
      });
      const savedTopics = parseList(saved.schedule_keywords);
      setTopics(savedTopics);
      setSelectedTopics((current) => current.filter((item) => savedTopics.includes(item)));
      setTopicHint(successHint);
      await refreshOverview();
      return true;
    } catch (error) {
      setTopicHint(error.message);
      return false;
    } finally {
      setTopicSaving(false);
    }
  }

  async function persistSchedule(event) {
    event.preventDefault();
    const intervalHoursValid = Number.isInteger(Number(scheduleHours))
      && Number(scheduleHours) >= 0
      && Number(scheduleHours) <= 168;
    const intervalMinutesValid = Number.isInteger(Number(scheduleMinutes))
      && Number(scheduleMinutes) >= 0
      && Number(scheduleMinutes) <= 59;
    const interval = Number(scheduleHours) * 60 + Number(scheduleMinutes);
    const minInterval = Number(overview.settings?.schedule_min_interval_minutes || 5);
    const maxInterval = Number(overview.settings?.schedule_max_interval_minutes || 10080);
    if (scheduleMode === "interval"
      && (!intervalHoursValid || !intervalMinutesValid || interval < minInterval || interval > maxInterval)) {
      setScheduleHint(`固定间隔需在 ${minInterval} 分钟到 ${maxInterval} 分钟之间。`);
      return;
    }

    setScheduleSaving(true);
    setScheduleHint("正在保存抓取频率…");
    try {
      const saved = await apiJson("/api/me/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          schedule_enabled: scheduleEnabled,
          schedule_mode: scheduleMode,
          schedule_interval_minutes: interval,
          schedule_daily_time: scheduleDailyTime,
        }),
      });
      setScheduleEnabled(Boolean(saved.schedule_enabled));
      setScheduleMode(saved.schedule_mode || "interval");
      setScheduleHours(Math.floor(Number(saved.schedule_interval_minutes || 30) / 60));
      setScheduleMinutes(Number(saved.schedule_interval_minutes || 30) % 60);
      setScheduleDailyTime(saved.schedule_daily_time || "09:00");
      setScheduleDirty(false);
      setScheduleHint("抓取频率已保存。");
      await refreshOverview();
    } catch (error) {
      setScheduleHint(error.message || "保存抓取频率失败。");
    } finally {
      setScheduleSaving(false);
    }
  }

  async function addTopic() {
    const topic = normalizeTopic(topicInput);
    if (!topic) {
      setTopicHint("请输入监测主题。");
      return;
    }
    if (topics.includes(topic)) {
      setTopicHint("该监测主题已存在。");
      return;
    }
    const saved = await persistTopics([...topics, topic], "监测主题已添加。");
    if (saved) setTopicInput("");
  }

  function startEditTopic(topic) {
    setEditingTopic(topic);
    setEditingValue(topic);
    setTopicHint("");
  }

  async function saveEditedTopic() {
    const nextTopic = normalizeTopic(editingValue);
    if (!nextTopic) {
      setTopicHint("监测主题不能为空。");
      return;
    }
    if (nextTopic !== editingTopic && topics.includes(nextTopic)) {
      setTopicHint("该监测主题已存在。");
      return;
    }
    const saved = await persistTopics(
      topics.map((item) => (item === editingTopic ? nextTopic : item)),
      "监测主题已修改。",
    );
    if (saved) {
      setEditingTopic("");
      setEditingValue("");
    }
  }

  async function deleteSelectedTopics() {
    const selected = topics.filter((item) => selectedTopics.includes(item));
    if (!selected.length) return;
    if (selected.length >= topics.length) {
      setTopicHint("至少保留一个监测主题。");
      return;
    }
    if (!window.confirm(`确定删除选中的 ${selected.length} 个监测主题吗？`)) return;
    const saved = await persistTopics(topics.filter((item) => !selectedTopics.includes(item)), `已删除 ${selected.length} 个监测主题。`);
    if (saved) setSelectedTopics([]);
  }

  async function deleteTopic(topic) {
    if (topics.length === 1) {
      setTopicHint("至少保留一个监测主题。");
      return;
    }
    if (!window.confirm(`确定删除监测主题「${topic}」吗？`)) return;
    const saved = await persistTopics(topics.filter((item) => item !== topic), "监测主题已删除。");
    if (saved && editingTopic === topic) {
      setEditingTopic("");
      setEditingValue("");
    }
  }

  function resetChat() {
    setSessionId(null);
    setKeyword("");
    setHotspots([]);
    setShowSaveTask(false);
    setMessages([{ role: "agent", content: DEFAULT_GREETING }]);
  }

  async function createSession() {
    const data = await apiJson("/api/sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ user_goal: "新会话" }),
    });
    const id = data.session?.session?.id;
    resetChat();
    if (id) setSessionId(id);
    await refreshOverview();
  }

  async function deleteSession(id) {
    if (!window.confirm("确定删除这条会话吗？")) return;
    await apiJson(`/api/sessions/${id}`, { method: "DELETE" });
    if (Number(sessionId) === Number(id)) resetChat();
    await refreshOverview();
  }

  async function openSession(id) {
    const data = await apiJson(`/api/sessions/${id}`);
    setView("workbench");
    setSessionId(id);
    setKeyword(data.session.keyword || "");
    const nextMessages = data.messages?.length
      ? data.messages.map((item) => ({ role: item.role === "user" ? "user" : "agent", content: item.content || "" }))
      : [{ role: "agent", content: DEFAULT_GREETING }, ...(data.session.user_goal ? [{ role: "user", content: data.session.user_goal }] : [])];
    setMessages(nextMessages);
    setHotspots(data.hotspots || []);
    setShowSaveTask(false);
  }

  async function runChat(message) {
    if (running) return;
    setRunning(true);
    setMessages((prev) => [...prev.filter((item) => item.content !== DEFAULT_GREETING || prev.length > 1), { role: "user", content: message }, { role: "agent", content: "", streaming: true }]);
    const response = await apiFetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, session_id: sessionId }),
    });
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let finalEvent = null;
    let answerStarted = false;
    let currentSession = sessionId;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const chunks = buffer.split("\n\n");
      buffer = chunks.pop();
      for (const chunk of chunks) {
        const line = chunk.split("\n").find((item) => item.startsWith("data: "));
        if (!line) continue;
        const event = JSON.parse(line.slice(6));
        if (event.type === "session") {
          currentSession = event.session_id;
          setSessionId(event.session_id);
        }
        if (event.type === "status" && !answerStarted) {
          setMessages((prev) => prev.map((item, index) => (index === prev.length - 1 ? { ...item, content: event.text || "" } : item)));
        }
        if (event.type === "delta") {
          const firstDelta = !answerStarted;
          answerStarted = true;
          setMessages((prev) =>
            prev.map((item, index) =>
              index === prev.length - 1
                ? { ...item, content: `${firstDelta ? "" : item.content}${event.text || ""}`, streaming: true }
                : item,
            ),
          );
        }
        if (event.type === "done") finalEvent = event;
        if (event.type === "error") {
          setMessages((prev) => prev.map((item, index) => (index === prev.length - 1 ? { ...item, content: `执行失败：${event.message}` } : item)));
        }
      }
    }

    setMessages((prev) =>
      prev.map((item, index) =>
        index === prev.length - 1
          ? { ...item, streaming: false, content: item.content || finalEvent?.reply || "" }
          : item,
      ),
    );
    if (finalEvent) {
      setKeyword(finalEvent.keyword || keyword);
      if ((finalEvent.hotspots || []).length) setHotspots(finalEvent.hotspots || []);
      setShowSaveTask((finalEvent.intent === "discover" || finalEvent.intent === "track") && !finalEvent.task);
    }
    setRunning(false);
    await refreshOverview();
    setSessionId(currentSession);
  }

  async function saveMailEmail(emailId, payload) {
    setEmailSaving(true);
    try {
      if (emailId) {
        await apiJson(`/api/me/mail-emails/${emailId}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        setEmailHint("邮箱配置已更新。");
      } else {
        await apiJson("/api/me/mail-emails", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        setEmailHint("邮箱配置已保存。");
      }
      await refreshOverview();
    } finally {
      setEmailSaving(false);
    }
  }

  async function deleteMailEmails(ids) {
    setEmailSaving(true);
    try {
      await apiJson("/api/me/mail-emails/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      });
      setEmailHint("邮箱配置已删除。");
      await refreshOverview();
    } catch (error) {
      setEmailHint(error.message);
    } finally {
      setEmailSaving(false);
    }
  }

  async function testMailEmail(emailId) {
    setEmailSaving(true);
    try {
      const result = await apiJson(`/api/me/mail-emails/${emailId}/test`, { method: "POST" });
      setEmailHint(result.message || (result.ok ? "测试邮件已发送。" : "测试邮件发送失败。"));
      await refreshOverview();
    } catch (error) {
      setEmailHint(error.message);
    } finally {
      setEmailSaving(false);
    }
  }

  async function deleteDeliveries(recordIds) {
    setEmailSaving(true);
    try {
      await apiJson("/api/me/mail-deliveries/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ record_ids: recordIds }),
      });
      setEmailHint("邮件发送记录已删除。");
      await refreshOverview();
    } catch (error) {
      setEmailHint(error.message);
    } finally {
      setEmailSaving(false);
    }
  }

  const links = [
    { label: "热点发现", view: "reports", icon: <Newspaper size={18} /> },
    { label: "智能体", view: "workbench", icon: <ChatCircle size={18} /> },
    { label: "检测任务", view: "tasks", icon: <ListChecks size={18} /> },
    { label: "邮件详情", view: "notifications", icon: <Envelope size={18} /> },
    { label: "发送详情", view: "notifications", panel: "send", sub: true, icon: null },
    { label: "邮件配置", view: "notifications", panel: "config", sub: true, icon: null },
    ...(user?.role === "admin"
      ? [{ label: "管理端", href: "/admin", icon: <GearSix size={18} /> }]
      : []),
  ].map((item) => ({
    label: item.label,
    href: item.href || "/",
    active: item.panel ? view === item.view && emailPanel === item.panel : item.view ? view === item.view : false,
    icon: item.icon,
    sub: item.sub,
    onClick: item.view
      ? (event) => {
          event.preventDefault();
          if (item.panel) {
            setEmailPanel(item.panel);
          } else if (item.view === "notifications") {
            setEmailPanel("send");
          }
          setView(item.view);
        }
      : undefined,
  }));

  return (
    <Shell
      brand="智讯雷达"
      subtitle="AI 热点 · 智能监测"
      fill={view === "workbench"}
      links={links}
      footer={
        <div className="relative">
          {menuOpen && (
            <div className="absolute bottom-14 left-0 right-0 rounded-xl border border-blue-100 bg-white p-1 shadow-lg">
              <button type="button" className="flex h-10 w-full cursor-pointer items-center gap-2 rounded-lg px-3 text-sm hover:bg-blue-50" onClick={() => { setView("profile"); setMenuOpen(false); }}>
                <User size={16} /> 个人信息
              </button>
              <button
                type="button"
                className="flex h-10 w-full cursor-pointer items-center gap-2 rounded-lg px-3 text-sm hover:bg-blue-50"
                onClick={async () => {
                  await fetch("/api/logout", { method: "POST" });
                  location.href = "/login";
                }}
              >
                <SignOut size={16} /> 退出登录
              </button>
            </div>
          )}
          <button type="button" className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-1 py-2 text-left text-white hover:bg-white/10" onClick={() => setMenuOpen((open) => !open)}>
            <Avatar user={user} />
            <span>
              <strong className="block text-sm text-white">{user?.display_name || (ready ? "未登录" : "加载中")}</strong>
              <span className="text-xs text-[#b6c9df]">{user?.username || ""}</span>
            </span>
          </button>
        </div>
      }
    >
      {view === "workbench" && (
        <section className="flex h-full min-h-0 flex-col">
          <div className="relative isolate mb-5 shrink-0 overflow-hidden rounded-[24px] border border-[#233f60] bg-[#102a43] p-4 text-white sm:p-5 md:p-6">
            <Spotlight className="-right-20 -top-44 opacity-40 md:-right-12 md:-top-56" fill="#60a5fa" />
            <div className="relative z-10">
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                <div>
                  <p className="mb-2 flex items-center gap-2 text-[11px] font-semibold tracking-[0.2em] text-[#bfdbfe]">
                    <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#60a5fa]" />
                    AI HOTSPOT RADAR · 智讯雷达
                  </p>
                  <h2 className="text-2xl font-semibold leading-tight tracking-tight text-white md:text-3xl">AI 热点，早一步被发现。</h2>
                  <p className="mt-2 max-w-2xl text-sm leading-6 text-[#c7d7e8]">
                    聚焦人工智能前沿动态，让值得阅读、值得分享的信号及时抵达。
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2 text-xs">
                  <span className="rounded-full border border-white/15 bg-white/[0.06] px-3 py-2 text-[#e0ebf7]">监测主题 <strong className="ml-1 text-[#93c5fd]">{topics.length}</strong></span>
                  <span className="rounded-full border border-white/15 bg-white/[0.06] px-3 py-2 text-[#e0ebf7]">最近会话 <strong className="ml-1 text-[#93c5fd]">{overview.sessions?.length || 0}</strong></span>
                </div>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                {PROMPTS.map(([label, prompt]) => (
                  <button
                    key={label}
                    type="button"
                    disabled={running}
                    className="min-h-10 cursor-pointer rounded-full border border-white/15 bg-white/[0.06] px-3.5 text-sm text-[#e0ebf7] transition-colors hover:border-[#93c5fd]/50 hover:bg-[#60a5fa]/15 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                    onClick={() => runChat(prompt)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="grid min-h-0 flex-1 grid-rows-[minmax(140px,32%)_minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(240px,32%)_minmax(0,1fr)] lg:grid-rows-1">
            <aside className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-blue-100 bg-white">
              <div className="flex shrink-0 items-center justify-between border-b border-blue-50 px-3 py-3">
                <p className="text-sm font-medium text-slate-800">最近会话</p>
                <button type="button" className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-xl border border-blue-100 px-3 text-sm text-blue-800 hover:bg-blue-50" onClick={() => createSession().catch(() => {})}>
                  <Plus size={16} /> 新建
                </button>
              </div>
              <div className="min-h-0 flex-1 overflow-auto p-2">
                {(overview.sessions || []).map((item) => (
                  <div key={item.id} className={`mb-2 flex items-start gap-2 rounded-xl border px-3 py-2 ${Number(item.id) === Number(sessionId) ? "border-blue-300 bg-blue-50" : "border-blue-50 bg-slate-50"}`}>
                    <button type="button" className="min-w-0 flex-1 cursor-pointer text-left" onClick={() => openSession(item.id)}>
                      <strong className="block truncate text-sm">#{item.id} {item.keyword || item.user_goal}</strong>
                      <span className="text-xs text-slate-500">{SESSION_STATUS[item.status] || item.status} · {item.created_at}</span>
                    </button>
                    <button type="button" className="mt-0.5 cursor-pointer rounded-lg p-1 text-slate-400 hover:bg-white hover:text-red-600" onClick={() => deleteSession(item.id)} aria-label={`删除会话 ${item.id}`}>
                      <Trash size={16} />
                    </button>
                  </div>
                ))}
                {!ready && <p className="px-2 py-4 text-sm text-slate-500">正在加载会话…</p>}
                {ready && !overview.sessions?.length && <p className="px-2 py-4 text-sm text-slate-500">还没有会话，点击新建开始检索。</p>}
              </div>
            </aside>
            <div className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-blue-100 bg-white">
              <div ref={chatRef} className="min-h-0 flex-1 overflow-auto p-4">
                <div className="flex flex-col gap-3">
                  {messages.map((item, index) => {
                    const content = item.content || (item.streaming ? "正在回复…" : "");
                    return item.role === "user" ? (
                      <div key={`${item.role}-${index}`} className={`ml-auto max-w-[80%] rounded-2xl bg-blue-700 px-4 py-3 text-sm leading-6 text-white ${item.streaming ? "opacity-90" : ""}`}>
                        {content}
                      </div>
                    ) : (
                      <div key={`${item.role}-${index}`} className="flex max-w-[90%] items-start gap-2">
                        <img
                          src="/assets/assistant-robot.png"
                          alt="智讯雷达助手"
                          className="h-8 w-8 shrink-0 rounded-full bg-white object-cover ring-1 ring-slate-200"
                        />
                        <div className={`min-w-0 rounded-2xl bg-slate-50 px-4 py-3 text-sm leading-6 text-slate-800 ${item.streaming ? "opacity-90" : ""}`}>
                          {content}
                        </div>
                      </div>
                    );
                  })}
                </div>
                {!!hotspots.length && (
                  <div className="mt-5">
                    <div className="mb-3 flex items-center justify-between">
                      <h3 className="text-lg font-semibold">本轮结果</h3>
                      {showSaveTask && (
                        <button
                          type="button"
                          className={ghostButtonClass}
                          onClick={async () => {
                            await apiJson("/api/tasks", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({ keyword, session_id: sessionId }),
                            });
                            setShowSaveTask(false);
                            setMessages((prev) => [...prev, { role: "agent", content: `已将「${keyword}」沉淀为监测任务。` }]);
                            await refreshOverview();
                          }}
                        >
                          沉淀为监测任务
                        </button>
                      )}
                    </div>
                    <div className="mb-4 grid gap-3 md:grid-cols-2">
                      <div className="rounded-2xl border border-blue-100 bg-white p-4">
                        <h4 className="mb-3 text-sm font-medium">重要程度分布</h4>
                        <Bars counts={countBy(hotspots, "importance")} labels={IMPORTANCE_LABEL} />
                      </div>
                      <div className="rounded-2xl border border-blue-100 bg-white p-4">
                        <h4 className="mb-3 text-sm font-medium">采集渠道分布</h4>
                        <Bars counts={countByChannel(hotspots)} labels={CHANNEL_LABELS} />
                      </div>
                    </div>
                    <div className="grid gap-3 md:grid-cols-2">
                      {hotspots.map((item, index) => (
                        <div key={`${item.title}-${index}`} className="relative p-1">
                          <Card>
                            <Badge tone={item.importance || "medium"}>{IMPORTANCE_LABEL[item.importance] || item.importance}</Badge>
                            <CardTitle>{channelOnlyText(cleanText(item.title))}</CardTitle>
                            <CardDescription>{channelOnlyText(cleanText(item.summary || item.content || ""))}</CardDescription>
                            <p className="mt-3 text-xs text-slate-500">
                              {publisherBadgeText(item)}
                              {" · "}
                              {heatBadgeText(item)}
                              {formatEngagementLine(item) ? ` · ${formatEngagementLine(item)}` : ""}
                              {" · "}相关性 {item.relevance ?? "-"}
                            </p>
                          </Card>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              <form
                className="flex shrink-0 gap-2 border-t border-blue-50 p-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  const message = input.trim();
                  if (!message) return;
                  setInput("");
                  runChat(message);
                }}
              >
                <input className={`${inputClass} flex-1`} maxLength={200} placeholder="输入要检索的主题，例如 DeepSeek 最新动态" value={input} onChange={(event) => setInput(event.target.value)} />
                <button className={buttonClass} disabled={running} type="submit">检索</button>
              </form>
            </div>
          </div>
        </section>
      )}

      {view === "tasks" && (
        <section>
          <PageHead title="监测任务" description="设置自己的抓取频率并维护监测主题；抓取频率只影响当前账号。" />
          <form className="mb-4 rounded-2xl border border-blue-100 bg-white p-5" onSubmit={persistSchedule}>
            <h3 className="font-medium text-slate-900">我的抓取频率</h3>
            <p className="mt-1 text-sm text-slate-500">间隔范围为 {overview.settings?.schedule_min_interval_minutes || 5} 分钟至 {overview.settings?.schedule_max_interval_minutes || 10080} 分钟；每日定时按服务器本地时间执行。</p>
            <label className={`mt-4 flex min-h-20 cursor-pointer items-center justify-between gap-4 rounded-2xl border-2 p-4 transition-colors ${scheduleEnabled ? "border-blue-500 bg-blue-50 shadow-sm" : "border-slate-300 bg-slate-50 hover:bg-slate-100"}`}>
              <span className="flex min-w-0 items-center gap-3">
                <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${scheduleEnabled ? "bg-blue-100 text-blue-700" : "bg-slate-200 text-slate-600"}`}>
                  <Clock size={23} aria-hidden="true" />
                </span>
                <span>
                  <strong className="block text-base text-slate-900">启用我的定时抓取</strong>
                  <span className="mt-1 block text-sm leading-5 text-slate-600">
                    {scheduleEnabled
                      ? overview.settings?.schedule_system_enabled === false
                        ? "个人计划已开启；管理员恢复全局调度后会继续自动抓取。"
                        : "按下方设置的频率自动抓取热点。"
                      : "开启后将按你设置的频率自动抓取热点。"}
                  </span>
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-3">
                <span className={`hidden rounded-full px-3 py-1 text-xs font-semibold sm:inline-flex ${scheduleEnabled ? "bg-blue-700 text-white" : "bg-slate-200 text-slate-700"}`}>
                  {scheduleEnabled ? "已开启" : "已关闭"}
                </span>
                <span className="relative inline-flex">
                  <input
                    className="peer sr-only"
                    type="checkbox"
                    role="switch"
                    aria-label="启用我的定时抓取"
                    checked={scheduleEnabled}
                    onChange={(event) => {
                      setScheduleEnabled(event.target.checked);
                      setScheduleDirty(true);
                    }}
                  />
                  <span aria-hidden="true" className={`relative h-7 w-12 rounded-full transition-colors peer-focus-visible:ring-4 peer-focus-visible:ring-blue-200 ${scheduleEnabled ? "bg-blue-700" : "bg-slate-400"}`}>
                    <span className={`absolute left-1 top-1 h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${scheduleEnabled ? "translate-x-5" : "translate-x-0"}`} />
                  </span>
                </span>
              </span>
            </label>
            {overview.settings?.schedule_system_enabled === false && (
              <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800" role="status">
                管理员暂时暂停了全局定时抓取。你的频率设置会保留，并在恢复后继续生效。
              </p>
            )}
            <fieldset className="mt-4">
              <legend className="mb-2 text-sm font-medium text-slate-700">执行方式</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                {[
                  ["interval", "固定间隔", "按设定的小时和分钟重复抓取"],
                  ["daily", "每日定时", "每天在指定时刻抓取一次"],
                ].map(([mode, title, description]) => (
                  <label key={mode} className={`flex min-h-16 cursor-pointer items-start gap-3 rounded-xl border p-3 ${scheduleMode === mode ? "border-blue-400 bg-blue-50" : "border-slate-200"}`}>
                    <input
                      type="radio"
                      name="user-schedule-mode"
                      value={mode}
                      checked={scheduleMode === mode}
                      onChange={() => {
                        setScheduleMode(mode);
                        setScheduleDirty(true);
                      }}
                    />
                    <span>
                      <strong className="block text-slate-900">{title}</strong>
                      <span className="text-sm text-slate-500">{description}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            {scheduleMode === "interval" ? (
              <div className="mt-4 grid max-w-xl gap-3 sm:grid-cols-2">
                <label className="text-sm font-medium text-slate-700">
                  小时
                  <input
                    className={`${inputClass} mt-1`}
                    type="number"
                    min="0"
                    max="168"
                    step="1"
                    value={scheduleHours}
                    onChange={(event) => {
                      setScheduleHours(event.target.value === "" ? "" : Number(event.target.value));
                      setScheduleDirty(true);
                    }}
                  />
                </label>
                <label className="text-sm font-medium text-slate-700">
                  分钟
                  <input
                    className={`${inputClass} mt-1`}
                    type="number"
                    min="0"
                    max="59"
                    step="1"
                    value={scheduleMinutes}
                    onChange={(event) => {
                      setScheduleMinutes(event.target.value === "" ? "" : Number(event.target.value));
                      setScheduleDirty(true);
                    }}
                  />
                </label>
              </div>
            ) : (
              <label className="mt-4 block max-w-xs text-sm font-medium text-slate-700">
                每天运行时间
                <input
                  className={`${inputClass} mt-1`}
                  type="time"
                  step="60"
                  value={scheduleDailyTime}
                  onChange={(event) => {
                    setScheduleDailyTime(event.target.value);
                    setScheduleDirty(true);
                  }}
                />
              </label>
            )}
            <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-slate-500" role="status">
                {scheduleHint || (scheduleDirty
                  ? "抓取频率有未保存的更改。"
                  : scheduleEnabled && overview.settings?.schedule_system_enabled
                    ? `下次抓取：${overview.settings.schedule_next_run || "待计算"}`
                    : scheduleEnabled
                      ? "个人计划已开启，等待管理员恢复全局调度。"
                      : "个人定时抓取已关闭。")}
              </p>
              <button type="submit" className={`${buttonClass} w-full sm:w-auto`} disabled={scheduleSaving}>
                {scheduleSaving ? "保存中…" : "保存频率设置"}
              </button>
            </div>
          </form>
          <div className="mb-4 rounded-2xl border border-blue-100 bg-white p-5">
            <h3 className="font-medium text-slate-900">添加监测主题</h3>
            <p className="mt-1 text-sm text-slate-500">这些主题会作为热点发现的分类，添加后立即保存。</p>
            <div className="mt-3 flex flex-col gap-2 md:flex-row">
              <input
                className={`${inputClass} flex-1`}
                value={topicInput}
                maxLength={40}
                placeholder="输入主题后添加，例如 开源模型"
                onChange={(event) => setTopicInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    addTopic();
                  }
                }}
              />
              <button type="button" className={buttonClass} disabled={topicSaving} onClick={addTopic}>添加</button>
            </div>
            <p className="mt-3 text-sm text-slate-500">{topicHint}</p>
          </div>
          <div className="overflow-hidden rounded-2xl border border-blue-100 bg-white">
            <div className="flex items-center justify-between gap-3 border-b border-blue-50 px-4 py-3">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  className="h-4 w-4 cursor-pointer accent-blue-700"
                  aria-label="全选监测主题"
                  checked={topics.length > 0 && topics.every((item) => selectedTopics.includes(item))}
                  ref={(element) => {
                    if (element) element.indeterminate = selectedTopics.some((item) => topics.includes(item)) && !topics.every((item) => selectedTopics.includes(item));
                  }}
                  onChange={() => {
                    const allSelected = topics.length > 0 && topics.every((item) => selectedTopics.includes(item));
                    setSelectedTopics(allSelected ? [] : [...topics]);
                  }}
                />
                <h3 className="font-medium text-slate-900">监测主题</h3>
              </label>
              <button type="button" className={`${ghostButtonClass} h-9 gap-1 px-3 text-red-700 hover:bg-red-50`} disabled={topicSaving || !selectedTopics.length} onClick={deleteSelectedTopics}>
                <Trash size={16} /> 删除所选
              </button>
            </div>
            {topics.length ? topics.map((item) => (
              <div key={item} className="flex flex-col gap-3 border-b border-blue-50 px-4 py-3 last:border-b-0 md:flex-row md:items-center md:justify-between">
                {editingTopic === item ? (
                  <>
                    <input
                      className={`${inputClass} flex-1`}
                      value={editingValue}
                      maxLength={40}
                      onChange={(event) => setEditingValue(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          saveEditedTopic();
                        }
                        if (event.key === "Escape") {
                          setEditingTopic("");
                          setEditingValue("");
                        }
                      }}
                    />
                    <div className="flex gap-2">
                      <button type="button" className={buttonClass} disabled={topicSaving} onClick={saveEditedTopic}>保存</button>
                      <button
                        type="button"
                        className={ghostButtonClass}
                        onClick={() => {
                          setEditingTopic("");
                          setEditingValue("");
                        }}
                      >
                        取消
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <label className="flex min-w-0 flex-1 items-center gap-3">
                      <input
                        type="checkbox"
                        className="h-4 w-4 cursor-pointer accent-blue-700"
                        aria-label={`选择监测主题 ${item}`}
                        checked={selectedTopics.includes(item)}
                        onChange={() => setSelectedTopics((current) => current.includes(item) ? current.filter((topic) => topic !== item) : [...current, item])}
                      />
                      <strong className="text-slate-900">{item}</strong>
                    </label>
                    <div className="flex gap-2">
                      <button type="button" className={`${ghostButtonClass} gap-1 px-3`} onClick={() => startEditTopic(item)}>
                        <PencilSimple size={16} /> 修改
                      </button>
                      <button type="button" className={`${ghostButtonClass} gap-1 px-3 text-red-700 hover:bg-red-50`} disabled={topicSaving} onClick={() => deleteTopic(item)}>
                        <Trash size={16} /> 删除
                      </button>
                    </div>
                  </>
                )}
              </div>
            )) : <p className="px-4 py-6 text-sm text-slate-500">还没有监测主题。请先在上方添加。</p>}
          </div>
        </section>
      )}

      {view === "reports" && (
        <ReportsView briefings={briefings} topics={topics} loading={!ready} onOpenTasks={() => setView("tasks")} />
      )}

      {view === "notifications" && (
        <MailSendView
          deliveries={overview.mail_deliveries || []}
          mailEmails={overview.mail_emails || []}
          panel={emailPanel}
          emailNotificationsEnabled={overview.settings?.email_notifications_enabled !== false}
          emailHint={emailHint}
          saving={emailSaving}
          onSaveEmail={saveMailEmail}
          onDeleteEmails={deleteMailEmails}
          onTestEmail={testMailEmail}
          onDeleteDeliveries={deleteDeliveries}
        />
      )}

      {view === "profile" && (
        <section>
          <PageHead title="个人信息" description="查看当前账号信息，并维护显示名称和通知设置。接收邮箱请到邮件发送中修改。" />
          <div className="mb-4 flex items-center gap-4 rounded-2xl border border-blue-100 bg-white p-4">
            <label className="cursor-pointer">
              <Avatar user={user} className="h-16 w-16" />
              <input
                className="hidden"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={async (event) => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  const form = new FormData();
                  form.append("file", file);
                  const response = await apiFetch("/api/me/avatar", { method: "POST", body: form });
                  const data = await response.json();
                  event.target.value = "";
                  if (!response.ok) {
                    setProfileHint(data.detail || "头像上传失败");
                    return;
                  }
                  if (data.user) setUser(data.user);
                  setProfileHint("头像已更新。");
                }}
              />
              <span className="mt-2 block text-center text-xs text-slate-500">点击更换头像</span>
            </label>
            <div>
              <h3 className="text-lg font-semibold">{user?.display_name || user?.username}</h3>
              <p className="text-sm text-slate-500">{user?.username} · {ROLE_LABEL[user?.role] || user?.role} · 注册于 {user?.created_at || "未知"}</p>
            </div>
          </div>
          <BentoGrid className="mb-4 max-w-none md:auto-rows-auto md:grid-cols-4">
            <StatCard label="会话" value={`${(overview.sessions || []).length} 条`} />
            <StatCard label="监测任务" value={`${(overview.tasks || []).length} 个`} />
            <StatCard label="未读通知" value={`${(overview.notifications || []).filter((item) => item.channel === "inbox" && item.status === "unread").length} 条`} />
            <StatCard label="监测主题" value={`${topics.length} 个`} />
          </BentoGrid>
          <form
            className="flex max-w-2xl flex-col gap-4 rounded-2xl border border-blue-100 bg-white p-5"
            onSubmit={async (event) => {
              event.preventDefault();
              try {
                await apiJson("/api/me/settings", {
                  method: "PUT",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    display_name: profileName.trim(),
                    notify_enabled: notifyEnabled,
                    notify_min_importance: notifyMin,
                  }),
                });
                setProfileDirty(false);
                setProfileHint("个人信息已保存。");
                await refreshOverview();
              } catch (error) {
                setProfileHint(error.message);
              }
            }}
          >
            <Field label="显示名称">
              <input className={inputClass} maxLength={40} value={profileName} onChange={(event) => { setProfileName(event.target.value); setProfileDirty(true); }} />
            </Field>
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={notifyEnabled} onChange={(event) => { setNotifyEnabled(event.target.checked); setProfileDirty(true); }} />
              启用热点通知
            </label>
            <Field label="通知门槛">
              <select className={inputClass} value={notifyMin} onChange={(event) => { setNotifyMin(event.target.value); setProfileDirty(true); }}>
                <option value="urgent">仅紧急</option>
                <option value="high">紧急 + 重要</option>
                <option value="medium">紧急 + 重要 + 一般</option>
              </select>
            </Field>
            <button className={buttonClass} type="submit">保存个人信息</button>
            <p className="text-sm text-slate-500">{profileHint}</p>
          </form>
        </section>
      )}
    </Shell>
  );
}
