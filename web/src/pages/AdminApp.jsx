import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Bell,
  ChartBar,
  Clock,
  EnvelopeSimple,
  Pulse,
  SignOut,
  Users,
  ChatCircle,
} from "@phosphor-icons/react";
import { BentoGrid } from "@/components/ui/bento-grid";
import { Avatar } from "@/components/Avatar";
import { Field, PageHead, Shell, StatCard, buttonClass, ghostButtonClass, inputClass } from "@/components/Shell";
import { apiJson } from "@/lib/api";
import {
  CHANNEL_LABEL,
  IMPORTANCE_LABEL,
  JOB_STATUS,
  ROLE_LABEL,
  SESSION_INTENT,
  SESSION_STATUS,
  STATUS_LABEL,
  TRIGGER_LABEL,
  USER_STATUS,
  cleanText,
  parseList,
} from "@/lib/format";

const USER_ACTIVITY_LABEL = {
  hotspots: "热点",
  sessions: "会话",
  messages: "消息",
  steps: "执行步骤",
  tasks: "跟踪任务",
  reports: "简报",
  notifications: "通知/邮件记录",
  crawl_jobs: "抓取记录",
  memories: "记忆",
};

export default function AdminApp() {
  const [view, setView] = useState("overview");
  const [taskTab, setTaskTab] = useState("schedule");
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [data, setData] = useState({ users: [], sessions: [], notifications: [], schedule: {} });
  const [menuOpen, setMenuOpen] = useState(false);
  const [scheduleEnabled, setScheduleEnabled] = useState(false);
  const [scheduleSaving, setScheduleSaving] = useState(false);
  const [scheduleDirty, setScheduleDirty] = useState(false);
  const [scheduleHint, setScheduleHint] = useState("");
  const [scheduleRunPending, setScheduleRunPending] = useState(false);
  const [scheduleRunMessage, setScheduleRunMessage] = useState("");
  const [crawlPickerOpen, setCrawlPickerOpen] = useState(false);
  const [crawlUserQuery, setCrawlUserQuery] = useState("");
  const [selectedCrawlUserIds, setSelectedCrawlUserIds] = useState([]);
  const [userHint, setUserHint] = useState("");
  const [userNotice, setUserNotice] = useState(null);
  const [emailToggleUserId, setEmailToggleUserId] = useState(null);
  const [clearUserDataUserId, setClearUserDataUserId] = useState(null);
  const [newUser, setNewUser] = useState({ username: "", display_name: "", password: "", role: "user" });
  const [editUser, setEditUser] = useState({ id: null, username: "", display_name: "", role: "user", status: "active", password: "" });
  const [userDialog, setUserDialog] = useState(null);
  const [userQuery, setUserQuery] = useState("");
  const [appliedUserQuery, setAppliedUserQuery] = useState("");
  const [selectedSessionId, setSelectedSessionId] = useState(null);
  const [sessionDetail, setSessionDetail] = useState(null);
  const [sessionHint, setSessionHint] = useState("");
  const [sessionQuery, setSessionQuery] = useState({ user_id: "", intent: "", status: "", keyword: "" });
  const [appliedSessionQuery, setAppliedSessionQuery] = useState({ user_id: "", intent: "", status: "", keyword: "" });
  const [noticeQuery, setNoticeQuery] = useState({ user_id: "", channel: "", status: "", from: "", to: "", keyword: "" });
  const [sessionDialog, setSessionDialog] = useState(false);
  const [selectedUserIds, setSelectedUserIds] = useState([]);
  const [selectedSessionIds, setSelectedSessionIds] = useState([]);

  async function refreshAdmin(syncForm = true) {
    const next = await apiJson("/api/admin/overview");
    setData(next);
    if (syncForm && !scheduleDirty) {
      setScheduleEnabled(Boolean(next.schedule?.enabled));
    }
    if (selectedSessionId) {
      try {
        const detail = await apiJson(`/api/admin/sessions/${selectedSessionId}`);
        setSessionDetail(detail);
      } catch {
        setSelectedSessionId(null);
        setSessionDetail(null);
      }
    }
    setReady(true);
  }

  useEffect(() => {
    apiJson("/api/me").then((payload) => setUser(payload.user)).catch(() => {});
    refreshAdmin().catch(() => setReady(true));
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      if (view === "overview" || view === "tasks" || view === "notices") refreshAdmin(false).catch(() => {});
    }, 15000);
    return () => clearInterval(timer);
  }, [view, scheduleDirty, selectedSessionId]);

  useEffect(() => {
    if (userNotice && userHint !== userNotice.text) setUserNotice(null);
  }, [userHint, userNotice]);

  const sessionKeywords = [...new Set((data.sessions || []).map((item) => item.keyword).filter(Boolean))].sort();
  const sessions = (data.sessions || []).filter((item) => {
    if (appliedSessionQuery.user_id && String(item.user_id) !== String(appliedSessionQuery.user_id)) return false;
    if (appliedSessionQuery.intent && String(item.intent || "") !== appliedSessionQuery.intent) return false;
    if (appliedSessionQuery.status && item.status !== appliedSessionQuery.status) return false;
    if (appliedSessionQuery.keyword && (item.keyword || "") !== appliedSessionQuery.keyword) return false;
    return true;
  });
  const crawlCandidates = useMemo(() => {
    const keyword = crawlUserQuery.trim().toLowerCase();
    return (data.users || []).filter((item) => {
      if (item.status && item.status !== "active") return false;
      if (!keyword) return true;
      return `${item.username || ""} ${item.display_name || ""}`.toLowerCase().includes(keyword);
    });
  }, [data.users, crawlUserQuery]);

  async function runSelectedCrawl() {
    if (scheduleRunPending || !selectedCrawlUserIds.length) return;
    const names = (data.users || [])
      .filter((item) => selectedCrawlUserIds.includes(item.id))
      .map((item) => item.display_name || item.username)
      .join("、");
    setScheduleRunPending(true);
    setCrawlPickerOpen(false);
    setScheduleRunMessage(`正在为 ${names || "所选用户"} 执行一次抓取…`);
    try {
      const result = await apiJson("/api/schedule/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user_ids: selectedCrawlUserIds }),
      });
      setScheduleRunMessage(result.message || "抓取完成。");
      await refreshAdmin();
    } catch (error) {
      setScheduleRunMessage(error.message || "抓取失败。");
    } finally {
      setScheduleRunPending(false);
    }
  }

  const visibleUsers = (data.users || []).filter((item) => {
    const text = `${item.username} ${item.display_name || ""} ${item.role} ${item.status} ${item.notify_email || ""} ${ROLE_LABEL[item.role] || ""} ${USER_STATUS[item.status] || ""} ${IMPORTANCE_LABEL[item.notify_min_importance] || ""}`.toLowerCase();
    return text.includes(appliedUserQuery.trim().toLowerCase());
  });
  const visibleUserIds = visibleUsers.map((item) => item.id);
  const visibleSessionIds = sessions.map((item) => item.id);
  const allUsersSelected = visibleUserIds.length > 0 && visibleUserIds.every((id) => selectedUserIds.includes(id));
  const allSessionsSelected = visibleSessionIds.length > 0 && visibleSessionIds.every((id) => selectedSessionIds.includes(id));
  const unread = (data.notifications || []).filter((item) => item.channel === "inbox" && item.status === "unread").length;
  const sent = (data.notifications || []).filter((item) => item.channel === "email" && item.status === "sent").length;
  const notifications = (data.notifications || []).filter((item) => {
    if (noticeQuery.user_id && String(item.user_id) !== noticeQuery.user_id) return false;
    if (noticeQuery.channel && item.channel !== noticeQuery.channel) return false;
    if (noticeQuery.status && item.status !== noticeQuery.status) return false;
    const date = (item.created_at || "").slice(0, 10);
    if (noticeQuery.from && date < noticeQuery.from) return false;
    if (noticeQuery.to && date > noticeQuery.to) return false;
    if (noticeQuery.keyword) {
      const text = `${item.title || ""} ${item.topic || ""} ${item.username || ""} ${item.display_name || ""}`.toLowerCase();
      if (!text.includes(noticeQuery.keyword.trim().toLowerCase())) return false;
    }
    return true;
  });
  const topicUserCounts = new Map();
  for (const item of data.users || []) {
    for (const topic of parseList(item.schedule_keywords)) {
      topicUserCounts.set(topic, (topicUserCounts.get(topic) || 0) + 1);
    }
  }
  const topicStats = [...topicUserCounts.entries()]
    .map(([topic, userCount]) => ({ topic, userCount }))
    .sort((a, b) => b.userCount - a.userCount || a.topic.localeCompare(b.topic))
    .slice(0, 8);
  const maxTopicUsers = Math.max(1, ...topicStats.map((item) => item.userCount));
  const jobStatuses = [
    { status: "done", label: "已完成", color: "bg-emerald-500" },
    { status: "failed", label: "失败", color: "bg-rose-500" },
    { status: "running", label: "执行中", color: "bg-blue-600" },
  ];
  const recentJobs = data.schedule?.jobs || [];
  const jobStatusStats = jobStatuses.map((item) => ({
    ...item,
    count: recentJobs.filter((job) => job.status === item.status).length,
  }));
  const jobCount = recentJobs.length;
  const activeUserCount = (data.users || []).filter((item) => item.status === "active").length;
  const scheduleLabel = !ready
    ? "正在读取"
    : data.schedule?.running
      ? "抓取中"
      : data.schedule?.enabled
        ? "运行中"
        : "已暂停";
  const overviewStats = [
    {
      label: "启用用户",
      value: ready ? `${activeUserCount}` : "—",
      detail: ready ? `共 ${(data.users || []).length} 个账号` : "正在加载用户数据",
      icon: <Users size={20} weight="duotone" />,
      tone: "bg-blue-50 text-blue-700",
    },
    {
      label: "定时任务",
      value: scheduleLabel,
      detail: ready ? (data.schedule?.enabled ? "全局调度已开启" : "全局调度已暂停") : "正在读取调度状态",
      icon: <Clock size={20} weight="duotone" />,
      tone: data.schedule?.enabled ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800",
    },
    {
      label: "站内未读",
      value: ready ? `${unread}` : "—",
      detail: "等待查看的站内通知",
      icon: <Bell size={20} weight="duotone" />,
      tone: "bg-orange-50 text-orange-700",
    },
    {
      label: "邮件已发",
      value: ready ? `${sent}` : "—",
      detail: "已成功送达的邮件通知",
      icon: <EnvelopeSimple size={20} weight="duotone" />,
      tone: "bg-violet-50 text-violet-700",
    },
  ];

  function toggleSelected(ids, id, setter) {
    setter(ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]);
  }

  function toggleVisible(visibleIds, selectedIds, setter, allSelected) {
    setter(allSelected ? selectedIds.filter((id) => !visibleIds.includes(id)) : [...new Set([...selectedIds, ...visibleIds])]);
  }

  async function toggleEmailNotifications(item) {
    const enabled = !item.email_notifications_enabled;
    setEmailToggleUserId(item.id);
    setUserHint("");
    try {
      await apiJson(`/api/admin/users/${item.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email_notifications_enabled: enabled }),
      });
      setUserHint(`已${enabled ? "启用" : "禁用"} ${item.username} 的邮件通知；站内通知不受影响。`);
      await refreshAdmin();
    } catch (error) {
      setUserHint(error.message);
    } finally {
      setEmailToggleUserId(null);
    }
  }

  function showClearNotice(type, text) {
    setUserHint(text);
    setUserNotice({ type, text });
    window.alert(text);
  }

  async function clearUserData(item) {
    if (clearUserDataUserId !== null) return;
    setClearUserDataUserId(item.id);
    setUserHint("");
    setUserNotice(null);
    try {
      const { counts } = await apiJson(`/api/admin/users/${item.id}/data/count`);
      const summary = Object.entries(counts)
        .filter(([, count]) => count > 0)
        .map(([key, count]) => `${USER_ACTIVITY_LABEL[key] || key} ${count} 条`)
        .join("、");
      if (!summary) {
        showClearNotice("info", `${item.username} 当前没有可清理的活动数据。`);
        return;
      }
      if (!window.confirm(
        `确定清空账号 ${item.username} 的活动数据吗？\n\n将删除：${summary}。\n\n账号、个人资料、登录状态、监测主题、抓取计划、通知设置和邮箱配置会保留。此操作不可撤销。`,
      )) return;
      const result = await apiJson(`/api/admin/users/${item.id}/data`, { method: "DELETE" });
      const deleted = Object.entries(result.deleted || {})
        .filter(([, count]) => count > 0)
        .map(([key, count]) => `${USER_ACTIVITY_LABEL[key] || key} ${count} 条`)
        .join("、");
      showClearNotice("success", `清空成功：已删除 ${item.username} 的活动数据${deleted ? `（${deleted}）` : ""}。账号及个人配置已保留。`);
      await refreshAdmin();
    } catch (error) {
      showClearNotice("error", `清空失败：${error.message || "请稍后重试"}`);
    } finally {
      setClearUserDataUserId(null);
    }
  }

  async function deleteSelectedUsers() {
    const ids = selectedUserIds.filter((id) => visibleUserIds.includes(id));
    if (!ids.length) return;
    if (user?.id && ids.some((id) => Number(id) === Number(user.id))) {
      setUserHint("不能删除当前登录的管理员，请取消勾选后再删除。");
      return;
    }
    if (!window.confirm(`确定删除选中的 ${ids.length} 个用户吗？其会话和相关数据会一并删除。`)) return;
    const errors = [];
    for (const id of ids) {
      try {
        await apiJson(`/api/admin/users/${id}`, { method: "DELETE" });
      } catch (error) {
        errors.push(error.message);
      }
    }
    setSelectedUserIds([]);
    setUserHint(errors.length ? errors[0] : `已删除 ${ids.length} 个用户。`);
    await refreshAdmin();
  }

  async function deleteSelectedSessions() {
    const ids = selectedSessionIds.filter((id) => visibleSessionIds.includes(id));
    if (!ids.length) return;
    if (!window.confirm(`确定删除选中的 ${ids.length} 条会话吗？`)) return;
    const errors = [];
    for (const id of ids) {
      try {
        await apiJson(`/api/admin/sessions/${id}`, { method: "DELETE" });
      } catch (error) {
        errors.push(error.message);
      }
    }
    if (selectedSessionId && ids.some((id) => Number(id) === Number(selectedSessionId))) {
      setSelectedSessionId(null);
      setSessionDetail(null);
      setSessionDialog(false);
    }
    setSelectedSessionIds([]);
    setSessionHint(errors.length ? errors[0] : `已删除 ${ids.length} 条会话。`);
    await refreshAdmin();
  }

  const links = [
    { key: "overview", label: "运行概况", icon: <ChartBar size={18} /> },
    { key: "users", label: "用户管理", icon: <Users size={18} /> },
    { key: "sessions", label: "会话管理", icon: <ChatCircle size={18} /> },
    { key: "tasks", label: "任务管理", icon: <Clock size={18} /> },
    { key: "tasks", label: "调度配置", taskTab: "schedule", sub: true, icon: null },
    { key: "tasks", label: "运行记录", taskTab: "jobs", sub: true, icon: null },
    { key: "notices", label: "通知记录", icon: <Bell size={18} /> },
  ].map((item) => ({
    label: item.label,
    href: "/admin",
    icon: item.icon,
    sub: item.sub,
    active: item.taskTab
      ? view === "tasks" && taskTab === item.taskTab
      : view === item.key,
    onClick: (event) => {
      event.preventDefault();
      if (item.taskTab) {
        setTaskTab(item.taskTab);
      } else if (item.key === "tasks") {
        setTaskTab("schedule");
      }
      setView(item.key);
    },
  }));

  return (
    <Shell
      brand="智讯雷达"
      subtitle="管理控制台 · 运行监测"
      links={links}
      footer={
        <div className="relative">
          <a href="/" className="mb-3 flex h-10 items-center justify-center rounded-xl border border-white/15 text-sm text-slate-200 hover:bg-white/10">返回前台</a>
          {menuOpen && (
            <div className="absolute bottom-14 left-0 right-0 rounded-xl border border-slate-200 bg-white p-1 shadow-lg">
              <a href="/" className="flex h-10 items-center rounded-lg px-3 text-sm hover:bg-slate-100">返回前台</a>
              <button
                type="button"
                className="flex h-10 w-full cursor-pointer items-center gap-2 rounded-lg px-3 text-sm hover:bg-slate-100"
                onClick={async () => {
                  await fetch("/api/logout", { method: "POST" });
                  location.href = "/login";
                }}
              >
                <SignOut size={16} /> 退出登录
              </button>
            </div>
          )}
          <button
            type="button"
            aria-expanded={menuOpen}
            className={`flex w-full cursor-pointer items-center gap-3 rounded-xl px-1 py-2 text-left transition-colors duration-150 ${menuOpen ? "bg-white/10" : "hover:bg-white/10"}`}
            onClick={() => setMenuOpen((open) => !open)}
          >
            <Avatar user={user} admin />
            <span>
              <strong className="block text-sm text-white">{user?.display_name || "管理员"}</strong>
              <span className="text-xs text-[#b6c9df]">{user?.username || "admin"}</span>
            </span>
          </button>
        </div>
      }
    >
      {view === "overview" && (
        <section className="mx-auto w-full max-w-[1600px]">
          <PageHead
            title="运行概况"
            description="集中查看用户活跃度、热点监测关注与自动抓取状态。数据每 15 秒自动同步。"
            actions={
              <div className="flex flex-wrap gap-2">
                <button type="button" className={ghostButtonClass} onClick={() => setView("users")}>用户管理 <ArrowRight className="ml-2" size={16} /></button>
                <button type="button" className={ghostButtonClass} onClick={() => { setTaskTab("jobs"); setView("tasks"); }}>抓取记录 <ArrowRight className="ml-2" size={16} /></button>
                <button type="button" className={ghostButtonClass} onClick={() => setView("notices")}>通知记录 <ArrowRight className="ml-2" size={16} /></button>
              </div>
            }
          />
          <article className="mb-4 overflow-hidden rounded-2xl bg-[#102a43] p-5 text-white shadow-sm sm:p-6">
            <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex min-w-0 items-start gap-4">
                <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-white/10 text-blue-200">
                  <Pulse size={24} weight="duotone" aria-hidden="true" />
                </span>
                <div>
                  <p className="text-sm font-medium text-blue-200">自动抓取状态</p>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <h3 className="text-xl font-semibold tracking-tight">{scheduleLabel}</h3>
                    {ready && (
                      <span className={`size-2.5 rounded-full ${data.schedule?.running ? "animate-pulse bg-blue-300" : data.schedule?.enabled ? "bg-emerald-400" : "bg-amber-300"}`} />
                    )}
                  </div>
                  <p className="mt-1 text-sm leading-6 text-blue-100/75">
                    {!ready ? "正在读取调度信息…" : data.schedule?.enabled
                      ? "全局调度已开启，系统将按用户计划持续监测。"
                      : "全局调度已暂停，用户保存的计划不会被删除。"}
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-x-8 gap-y-3 border-t border-white/10 pt-4 sm:grid-cols-3 lg:grid-cols-[minmax(120px,1fr)_minmax(120px,1fr)_minmax(145px,auto)] lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">
                <div>
                  <p className="text-xs text-blue-200/75">下次抓取</p>
                  <p className="mt-1 text-sm font-medium text-white">{data.schedule?.enabled ? data.schedule?.next_run || "待计算" : "已暂停"}</p>
                </div>
                <div>
                  <p className="text-xs text-blue-200/75">上次抓取</p>
                  <p className="mt-1 text-sm font-medium text-white">{data.schedule?.last_run || "尚未执行"}</p>
                </div>
                <button
                  type="button"
                  className="col-span-2 inline-flex min-h-11 min-w-[145px] items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-white/20 px-3 text-sm font-medium text-white transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:col-span-1"
                  onClick={() => { setTaskTab("schedule"); setView("tasks"); }}
                >
                  调度配置 <ArrowRight size={16} aria-hidden="true" />
                </button>
              </div>
            </div>
          </article>
          <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {overviewStats.map((stat) => (
              <article key={stat.label} className="flex min-w-0 items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-600">{stat.label}</p>
                  <p className="mt-2 truncate text-2xl font-semibold tracking-tight text-slate-900">{stat.value}</p>
                  <p className="mt-1 truncate text-xs text-slate-500">{stat.detail}</p>
                </div>
                <span className={`flex size-11 shrink-0 items-center justify-center rounded-xl ${stat.tone}`} aria-hidden="true">{stat.icon}</span>
              </article>
            ))}
          </div>
          <div className="mb-4 grid gap-4 xl:grid-cols-2">
            <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="mb-5 flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-semibold text-slate-900">监测主题关注度</h3>
                  <p className="mt-1 text-sm text-slate-500">按关注用户数排序 · 前 8 个主题</p>
                </div>
                <span className="shrink-0 rounded-full bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-800">{topicUserCounts.size} 个主题</span>
              </div>
              {topicStats.length ? (
                <ol className="space-y-4">
                  {topicStats.map((item, index) => (
                    <li key={item.topic}>
                      <div className="mb-1.5 flex items-center justify-between gap-3 text-sm">
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="w-5 shrink-0 text-xs font-semibold tabular-nums text-slate-400">{String(index + 1).padStart(2, "0")}</span>
                          <span className="truncate font-medium text-slate-700">{item.topic}</span>
                        </span>
                        <span className="shrink-0 text-slate-500">{item.userCount} 位用户</span>
                      </div>
                      <div
                        className="h-2 overflow-hidden rounded-full bg-slate-100"
                        role="progressbar"
                        aria-label={`${item.topic}关注用户占比`}
                        aria-valuemin={0}
                        aria-valuemax={maxTopicUsers}
                        aria-valuenow={item.userCount}
                      >
                        <div className={`h-full rounded-full ${index === 0 ? "bg-orange-500" : "bg-blue-600"}`} style={{ width: `${(item.userCount / maxTopicUsers) * 100}%` }} />
                      </div>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="rounded-xl bg-slate-50 px-4 py-8 text-center text-sm text-slate-500">{ready ? "暂无监测主题数据。" : "正在加载…"}</p>
              )}
            </article>
            <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="mb-5 flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-semibold text-slate-900">抓取任务状态</h3>
                  <p className="mt-1 text-sm text-slate-500">最近任务执行结果分布</p>
                </div>
                <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">{jobCount} 次</span>
              </div>
              <ul className="space-y-5">
                {jobStatusStats.map((item) => {
                  const percentage = jobCount ? Math.round((item.count / jobCount) * 100) : 0;
                  return (
                    <li key={item.status}>
                      <div className="mb-2 flex items-center justify-between gap-3 text-sm">
                        <span className="flex items-center gap-2 font-medium text-slate-700">
                          <span className={`size-2.5 rounded-full ${item.color}`} aria-hidden="true" />
                          {item.label}
                        </span>
                        <span className="shrink-0 tabular-nums text-slate-500">{item.count} 次 <span className="text-slate-400">· {percentage}%</span></span>
                      </div>
                      <div
                        className="h-2.5 overflow-hidden rounded-full bg-slate-100"
                        role="progressbar"
                        aria-label={`${item.label}占比`}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={percentage}
                      >
                        <div className={`h-full rounded-full ${item.color}`} style={{ width: `${percentage}%` }} />
                      </div>
                    </li>
                  );
                })}
              </ul>
              <p className="mt-5 border-t border-slate-100 pt-3 text-xs text-slate-500">数据基于最近最多 40 条抓取记录。</p>
            </article>
          </div>
          <article className="mb-4 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
              <div>
                <h3 className="font-semibold text-slate-900">最近抓取任务</h3>
                <p className="mt-1 text-sm text-slate-500">查看最近的执行结果与监测主题。</p>
              </div>
              <button type="button" className={`${ghostButtonClass} gap-2`} onClick={() => { setTaskTab("jobs"); setView("tasks"); }}>
                全部记录 <ArrowRight size={16} aria-hidden="true" />
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-[720px] w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500">
                  <tr>
                    <th className="px-5 py-3 font-medium">触发方式</th>
                    <th className="px-5 py-3 font-medium">用户</th>
                    <th className="px-5 py-3 font-medium">监测主题</th>
                    <th className="px-5 py-3 font-medium">结果</th>
                    <th className="px-5 py-3 font-medium">时间</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentJobs.slice(0, 5).map((job) => (
                    <tr key={job.id} className="transition-colors hover:bg-slate-50">
                      <td className="px-5 py-3.5 text-slate-700">{TRIGGER_LABEL[job.trigger_type] || job.trigger_type}</td>
                      <td className="px-5 py-3.5 font-medium text-slate-800">{job.display_name || job.username || "未分配用户"}</td>
                      <td className="max-w-64 truncate px-5 py-3.5 text-slate-600" title={job.keywords || "AI"}>{job.keywords || "AI"}</td>
                      <td className="px-5 py-3.5">
                        <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${job.status === "failed" ? "bg-rose-50 text-rose-700" : job.status === "running" ? "bg-blue-50 text-blue-700" : "bg-emerald-50 text-emerald-700"}`}>
                          {JOB_STATUS[job.status] || job.status}
                        </span>
                        <span className="ml-2 whitespace-nowrap text-xs text-slate-500">{job.hotspot_count ?? 0} 条热点</span>
                      </td>
                      <td className="whitespace-nowrap px-5 py-3.5 text-slate-500">{job.started_at || "—"}</td>
                    </tr>
                  ))}
                  {ready && !recentJobs.length && (
                    <tr><td colSpan={5} className="px-5 py-9 text-center text-sm text-slate-500">还没有抓取记录。</td></tr>
                  )}
                  {!ready && (
                    <tr><td colSpan={5} className="px-5 py-9 text-center text-sm text-slate-500">正在加载抓取记录…</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </article>
          <article className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
              <div>
                <h3 className="font-semibold text-slate-900">用户监测主题</h3>
                <p className="mt-1 text-sm text-slate-500">各用户已保存的热点发现分类。</p>
              </div>
              <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">{(data.users || []).length} 位用户</span>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-[720px] w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500">
                  <tr>
                    <th className="px-5 py-3 font-medium">用户</th>
                    <th className="px-5 py-3 font-medium">账号状态</th>
                    <th className="px-5 py-3 font-medium">角色</th>
                    <th className="px-5 py-3 font-medium">主题数</th>
                    <th className="px-5 py-3 font-medium">监测主题</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(data.users || []).map((item) => {
                    const topics = parseList(item.schedule_keywords);
                    return (
                      <tr key={item.id} className="align-top transition-colors hover:bg-slate-50">
                        <td className="px-5 py-3.5">
                          <p className="font-medium text-slate-800">{item.display_name || item.username}</p>
                          <p className="mt-0.5 text-xs text-slate-500">{item.username}</p>
                        </td>
                        <td className="px-5 py-3.5">
                          <span className={`rounded-full px-2.5 py-1 text-xs ${item.status === "active" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>
                            {USER_STATUS[item.status] || item.status}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-slate-600">{ROLE_LABEL[item.role] || item.role}</td>
                        <td className="px-5 py-3.5 text-slate-600">{topics.length}</td>
                        <td className="px-5 py-3.5">
                          {topics.length ? (
                            <div className="flex max-w-3xl flex-wrap gap-1.5">
                              {topics.map((topic) => (
                                <span key={`${item.id}-${topic}`} className="whitespace-nowrap rounded-full bg-blue-50 px-2.5 py-1 text-xs text-blue-800">{topic}</span>
                              ))}
                            </div>
                          ) : (
                            <span className="text-slate-500">未配置</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {ready && !(data.users || []).length && (
                    <tr><td colSpan={5} className="px-5 py-9 text-center text-sm text-slate-500">还没有用户。</td></tr>
                  )}
                  {!ready && (
                    <tr><td colSpan={5} className="px-5 py-9 text-center text-sm text-slate-500">正在加载用户数据…</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </article>
        </section>
      )}

      {view === "users" && (
        <section>
          <PageHead title="用户管理" description="可清空指定用户的活动数据，包括热点、简报、通知和邮件发送记录、会话、跟踪任务、抓取记录和记忆。账号、个人资料、登录状态、监测主题、抓取计划、通知设置和邮箱配置会保留。用户账号支持单独编辑或删除。" />
          <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4 md:flex-row md:items-center md:justify-between">
            <form
              className="flex w-full flex-col gap-2 sm:flex-row sm:items-center md:max-w-xl"
              onSubmit={(event) => {
                event.preventDefault();
                setAppliedUserQuery(userQuery);
                setSelectedUserIds([]);
              }}
            >
              <label className="sr-only" htmlFor="admin-user-search">搜索用户</label>
              <input id="admin-user-search" className={`${inputClass} w-full`} value={userQuery} placeholder="按用户名、显示名、邮箱、角色或状态查询" onChange={(event) => setUserQuery(event.target.value)} />
              <button className={`${buttonClass} shrink-0 whitespace-nowrap`} type="submit">搜索</button>
            </form>
            <div className="flex flex-wrap items-center gap-2">
              <span className="mr-auto text-sm tabular-nums text-slate-600 sm:mr-1">{ready ? `共 ${visibleUsers.length} 位用户` : "正在读取用户…"}</span>
              <button type="button" className={`${ghostButtonClass} shrink-0 whitespace-nowrap`} disabled={!selectedUserIds.some((id) => visibleUserIds.includes(id))} onClick={deleteSelectedUsers}>删除所选</button>
              <button
                type="button"
                className={`${buttonClass} shrink-0 whitespace-nowrap`}
                onClick={() => {
                  setNewUser({ username: "", display_name: "", password: "", role: "user" });
                  setUserHint("");
                  setUserDialog("create");
                }}
              >
                新增
              </button>
            </div>
          </div>
          {userNotice && !userDialog && (
            <p
              className={`mb-3 rounded-xl border px-3 py-2 text-sm ${
                userNotice.type === "success"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : userNotice.type === "error"
                    ? "border-red-200 bg-red-50 text-red-700"
                    : "border-slate-200 bg-slate-50 text-slate-700"
              }`}
              role={userNotice.type === "error" ? "alert" : "status"}
              aria-live="polite"
            >
              {userNotice.text}
            </p>
          )}
          {userHint && !userNotice && !userDialog && <p className="mb-3 text-sm text-slate-500" role="status" aria-live="polite">{userHint}</p>}
          <div className="max-h-[68vh] overflow-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
            <table className="min-w-[1260px] whitespace-nowrap text-left text-sm">
              <caption className="sr-only">用户账号、通知配置和管理操作</caption>
              <thead className="sticky top-0 z-10 bg-slate-50 text-xs text-slate-600 shadow-[0_1px_0_0_rgb(226_232_240)]">
                <tr>
                  <th className="w-10 px-3 py-3.5 font-semibold">
                    <input
                      type="checkbox"
                      className="h-4 w-4 cursor-pointer accent-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
                      aria-label="全选用户"
                      checked={allUsersSelected}
                      ref={(element) => {
                        if (element) element.indeterminate = !allUsersSelected && visibleUserIds.some((id) => selectedUserIds.includes(id));
                      }}
                      onChange={() => toggleVisible(visibleUserIds, selectedUserIds, setSelectedUserIds, allUsersSelected)}
                    />
                  </th>
                  <th className="px-3 py-3.5 font-semibold">编号</th>
                  <th className="px-3 py-3.5 font-semibold">用户名</th>
                  <th className="px-3 py-3.5 font-semibold">显示名</th>
                  <th className="px-3 py-3.5 font-semibold">角色</th>
                  <th className="px-3 py-3.5 font-semibold">状态</th>
                  <th className="px-3 py-3.5 font-semibold">通知状态</th>
                  <th className="px-3 py-3.5 font-semibold">邮件通知</th>
                  <th className="px-3 py-3.5 font-semibold">接收邮箱</th>
                  <th className="px-3 py-3.5 font-semibold">提醒门槛</th>
                  <th className="px-3 py-3.5 font-semibold">会话数</th>
                  <th className="px-3 py-3.5 font-semibold">创建时间</th>
                  <th className="px-3 py-3.5 font-semibold">操作</th>
                </tr>
              </thead>
              <tbody>
                {visibleUsers.map((item) => (
                  <tr key={item.id} className="border-t border-slate-100 transition-colors hover:bg-slate-50/80">
                    <td className="px-3 py-3.5">
                      <input
                        type="checkbox"
                        className="h-4 w-4 cursor-pointer accent-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
                        aria-label={`选择用户 ${item.username}`}
                        checked={selectedUserIds.includes(item.id)}
                        onChange={() => toggleSelected(selectedUserIds, item.id, setSelectedUserIds)}
                      />
                    </td>
                    <td className="px-3 py-3.5 tabular-nums text-slate-500">{item.id}</td>
                    <td className="px-3 py-3.5 font-medium text-slate-900">{item.username}</td>
                    <td className="px-3 py-3.5 text-slate-700">{item.display_name || item.username}</td>
                    <td className="px-3 py-3.5 text-slate-600">{ROLE_LABEL[item.role] || item.role}</td>
                    <td className="px-3 py-3.5">
                      <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${item.status === "active" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-700"}`}>
                        {USER_STATUS[item.status] || item.status}
                      </span>
                    </td>
                    <td className="px-3 py-3.5">
                      <span className={`rounded-full px-2.5 py-1 text-xs ${item.notify_enabled ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>
                        {item.notify_enabled ? "已开启" : "已关闭"}
                      </span>
                    </td>
                    <td className="px-3 py-3.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`rounded-full px-2.5 py-1 text-xs ${item.email_notifications_enabled ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>
                          {item.email_notifications_enabled ? "已开启" : "已禁用"}
                        </span>
                        <button
                          type="button"
                          className={ghostButtonClass}
                          aria-label={`${item.email_notifications_enabled ? "禁用" : "启用"} ${item.username} 的邮件通知`}
                          disabled={emailToggleUserId === item.id}
                          onClick={() => toggleEmailNotifications(item)}
                        >
                          {emailToggleUserId === item.id ? "处理中…" : item.email_notifications_enabled ? "禁用" : "启用"}
                        </button>
                      </div>
                    </td>
                    <td className="max-w-64 whitespace-normal break-all px-3 py-3.5 text-slate-600">{item.notify_email || "未配置"}</td>
                    <td className="px-3 py-3.5 text-slate-600">{IMPORTANCE_LABEL[item.notify_min_importance] || item.notify_min_importance || "-"}</td>
                    <td className="px-3 py-3.5 tabular-nums text-slate-600">{item.session_count || 0}</td>
                    <td className="px-3 py-3.5 text-slate-600">{item.created_at || "-"}</td>
                    <td className="px-3 py-3.5">
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          className={ghostButtonClass}
                          onClick={() => {
                            setEditUser({
                              id: item.id,
                              username: item.username,
                              display_name: item.display_name || "",
                              role: item.role || "user",
                              status: item.status || "active",
                              password: "",
                            });
                            setUserHint("");
                            setUserDialog("edit");
                          }}
                        >
                          编辑
                        </button>
                        <button
                          type="button"
                          className={`${ghostButtonClass} disabled:cursor-not-allowed disabled:opacity-50`}
                          disabled={clearUserDataUserId !== null}
                          onClick={() => clearUserData(item)}
                        >
                          {clearUserDataUserId === item.id ? "清理中…" : "清空数据"}
                        </button>
                        <button
                          type="button"
                          className={ghostButtonClass}
                          onClick={async () => {
                            if (!window.confirm(`确定删除用户 ${item.username} 吗？其会话和相关数据会一并删除。`)) return;
                            try {
                              await apiJson(`/api/admin/users/${item.id}`, { method: "DELETE" });
                              setSelectedUserIds((ids) => ids.filter((id) => id !== item.id));
                              setUserHint("用户已删除。");
                              await refreshAdmin();
                            } catch (error) {
                              setUserHint(error.message);
                            }
                          }}
                        >
                          删除
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {ready && !visibleUsers.length && <p className="px-4 py-6 text-sm text-slate-500">没有匹配的用户。</p>}
            {!ready && <p className="px-4 py-6 text-sm text-slate-500" role="status" aria-live="polite">正在加载用户数据…</p>}
          </div>
          {userDialog && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onClick={() => setUserDialog(null)}>
              <form
                className="max-h-[90vh] w-full max-w-lg overflow-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-xl"
                role="dialog"
                aria-modal="true"
                aria-labelledby="user-dialog-title"
                onClick={(event) => event.stopPropagation()}
                onSubmit={async (event) => {
                  event.preventDefault();
                  try {
                    if (userDialog === "create") {
                      await apiJson("/api/admin/users", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify(newUser),
                      });
                      setNewUser({ username: "", display_name: "", password: "", role: "user" });
                      setUserHint("用户已创建。");
                    } else {
                      const payload = {
                        display_name: editUser.display_name,
                        role: editUser.role,
                        status: editUser.status,
                      };
                      if (editUser.password) payload.password = editUser.password;
                      await apiJson(`/api/admin/users/${editUser.id}`, {
                        method: "PUT",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify(payload),
                      });
                      setUserHint("用户已更新。");
                    }
                    setUserDialog(null);
                    await refreshAdmin();
                  } catch (error) {
                    setUserHint(error.message);
                  }
                }}
              >
                <h3 id="user-dialog-title" className="text-lg font-semibold text-slate-900">{userDialog === "create" ? "新增用户" : "编辑用户"}</h3>
                <div className="mt-4 grid gap-3 md:grid-cols-2">
                  {userDialog === "create" ? (
                    <>
                      <Field label="用户名"><input className={inputClass} value={newUser.username} onChange={(event) => setNewUser({ ...newUser, username: event.target.value })} /></Field>
                      <Field label="显示名"><input className={inputClass} value={newUser.display_name} onChange={(event) => setNewUser({ ...newUser, display_name: event.target.value })} /></Field>
                      <Field label="初始密码"><input className={inputClass} type="password" value={newUser.password} onChange={(event) => setNewUser({ ...newUser, password: event.target.value })} /></Field>
                      <Field label="角色">
                        <select className={inputClass} value={newUser.role} onChange={(event) => setNewUser({ ...newUser, role: event.target.value })}>
                          <option value="user">普通用户</option>
                          <option value="admin">管理员</option>
                        </select>
                      </Field>
                    </>
                  ) : (
                    <>
                      <Field label="用户名"><input className={inputClass} value={editUser.username} readOnly /></Field>
                      <Field label="显示名"><input className={inputClass} value={editUser.display_name} onChange={(event) => setEditUser({ ...editUser, display_name: event.target.value })} /></Field>
                      <Field label="角色">
                        <select className={inputClass} value={editUser.role} onChange={(event) => setEditUser({ ...editUser, role: event.target.value })}>
                          <option value="user">普通用户</option>
                          <option value="admin">管理员</option>
                        </select>
                      </Field>
                      <Field label="状态">
                        <select className={inputClass} value={editUser.status} onChange={(event) => setEditUser({ ...editUser, status: event.target.value })}>
                          <option value="active">启用</option>
                          <option value="disabled">停用</option>
                        </select>
                      </Field>
                      <Field label="新密码"><input className={inputClass} type="password" value={editUser.password} placeholder="不修改请留空" onChange={(event) => setEditUser({ ...editUser, password: event.target.value })} /></Field>
                    </>
                  )}
                </div>
                {userHint && <p className="mt-3 text-sm text-slate-600" role="status" aria-live="polite">{userHint}</p>}
                <div className="mt-4 flex justify-end gap-2">
                  <button type="button" className={ghostButtonClass} onClick={() => setUserDialog(null)}>取消</button>
                  <button className={buttonClass} type="submit">{userDialog === "create" ? "创建" : "保存"}</button>
                </div>
              </form>
            </div>
          )}
        </section>
      )}

      {view === "sessions" && (
        <section>
          <PageHead title="会话管理" description="按用户、类型、状态和主题分类查询会话，可查看详情，也可勾选后统一删除。" />
          <form
            className="mb-4 grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2 xl:grid-cols-5"
            onSubmit={(event) => {
              event.preventDefault();
              setAppliedSessionQuery(sessionQuery);
              setSelectedSessionId(null);
              setSessionDetail(null);
              setSessionDialog(false);
              setSelectedSessionIds([]);
            }}
          >
            <Field label="所属用户">
              <select className={inputClass} value={sessionQuery.user_id} onChange={(event) => setSessionQuery({ ...sessionQuery, user_id: event.target.value })}>
                <option value="">全部用户</option>
                {(data.users || []).map((item) => <option key={item.id} value={item.id}>{item.display_name || item.username}</option>)}
              </select>
            </Field>
            <Field label="类型">
              <select className={inputClass} value={sessionQuery.intent} onChange={(event) => setSessionQuery({ ...sessionQuery, intent: event.target.value })}>
                <option value="">全部类型</option>
                {Object.entries(SESSION_INTENT).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </Field>
            <Field label="状态">
              <select className={inputClass} value={sessionQuery.status} onChange={(event) => setSessionQuery({ ...sessionQuery, status: event.target.value })}>
                <option value="">全部状态</option>
                <option value="done">已完成</option>
                <option value="running">进行中</option>
                <option value="failed">失败</option>
              </select>
            </Field>
            <Field label="主题">
              <select className={inputClass} value={sessionQuery.keyword} onChange={(event) => setSessionQuery({ ...sessionQuery, keyword: event.target.value })}>
                <option value="">全部主题</option>
                {sessionKeywords.map((keyword) => <option key={keyword} value={keyword}>{keyword}</option>)}
              </select>
            </Field>
            <div className="flex items-end"><button className={`${buttonClass} w-full whitespace-nowrap`} type="submit">查询</button></div>
          </form>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <p className="text-sm font-medium tabular-nums text-slate-700" role="status" aria-live="polite">
                {ready ? `当前显示 ${sessions.length} 条会话` : "正在读取会话…"}
              </p>
              {sessionHint && !sessionDialog && <p className="text-sm text-slate-600">{sessionHint}</p>}
            </div>
            <button type="button" className={`${ghostButtonClass} shrink-0 whitespace-nowrap`} disabled={!selectedSessionIds.some((id) => visibleSessionIds.includes(id))} onClick={deleteSelectedSessions}>删除所选</button>
          </div>
          <div className="max-h-[68vh] overflow-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
            <table className="min-w-[1080px] whitespace-nowrap text-left text-sm">
              <caption className="sr-only">会话列表及管理操作</caption>
              <thead className="sticky top-0 z-10 bg-slate-50 text-xs text-slate-600 shadow-[0_1px_0_0_rgb(226_232_240)]">
                <tr>
                  <th className="w-10 px-3 py-3.5 font-semibold">
                    <input
                      type="checkbox"
                      className="h-4 w-4 cursor-pointer accent-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
                      aria-label="全选会话"
                      checked={allSessionsSelected}
                      ref={(element) => {
                        if (element) element.indeterminate = !allSessionsSelected && visibleSessionIds.some((id) => selectedSessionIds.includes(id));
                      }}
                      onChange={() => toggleVisible(visibleSessionIds, selectedSessionIds, setSelectedSessionIds, allSessionsSelected)}
                    />
                  </th>
                  <th className="px-3 py-3.5 font-semibold">编号</th>
                  <th className="px-3 py-3.5 font-semibold">所属用户</th>
                  <th className="px-3 py-3.5 font-semibold">标题</th>
                  <th className="px-3 py-3.5 font-semibold">类型</th>
                  <th className="px-3 py-3.5 font-semibold">主题</th>
                  <th className="px-3 py-3.5 font-semibold">状态</th>
                  <th className="px-3 py-3.5 font-semibold">创建时间</th>
                  <th className="px-3 py-3.5 font-semibold">操作</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((item) => (
                  <tr
                    key={item.id}
                    className={`border-t border-slate-100 transition-colors hover:bg-slate-50/80 ${Number(item.id) === Number(selectedSessionId) ? "bg-blue-50/60" : ""}`}
                  >
                    <td className="px-3 py-3.5">
                      <input
                        type="checkbox"
                        className="h-4 w-4 cursor-pointer accent-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
                        aria-label={`选择会话 ${item.id}`}
                        checked={selectedSessionIds.includes(item.id)}
                        onChange={() => toggleSelected(selectedSessionIds, item.id, setSelectedSessionIds)}
                      />
                    </td>
                    <td className="px-3 py-3.5 tabular-nums text-slate-500">{item.id}</td>
                    <td className="px-3 py-3.5 font-medium text-slate-800">{item.display_name || item.username || "未分配用户"}</td>
                    <td className="max-w-[22rem] truncate px-3 py-3.5 text-slate-700" title={item.user_goal || ""}>{item.user_goal || "—"}</td>
                    <td className="px-3 py-3.5 text-slate-600">{SESSION_INTENT[item.intent] || item.intent || "—"}</td>
                    <td className="px-3 py-3.5 text-slate-600">{item.keyword || "—"}</td>
                    <td className="px-3 py-3.5">
                      <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${item.status === "failed" ? "bg-rose-50 text-rose-700" : item.status === "running" ? "bg-blue-50 text-blue-700" : "bg-emerald-50 text-emerald-700"}`}>
                        {SESSION_STATUS[item.status] || item.status}
                      </span>
                    </td>
                    <td className="px-3 py-3.5 text-slate-600">{item.created_at || "—"}</td>
                    <td className="px-3 py-3.5">
                      <div className="flex flex-nowrap gap-2">
                        <button
                          type="button"
                          className={`${ghostButtonClass} h-9 px-3`}
                          onClick={async () => {
                            try {
                              const detail = await apiJson(`/api/admin/sessions/${item.id}`);
                              setSelectedSessionId(item.id);
                              setSessionDetail(detail);
                              setSessionHint("");
                              setSessionDialog(true);
                            } catch (error) {
                              setSessionHint(error.message);
                            }
                          }}
                        >
                          查看
                        </button>
                        <button
                          type="button"
                          className={`${ghostButtonClass} h-9 px-3`}
                          onClick={async (event) => {
                            event.stopPropagation();
                            if (!window.confirm("确定删除这条会话吗？")) return;
                            try {
                              await apiJson(`/api/admin/sessions/${item.id}`, { method: "DELETE" });
                              setSelectedSessionIds((ids) => ids.filter((id) => id !== item.id));
                              if (Number(selectedSessionId) === Number(item.id)) {
                                setSelectedSessionId(null);
                                setSessionDetail(null);
                                setSessionDialog(false);
                              }
                              setSessionHint("会话已删除。");
                              await refreshAdmin();
                            } catch (error) {
                              setSessionHint(error.message);
                            }
                          }}
                        >
                          删除
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {ready && !sessions.length && <p className="px-4 py-6 text-sm text-slate-500">没有匹配的会话。</p>}
            {!ready && <p className="px-4 py-6 text-sm text-slate-500" role="status" aria-live="polite">正在加载会话数据…</p>}
          </div>
          {sessionDialog && sessionDetail && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
              onClick={() => {
                setSessionDialog(false);
                setSelectedSessionId(null);
                setSessionDetail(null);
              }}
            >
              <article
                className="max-h-[86vh] w-full max-w-3xl overflow-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-xl"
                role="dialog"
                aria-modal="true"
                aria-labelledby="session-dialog-title"
                onClick={(event) => event.stopPropagation()}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 id="session-dialog-title" className="text-lg font-semibold text-slate-900">#{sessionDetail.session?.id} {sessionDetail.session?.keyword || sessionDetail.session?.user_goal}</h3>
                    <p className="mt-2 text-sm text-slate-600">{sessionDetail.session?.user_goal}</p>
                    <p className="mt-1 text-xs text-slate-500">{sessionDetail.session?.display_name || sessionDetail.session?.username} · {SESSION_INTENT[sessionDetail.session?.intent] || sessionDetail.session?.intent || "未分类"} · {SESSION_STATUS[sessionDetail.session?.status] || sessionDetail.session?.status} · {sessionDetail.session?.created_at}</p>
                  </div>
                  <button
                    type="button"
                    className={ghostButtonClass}
                    onClick={() => {
                      setSessionDialog(false);
                      setSelectedSessionId(null);
                      setSessionDetail(null);
                    }}
                  >
                    关闭
                  </button>
                </div>
                {(sessionDetail.reports || [])[0]?.summary && (
                  <section className="mt-4 rounded-xl bg-slate-50 p-4">
                    <h4 className="font-medium">Agent 总述</h4>
                    <p className="mt-2 text-sm leading-6 text-slate-700">{sessionDetail.reports[0].summary}</p>
                  </section>
                )}
                <div className="mt-4 flex flex-col gap-2">
                  {(sessionDetail.hotspots || []).slice(0, 8).map((item, index) => (
                    <div key={`${item.title}-${index}`} className="rounded-xl bg-slate-50 p-3">
                      <strong>{cleanText(item.title)}</strong>
                      {item.summary && <p className="mt-1 text-sm text-slate-600">{cleanText(item.summary)}</p>}
                      <p className="text-xs text-slate-500">{item.source}</p>
                    </div>
                  ))}
                  {!(sessionDetail.hotspots || []).length && !(sessionDetail.reports || []).length && !(sessionDetail.messages || []).length && (
                    <p className="rounded-xl bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">此会话暂无可展示的详细记录。</p>
                  )}
                </div>
                {(sessionDetail.reports || [])[0]?.suggestion && (
                  <section className="mt-4 rounded-xl bg-amber-50 p-4">
                    <h4 className="font-medium">建议</h4>
                    <p className="mt-2 text-sm leading-6 text-slate-700">{sessionDetail.reports[0].suggestion}</p>
                  </section>
                )}
                {!!(sessionDetail.messages || []).length && (
                  <div className="mt-4 flex flex-col gap-2">
                    <h4 className="font-medium">对话记录</h4>
                    {sessionDetail.messages.map((item, index) => (
                      <div key={`${item.role}-${index}`} className="rounded-xl border border-slate-100 p-3 text-sm leading-6">
                        <p className="mb-1 text-xs text-slate-500">{item.role === "user" ? "用户" : "智能体"}</p>
                        {item.content}
                      </div>
                    ))}
                  </div>
                )}
              </article>
            </div>
          )}
        </section>
      )}

      {view === "tasks" && (
        <section>
          {taskTab === "schedule" && (
            <>
              <header className="mb-6">
                <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                  <div>
                    <h2 className="text-2xl font-semibold tracking-tight text-slate-900 md:text-3xl">调度配置</h2>
                    <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">每位用户在前台自行设置抓取频率。管理员可暂停或恢复全局定时任务，并查看系统频率边界。</p>
                  </div>
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center md:pt-1" aria-busy={scheduleRunPending}>
                    {scheduleRunMessage && <p className="text-sm text-slate-600 sm:text-right" role="status" aria-live="polite">{scheduleRunMessage}</p>}
                    <button
                      type="button"
                      className={`${ghostButtonClass} w-full disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto`}
                      disabled={scheduleRunPending}
                      onClick={() => {
                        if (scheduleRunPending) return;
                        setCrawlUserQuery("");
                        setSelectedCrawlUserIds([]);
                        setCrawlPickerOpen(true);
                      }}
                    >
                      {scheduleRunPending ? "抓取中…" : "立即抓取一次"}
                    </button>
                  </div>
                </div>
              </header>
              <div className="grid gap-4 xl:grid-cols-[minmax(0,1.05fr)_minmax(20rem,0.95fr)] xl:items-stretch">
                <div className="space-y-4">
                  <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6" aria-label="调度运行状态">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-sm font-medium text-slate-600">
                          <Pulse size={18} weight="duotone" aria-hidden="true" />
                          <span>运行状态</span>
                        </div>
                        <div className="mt-3 flex flex-wrap items-center gap-3">
                          <h3 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
                            {data.schedule?.running ? "正在抓取" : data.schedule?.enabled ? "全局调度已开启" : "全局调度已暂停"}
                          </h3>
                          <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-sm font-medium ${data.schedule?.running ? "bg-blue-50 text-blue-700" : data.schedule?.enabled ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}>
                            <span className={`size-2 rounded-full ${data.schedule?.running ? "animate-pulse bg-blue-500" : data.schedule?.enabled ? "bg-emerald-500" : "bg-amber-500"}`} aria-hidden="true" />
                            {data.schedule?.running ? "抓取中" : data.schedule?.enabled ? "运行中" : "已暂停"}
                          </span>
                        </div>
                        <p className="mt-2 text-sm leading-6 text-slate-600">
                          {data.schedule?.running
                            ? "系统正在执行抓取任务。"
                            : data.schedule?.enabled
                              ? "系统将按用户已保存的计划持续监测。"
                              : "自动抓取已暂停，用户保存的计划不会被删除。"}
                        </p>
                      </div>
                    </div>
                    <div className="mt-5 grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2">
                      <div className="min-w-0">
                        <p className="text-sm text-slate-500">上次抓取</p>
                        <p className="mt-1 break-words text-sm font-medium leading-6 text-slate-900">{data.schedule?.last_run || "尚未执行"}</p>
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm text-slate-500">下次抓取</p>
                        <p className="mt-1 break-words text-sm font-medium leading-6 text-slate-900">{data.schedule?.enabled ? data.schedule?.next_run || "待计算" : "—"}</p>
                      </div>
                    </div>
                  </section>
                  <BentoGrid className="max-w-none md:auto-rows-auto md:grid-cols-2">
                    <StatCard label="用户定时" value={`${data.schedule?.scheduled_user_count || 0} / ${data.schedule?.user_count || 0} 人`} />
                    <StatCard label="允许间隔" value={`${data.schedule?.min_interval_minutes || 5} 分钟 – ${Math.round((data.schedule?.max_interval_minutes || 10080) / 1440)} 天`} />
                  </BentoGrid>
                </div>
                <form
                  className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
                  onSubmit={async (event) => {
                    event.preventDefault();
                    setScheduleSaving(true);
                    setScheduleHint("正在保存全局调度开关…");
                    try {
                      const saved = await apiJson("/api/schedule", {
                        method: "PUT",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ schedule_enabled: scheduleEnabled }),
                      });
                      setScheduleDirty(false);
                      setScheduleEnabled(Boolean(saved.enabled));
                      setScheduleHint("全局调度开关已保存。");
                      await refreshAdmin();
                    } catch (error) {
                      setScheduleHint(error.message || "保存调度开关失败。");
                    } finally {
                      setScheduleSaving(false);
                    }
                  }}
                >
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <h3 className="font-semibold text-slate-900">全局自动抓取</h3>
                      <p className="mt-1 text-sm leading-6 text-slate-600">控制所有用户已保存的自动抓取计划。</p>
                    </div>
                    <label className="inline-flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-slate-200 px-3 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50">
                      <input className="h-4 w-4 accent-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700" type="checkbox" checked={scheduleEnabled} onChange={(event) => { setScheduleEnabled(event.target.checked); setScheduleDirty(true); }} />
                      启用全局定时抓取
                    </label>
                  </div>
                  <p className="my-4 rounded-xl border border-slate-100 bg-slate-50 p-4 text-sm leading-6 text-slate-700">
                    用户可以分别选择固定间隔或每日执行时间。系统限制固定间隔为 {data.schedule?.min_interval_minutes || 5} 分钟至 {Math.round((data.schedule?.max_interval_minutes || 10080) / 1440)} 天；关闭此开关会暂停所有用户的自动抓取，不影响各自保存的配置。
                  </p>
                  <div className="mt-auto flex flex-col gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center">
                    <button className={`${buttonClass} disabled:cursor-not-allowed disabled:opacity-50`} type="submit" disabled={scheduleSaving}>
                      {scheduleSaving ? "保存中…" : "保存全局开关"}
                    </button>
                    <p className="text-sm text-slate-600" role="status" aria-live="polite">{scheduleHint}</p>
                  </div>
                </form>
              </div>
              {crawlPickerOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onClick={() => setCrawlPickerOpen(false)}>
                  <div
                    className="flex max-h-[80vh] w-full max-w-lg flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-xl"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="crawl-user-picker-title"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <h3 id="crawl-user-picker-title" className="text-lg font-semibold text-slate-900">选择抓取用户</h3>
                    <p className="mt-1 text-sm text-slate-500">可搜索用户名或显示名，支持多选。只会抓取已启用的账号。</p>
                    <input
                      className={`${inputClass} mt-4`}
                      value={crawlUserQuery}
                      placeholder="搜索用户名或显示名"
                      onChange={(event) => setCrawlUserQuery(event.target.value)}
                      autoFocus
                    />
                    <div className="mt-3 min-h-0 flex-1 overflow-auto rounded-xl border border-slate-200">
                      {crawlCandidates.map((item) => {
                        const checked = selectedCrawlUserIds.includes(item.id);
                        return (
                          <label key={item.id} className="flex cursor-pointer items-center gap-3 border-b border-slate-100 px-3 py-3 last:border-b-0 hover:bg-slate-50">
                            <input
                              type="checkbox"
                              className="h-4 w-4 accent-blue-700"
                              checked={checked}
                              onChange={() => {
                                setSelectedCrawlUserIds((ids) => (
                                  checked ? ids.filter((id) => id !== item.id) : [...ids, item.id]
                                ));
                              }}
                            />
                            <span className="min-w-0">
                              <span className="block text-sm font-medium text-slate-900">{item.display_name || item.username}</span>
                              <span className="block text-xs text-slate-500">{item.username}</span>
                            </span>
                          </label>
                        );
                      })}
                      {!crawlCandidates.length && <p className="px-3 py-6 text-sm text-slate-500">没有匹配的启用用户。</p>}
                    </div>
                    <div className="mt-4 flex justify-end gap-2">
                      <button type="button" className={ghostButtonClass} onClick={() => setCrawlPickerOpen(false)}>取消</button>
                      <button type="button" className={buttonClass} disabled={!selectedCrawlUserIds.length} onClick={runSelectedCrawl}>
                        开始抓取{selectedCrawlUserIds.length ? `（${selectedCrawlUserIds.length}）` : ""}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
          {taskTab === "jobs" && (
            <>
              <PageHead title="运行记录" description={`最近最多 ${data.schedule?.jobs?.length || 0} 条定时与手动抓取任务的执行结果。`} />
              <div className="flex flex-col gap-3 rounded-2xl">
                {(data.schedule?.jobs || []).map((job) => (
                  <article key={job.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition-colors hover:border-slate-300 sm:p-5">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-semibold text-slate-900">{TRIGGER_LABEL[job.trigger_type] || job.trigger_type}</h3>
                          <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${job.status === "failed" ? "bg-rose-50 text-rose-700" : job.status === "running" ? "bg-blue-50 text-blue-700" : "bg-emerald-50 text-emerald-700"}`}>
                            {JOB_STATUS[job.status] || job.status}
                          </span>
                        </div>
                        <p className="mt-1 truncate text-sm font-medium text-slate-700">{job.display_name || job.username || "未分配用户"}</p>
                      </div>
                      <time className="shrink-0 text-sm tabular-nums text-slate-500">{job.started_at || "—"}</time>
                    </div>
                    <div className="mt-4 grid gap-2 border-t border-slate-100 pt-3 text-sm sm:grid-cols-2">
                      <p className="text-slate-600"><span className="font-medium text-slate-700">监测主题：</span>{job.keywords || "AI"}</p>
                      <p className="text-slate-600"><span className="font-medium text-slate-700">发现热点：</span><span className="tabular-nums">{job.hotspot_count ?? 0}</span> 条</p>
                    </div>
                    {job.message && <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-sm leading-6 text-slate-700">{job.message}</p>}
                  </article>
                ))}
                {ready && !(data.schedule?.jobs || []).length && (
                  <p className="rounded-2xl border border-slate-200 bg-white px-4 py-10 text-center text-sm text-slate-600">暂无抓取运行记录。</p>
                )}
                {!ready && (
                  <p className="rounded-2xl border border-slate-200 bg-white px-4 py-10 text-center text-sm text-slate-600" role="status" aria-live="polite">正在加载运行记录…</p>
                )}
              </div>
            </>
          )}
        </section>
      )}

      {view === "notices" && (
        <section>
          <PageHead title="通知送达记录" description="按用户、主题、通知渠道、状态和日期筛选最近的站内与邮件通知结果。" />
          <form
            className="mb-4 grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6"
            onSubmit={(event) => event.preventDefault()}
          >
            <label className="flex flex-col gap-2 text-sm font-medium text-slate-700">
              用户
              <select className={inputClass} value={noticeQuery.user_id} onChange={(event) => setNoticeQuery({ ...noticeQuery, user_id: event.target.value })}>
                <option value="">全部用户</option>
                {(data.users || []).map((item) => <option key={item.id} value={item.id}>{item.display_name || item.username}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-2 text-sm font-medium text-slate-700">
              渠道
              <select className={inputClass} value={noticeQuery.channel} onChange={(event) => setNoticeQuery({ ...noticeQuery, channel: event.target.value })}>
                <option value="">全部渠道</option>
                <option value="inbox">站内通知</option>
                <option value="email">邮件通知</option>
              </select>
            </label>
            <label className="flex flex-col gap-2 text-sm font-medium text-slate-700">
              状态
              <select className={inputClass} value={noticeQuery.status} onChange={(event) => setNoticeQuery({ ...noticeQuery, status: event.target.value })}>
                <option value="">全部状态</option>
                <option value="sent">已发送</option>
                <option value="failed">失败</option>
                <option value="skipped">已跳过</option>
                <option value="unread">未读</option>
                <option value="read">已读</option>
              </select>
            </label>
            <label className="flex flex-col gap-2 text-sm font-medium text-slate-700">
              开始日期
              <input className={inputClass} type="date" value={noticeQuery.from} onChange={(event) => setNoticeQuery({ ...noticeQuery, from: event.target.value })} />
            </label>
            <label className="flex flex-col gap-2 text-sm font-medium text-slate-700">
              结束日期
              <input className={inputClass} type="date" value={noticeQuery.to} onChange={(event) => setNoticeQuery({ ...noticeQuery, to: event.target.value })} />
            </label>
            <label className="flex flex-col gap-2 text-sm font-medium text-slate-700">
              主题或关键词
              <input className={inputClass} value={noticeQuery.keyword} onChange={(event) => setNoticeQuery({ ...noticeQuery, keyword: event.target.value })} placeholder="搜索用户、主题或标题" />
            </label>
          </form>
          <p className="mb-2 text-sm tabular-nums text-slate-600" role="status" aria-live="polite">
            {ready ? `最近最多 80 条记录 · 当前显示 ${notifications.length} 条` : "正在读取通知记录…"}
          </p>
          <div className="max-h-[70vh] overflow-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
            {notifications.map((item) => (
              <article key={item.id} className="flex flex-col gap-3 border-b border-slate-100 px-4 py-4 transition-colors hover:bg-slate-50/70 last:border-b-0 sm:px-5 md:flex-row md:items-center md:justify-between">
                <div className="min-w-0">
                  <h3 className="truncate font-medium text-slate-900" title={item.title || ""}>{item.title || "未命名通知"}</h3>
                  <p className="mt-1 text-sm text-slate-600">{item.display_name || item.username} <span aria-hidden="true">·</span> {item.topic || "未标注主题"}</p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2 text-sm">
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-700">{CHANNEL_LABEL[item.channel] || item.channel}</span>
                  <span className={`rounded-full px-2.5 py-1 ${item.status === "failed" ? "bg-rose-50 text-rose-700" : item.status === "sent" || item.status === "read" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}>{STATUS_LABEL[item.status] || item.status}</span>
                  <time className="text-xs tabular-nums text-slate-500">{item.created_at || "—"}</time>
                </div>
              </article>
            ))}
            {ready && !notifications.length && (
              <p className="px-4 py-10 text-center text-sm text-slate-600">没有符合筛选条件的通知记录。</p>
            )}
            {!ready && <p className="px-4 py-10 text-center text-sm text-slate-600" role="status" aria-live="polite">正在加载通知记录…</p>}
          </div>
        </section>
      )}
    </Shell>
  );
}
