import { useEffect, useMemo, useRef, useState } from "react";
import {
  Bell,
  ChatCircle,
  GearSix,
  ListChecks,
  Newspaper,
  Plus,
  SignOut,
  Trash,
  User,
} from "@phosphor-icons/react";
import { BentoGrid } from "@/components/ui/bento-grid";
import { Card, CardDescription, CardTitle } from "@/components/ui/card-hover-effect";
import { Avatar } from "@/components/Avatar";
import { Field, PageHead, Shell, StatCard, buttonClass, ghostButtonClass, inputClass } from "@/components/Shell";
import { apiFetch, apiJson } from "@/lib/api";
import {
  CHANNEL_LABEL,
  IMPORTANCE_LABEL,
  ROLE_LABEL,
  SESSION_STATUS,
  STATUS_LABEL,
  TASK_STATUS,
  cleanText,
  countBy,
  groupNotifications,
  parseList,
} from "@/lib/format";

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
  const [view, setView] = useState("workbench");
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [overview, setOverview] = useState({ sessions: [], tasks: [], briefings: [], notifications: [], settings: {} });
  const [menuOpen, setMenuOpen] = useState(false);
  const [messages, setMessages] = useState([{ role: "agent", content: DEFAULT_GREETING }]);
  const [input, setInput] = useState("");
  const [running, setRunning] = useState(false);
  const [sessionId, setSessionId] = useState(null);
  const [keyword, setKeyword] = useState("");
  const [hotspots, setHotspots] = useState([]);
  const [showSaveTask, setShowSaveTask] = useState(false);
  const [selectedTopic, setSelectedTopic] = useState(null);
  const [noticeFilter, setNoticeFilter] = useState("all");
  const [profileDirty, setProfileDirty] = useState(false);
  const [topicsDirty, setTopicsDirty] = useState(false);
  const [profileName, setProfileName] = useState("");
  const [topics, setTopics] = useState([]);
  const [topicHint, setTopicHint] = useState("");
  const [emails, setEmails] = useState([]);
  const [topicInput, setTopicInput] = useState("");
  const [emailInput, setEmailInput] = useState("");
  const [notifyEnabled, setNotifyEnabled] = useState(false);
  const [notifyMin, setNotifyMin] = useState("high");
  const [profileHint, setProfileHint] = useState("");
  const chatRef = useRef(null);

  const briefings = overview.briefings || [];
  const currentBriefing = briefings.find((item) => item.topic === selectedTopic) || briefings[0];

  async function refreshOverview() {
    const data = await apiJson("/api/overview");
    setOverview(data);
    if (data.user) {
      setUser(data.user);
      if (!profileDirty) setProfileName(data.user.display_name || data.user.username);
    }
    if (data.settings) {
      if (!topicsDirty) setTopics(parseList(data.settings.schedule_keywords));
      if (!profileDirty) {
        setEmails(parseList(data.settings.notify_email));
        setNotifyEnabled(Boolean(data.settings.notify_enabled));
        setNotifyMin(data.settings.notify_min_importance || "high");
      }
    }
    if (!selectedTopic && data.briefings?.[0]) setSelectedTopic(data.briefings[0].topic);
    setReady(true);
  }

  useEffect(() => {
    refreshOverview().catch(() => setReady(true));
  }, []);

  useEffect(() => {
    if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight;
  }, [messages]);

  function addTopic() {
    const topic = topicInput.trim().replaceAll(",", "").replaceAll("，", "");
    if (topic && !topics.includes(topic)) setTopics([...topics, topic]);
    setTopicInput("");
    setTopicsDirty(true);
  }

  async function saveTopics() {
    if (!topics.length) {
      setTopicHint("请至少添加一个监测主题。");
      return;
    }
    try {
      const saved = await apiJson("/api/me/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ schedule_keywords: topics.join(",") }),
      });
      setTopicsDirty(false);
      setTopics(parseList(saved.schedule_keywords));
      setTopicHint("监测主题已保存，下次定时抓取会按这些主题生成简报。");
      await refreshOverview();
    } catch (error) {
      setTopicHint(error.message);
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

  const noticeGroups = useMemo(() => {
    const visible = groupNotifications(overview.notifications || []).filter((group) => group.hotspots.length || group.summary);
    return visible.filter((group) => noticeFilter === "all" || group.channels.some((item) => item.channel === noticeFilter));
  }, [overview.notifications, noticeFilter]);

  const links = [
    { label: "智能体", view: "workbench", icon: <ChatCircle size={18} /> },
    { label: "监测任务", view: "tasks", icon: <ListChecks size={18} /> },
    { label: "简报中心", view: "reports", icon: <Newspaper size={18} /> },
    { label: "热点发现", view: "notifications", icon: <Bell size={18} /> },
    ...(user?.role === "admin"
      ? [{ label: "管理端", href: "/admin", icon: <GearSix size={18} /> }]
      : []),
  ].map((item) => ({
    label: item.label,
    href: item.href || "/",
    active: item.view ? view === item.view : false,
    icon: item.icon,
    onClick: item.view
      ? (event) => {
          event.preventDefault();
          setView(item.view);
        }
      : undefined,
  }));

  return (
    <Shell
      brand="热点监测系统"
      subtitle="智能监测 · 简报 · 发现"
      mark="智"
      fill={view === "workbench"}
      links={links}
      footer={
        <div className="relative">
          {user?.role === "admin" && (
            <a href="/admin" className="mb-3 flex h-10 items-center justify-center rounded-xl border border-blue-100 text-sm text-blue-800 hover:bg-blue-50">
              管理端
            </a>
          )}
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
          <button type="button" className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-1 py-2 text-left hover:bg-blue-50" onClick={() => setMenuOpen((open) => !open)}>
            <Avatar user={user} />
            <span>
              <strong className="block text-sm text-slate-900">{user?.display_name || (ready ? "未登录" : "加载中")}</strong>
              <span className="text-xs text-slate-500">{user?.username || ""}</span>
            </span>
          </button>
        </div>
      }
    >
      {view === "workbench" && (
        <section className="flex h-full min-h-0 flex-col">
          <div className="shrink-0">
            <PageHead
              title="智能体"
              description="输入主题后检索热点。检索过程会流式回复，主题简报由定时抓取生成。"
              actions={
                <div className="flex flex-wrap gap-2">
                  {PROMPTS.map(([label, prompt]) => (
                    <button key={label} type="button" className="h-9 cursor-pointer rounded-full border border-blue-100 bg-white px-3 text-sm text-blue-800 hover:bg-blue-50" onClick={() => runChat(prompt)}>
                      {label}
                    </button>
                  ))}
                </div>
              }
            />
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
                  {messages.map((item, index) => (
                    <div key={`${item.role}-${index}`} className={`max-w-[80%] rounded-2xl px-4 py-3 text-sm leading-6 ${item.role === "user" ? "ml-auto bg-blue-700 text-white" : "bg-slate-50 text-slate-800"} ${item.streaming ? "opacity-90" : ""}`}>
                      {item.content || (item.streaming ? "正在回复…" : "")}
                    </div>
                  ))}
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
                        <h4 className="mb-3 text-sm font-medium">来源分布</h4>
                        <Bars counts={countBy(hotspots, "source")} />
                      </div>
                    </div>
                    <div className="grid gap-3 md:grid-cols-2">
                      {hotspots.map((item, index) => (
                        <div key={`${item.title}-${index}`} className="relative p-1">
                          <Card>
                            <Badge tone={item.importance || "medium"}>{IMPORTANCE_LABEL[item.importance] || item.importance}</Badge>
                            <CardTitle>{cleanText(item.title)}</CardTitle>
                            <CardDescription>{cleanText(item.summary || item.content || "")}</CardDescription>
                            <p className="mt-3 text-xs text-slate-500">{item.source} · 相关性 {item.relevance ?? "-"}</p>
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
          <PageHead title="监测任务" description="在这里维护定时抓取的监测主题。智能体确认需要长期跟踪的主题后，也会沉淀到下方任务列表。" />
          <div className="mb-4 rounded-2xl border border-blue-100 bg-white p-5">
            <h3 className="font-medium text-slate-900">监测主题</h3>
            <p className="mt-1 text-sm text-slate-500">这些主题会作为简报中心的分类，也可手动添加。</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {topics.map((item) => (
                <button
                  key={item}
                  type="button"
                  className="cursor-pointer rounded-full bg-blue-50 px-3 py-1 text-sm text-blue-800"
                  onClick={() => {
                    if (topics.length === 1) {
                      setTopicHint("至少保留一个监测主题。");
                      return;
                    }
                    setTopics(topics.filter((topic) => topic !== item));
                    setTopicsDirty(true);
                  }}
                >
                  {item} ×
                </button>
              ))}
              {!topics.length && <p className="text-sm text-slate-500">还没有监测主题。</p>}
            </div>
            <div className="mt-3 flex flex-col gap-2 md:flex-row">
              <input
                className={`${inputClass} flex-1`}
                value={topicInput}
                placeholder="输入主题后添加，例如 开源模型"
                onChange={(event) => setTopicInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    addTopic();
                  }
                }}
              />
              <button type="button" className={ghostButtonClass} onClick={addTopic}>添加</button>
              <button type="button" className={buttonClass} onClick={saveTopics}>保存监测主题</button>
            </div>
            <p className="mt-3 text-sm text-slate-500">{topicHint}</p>
          </div>
          <div className="overflow-hidden rounded-2xl border border-blue-100 bg-white">
            <div className="border-b border-blue-50 px-4 py-3">
              <h3 className="font-medium text-slate-900">跟踪任务</h3>
            </div>
            {(overview.tasks || []).length ? overview.tasks.map((item) => (
              <div key={item.id} className="border-b border-blue-50 px-4 py-3 last:border-b-0">
                <strong>{item.keyword}</strong>
                <p className="text-sm text-slate-500">{TASK_STATUS[item.status] || item.status} · {item.created_at}</p>
              </div>
            )) : <p className="px-4 py-6 text-sm text-slate-500">还没有跟踪任务。试试发送“帮我持续关注 Claude 的最新进展”。</p>}
          </div>
        </section>
      )}

      {view === "reports" && (
        <section>
          <PageHead title="简报中心" description="按监测主题分类。默认展示最近 7 天热点，开头是 Agent 总述，结尾是简短建议。" />
          <div className="grid gap-4 lg:grid-cols-[240px_1fr]">
            <div className="flex flex-col gap-2">
              {briefings.map((item) => (
                <button
                  key={item.topic}
                  type="button"
                  className={`cursor-pointer rounded-2xl border px-4 py-3 text-left ${item.topic === (currentBriefing?.topic) ? "border-blue-300 bg-blue-50" : "border-blue-100 bg-white"}`}
                  onClick={() => setSelectedTopic(item.topic)}
                >
                  <strong className="block">{item.topic}</strong>
                  <span className="text-xs text-slate-500">近 {item.days || 7} 天 · {(item.hotspots || []).length} 条</span>
                </button>
              ))}
              {!briefings.length && <p className="text-sm text-slate-500">还没有主题分类。请先在监测任务中保存监测主题。</p>}
            </div>
            <article className="rounded-2xl border border-blue-100 bg-white p-5">
              {currentBriefing ? (
                <>
                  <p className="text-xs tracking-wide text-blue-700">主题热点简报</p>
                  <h3 className="mt-1 text-xl font-semibold">{currentBriefing.topic} 近 {currentBriefing.days || 7} 天</h3>
                  <p className="mt-1 text-sm text-slate-500">{currentBriefing.updated_at || "尚未更新"} · {(currentBriefing.hotspots || []).length} 条热点</p>
                  <section className="mt-4 rounded-xl bg-slate-50 p-4">
                    <h4 className="font-medium">Agent 总述</h4>
                    <p className="mt-2 text-sm leading-6 text-slate-700">{currentBriefing.summary || "暂无总述。"}</p>
                  </section>
                  <div className="mt-4 flex flex-col gap-3">
                    {(currentBriefing.hotspots || []).map((item, index) => (
                      <div key={`${item.title}-${index}`} className="rounded-xl border border-blue-50 p-3">
                        <strong>{cleanText(item.title)}</strong>
                        <p className="mt-1 text-sm text-slate-600">{cleanText(item.summary || "")}</p>
                        <p className="mt-2 text-xs text-slate-500">
                          <Badge tone={item.importance || "medium"}>{IMPORTANCE_LABEL[item.importance] || item.importance}</Badge>
                          <span className="ml-2">{item.source}</span>
                          {item.url && <a className="ml-2 text-blue-700" href={item.url} target="_blank" rel="noreferrer">查看原文</a>}
                        </p>
                      </div>
                    ))}
                  </div>
                  <section className="mt-4 rounded-xl bg-amber-50 p-4">
                    <h4 className="font-medium">建议</h4>
                    <p className="mt-2 text-sm leading-6 text-slate-700">{currentBriefing.suggestion || "可维持现有监测节奏。"}</p>
                  </section>
                </>
              ) : <p className="text-sm text-slate-500">还没有简报。等待后台完成一次抓取后即可查看。</p>}
            </article>
          </div>
        </section>
      )}

      {view === "notifications" && (
        <section>
          <PageHead title="热点发现" description="只保留达到提醒门槛的内容，并附上总述、建议和原文跳转。" />
          <div className="mb-4 flex flex-wrap gap-2">
            {[["all", "全部"], ["inbox", "站内"], ["email", "邮件"]].map(([key, label]) => (
              <button key={key} type="button" className={`h-9 cursor-pointer rounded-full px-3 text-sm ${noticeFilter === key ? "bg-blue-700 text-white" : "border border-blue-100 bg-white text-blue-800"}`} onClick={() => setNoticeFilter(key)}>
                {label}
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-3">
            {noticeGroups.map((group) => {
              const unreadInbox = group.channels.filter((item) => item.channel === "inbox" && item.status === "unread");
              return (
                <article key={group.key} className={`rounded-2xl border bg-white p-4 ${unreadInbox.length ? "border-blue-300" : "border-blue-100"}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <strong>{group.title}</strong>
                      <p className="text-sm text-slate-500">{group.created_at}</p>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {group.channels.map((item) => (
                        <Badge key={item.id} tone={item.status === "failed" ? "fail" : item.status === "sent" || item.status === "unread" ? "ok" : "warn"}>
                          {CHANNEL_LABEL[item.channel] || item.channel} · {STATUS_LABEL[item.status] || item.status}
                        </Badge>
                      ))}
                    </div>
                  </div>
                  {group.summary && <p className="mt-3 text-sm leading-6 text-slate-700">{group.summary}</p>}
                  <ul className="mt-3 flex flex-col gap-2">
                    {group.hotspots.slice(0, 4).map((item, index) => (
                      <li key={`${item.title}-${index}`} className="text-sm">
                        <Badge tone={item.importance || "high"}>{IMPORTANCE_LABEL[item.importance] || item.importance}</Badge>
                        <span className="ml-2">{cleanText(item.title)}</span>
                        {item.url && <a className="ml-2 text-blue-700" href={item.url} target="_blank" rel="noreferrer">查看原文</a>}
                      </li>
                    ))}
                  </ul>
                  {group.suggestion && <p className="mt-3 text-sm text-slate-600">建议：{group.suggestion}</p>}
                  {!!unreadInbox.length && (
                    <button
                      type="button"
                      className={`${ghostButtonClass} mt-3`}
                      onClick={async () => {
                        await Promise.all(unreadInbox.map((item) => apiFetch(`/api/notifications/${item.id}/read`, { method: "POST" })));
                        await refreshOverview();
                      }}
                    >
                      标为已读
                    </button>
                  )}
                </article>
              );
            })}
            {!noticeGroups.length && <p className="text-sm text-slate-500">这个分类下还没有发现内容。</p>}
          </div>
        </section>
      )}

      {view === "profile" && (
        <section>
          <PageHead title="个人信息" description="查看当前账号信息，并维护显示名称和通知设置。监测主题请到监测任务中修改。" />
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
                const saved = await apiJson("/api/me/settings", {
                  method: "PUT",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    display_name: profileName.trim(),
                    notify_enabled: notifyEnabled,
                    notify_email: emails.join(","),
                    notify_min_importance: notifyMin,
                  }),
                });
                setProfileDirty(false);
                setEmails(parseList(saved.notify_email));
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
            <div>
              <p className="mb-2 text-sm font-medium text-slate-700">接收邮箱</p>
              <div className="mb-2 flex flex-wrap gap-2">
                {emails.map((item) => (
                  <button key={item} type="button" className="cursor-pointer rounded-full bg-blue-50 px-3 py-1 text-sm text-blue-800" onClick={() => {
                    setEmails(emails.filter((email) => email !== item));
                    setProfileDirty(true);
                  }}>{item} ×</button>
                ))}
              </div>
              <div className="flex gap-2">
                <input className={`${inputClass} flex-1`} type="email" value={emailInput} placeholder="输入邮箱后添加，可添加多个" onChange={(event) => setEmailInput(event.target.value)} />
                <button type="button" className={ghostButtonClass} onClick={() => {
                  const email = emailInput.trim();
                  if (!email.includes("@") || !email.split("@")[1]?.includes(".")) {
                    setProfileHint("请输入有效邮箱。");
                    return;
                  }
                  if (!emails.includes(email)) setEmails([...emails, email]);
                  setEmailInput("");
                  setProfileDirty(true);
                  setProfileHint("");
                }}>添加</button>
              </div>
            </div>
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
