import { useEffect, useState } from "react";
import {
  Bell,
  ChartBar,
  Clock,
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

const INTERVALS = [
  [5, "5 分钟", "演示更勤"],
  [15, "15 分钟", "较快更新"],
  [30, "30 分钟", "默认节奏"],
  [60, "1 小时", "低频巡检"],
];

export default function AdminApp() {
  const [view, setView] = useState("overview");
  const [taskTab, setTaskTab] = useState("schedule");
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [data, setData] = useState({ users: [], sessions: [], notifications: [], schedule: {} });
  const [menuOpen, setMenuOpen] = useState(false);
  const [scheduleHours, setScheduleHours] = useState(0);
  const [scheduleMinutes, setScheduleMinutes] = useState(30);
  const scheduleInterval = (Number(scheduleHours) || 0) * 60 + (Number(scheduleMinutes) || 0);
  const [scheduleMode, setScheduleMode] = useState("interval");
  const [scheduleDailyTime, setScheduleDailyTime] = useState("09:00");
  const [scheduleEnabled, setScheduleEnabled] = useState(false);
  const [scheduleSaving, setScheduleSaving] = useState(false);
  const [scheduleDirty, setScheduleDirty] = useState(false);
  const [scheduleHint, setScheduleHint] = useState("");
  const [userHint, setUserHint] = useState("");
  const [emailToggleUserId, setEmailToggleUserId] = useState(null);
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
      const interval = Number(next.schedule?.interval_minutes || 30);
      setScheduleHours(Math.floor(interval / 60));
      setScheduleMinutes(interval % 60);
      setScheduleMode(next.schedule?.mode || "interval");
      setScheduleDailyTime(next.schedule?.daily_time || "09:00");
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

  const sessionKeywords = [...new Set((data.sessions || []).map((item) => item.keyword).filter(Boolean))].sort();
  const sessions = (data.sessions || []).filter((item) => {
    if (appliedSessionQuery.user_id && String(item.user_id) !== String(appliedSessionQuery.user_id)) return false;
    if (appliedSessionQuery.intent && String(item.intent || "") !== appliedSessionQuery.intent) return false;
    if (appliedSessionQuery.status && item.status !== appliedSessionQuery.status) return false;
    if (appliedSessionQuery.keyword && (item.keyword || "") !== appliedSessionQuery.keyword) return false;
    return true;
  });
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
  const latest = (data.schedule?.jobs || [])[0];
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
      mark="管"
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
        <section>
          <PageHead
            title="运行概况"
            description="查看用户规模、监测主题分布、抓取运行和通知发送情况。"
            actions={
              <div className="flex flex-wrap gap-2">
                <button type="button" className={ghostButtonClass} onClick={() => { setTaskTab("jobs"); setView("tasks"); }}>查看抓取记录</button>
                <button type="button" className={ghostButtonClass} onClick={() => setView("notices")}>查看通知记录</button>
              </div>
            }
          />
          <BentoGrid className="mb-4 max-w-none md:auto-rows-auto md:grid-cols-4">
            <StatCard label="启用用户" value={ready ? `${(data.users || []).filter((item) => item.status === "active").length} 人` : "加载中"} />
            <StatCard label="定时状态" value={ready ? (data.schedule?.running ? "抓取中" : data.schedule?.enabled ? "运行中" : "已暂停") : "加载中"} />
            <StatCard label="站内未读" value={ready ? `${unread} 条` : "加载中"} />
            <StatCard label="邮件已发" value={ready ? `${sent} 条` : "加载中"} />
          </BentoGrid>
          <div className="mb-4 grid gap-4 xl:grid-cols-2">
            <article className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="mb-4 flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-medium text-slate-900">监测主题关注度</h3>
                  <p className="mt-1 text-sm text-slate-500">按关注用户数排序 · 前 8 个主题</p>
                </div>
                <span className="whitespace-nowrap text-sm text-slate-500">{topicUserCounts.size} 个主题</span>
              </div>
              {topicStats.length ? (
                <ol className="space-y-4">
                  {topicStats.map((item) => (
                    <li key={item.topic}>
                      <div className="mb-1 flex items-center justify-between gap-3 text-sm">
                        <span className="truncate font-medium text-slate-700">{item.topic}</span>
                        <span className="whitespace-nowrap text-slate-500">{item.userCount} 位用户</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-blue-600"
                          style={{ width: `${(item.userCount / maxTopicUsers) * 100}%` }}
                        />
                      </div>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="py-6 text-center text-sm text-slate-500">{ready ? "暂无监测主题数据。" : "正在加载…"}</p>
              )}
            </article>
            <article className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="mb-4 flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-medium text-slate-900">抓取任务状态</h3>
                  <p className="mt-1 text-sm text-slate-500">最近任务执行结果分布</p>
                </div>
                <span className="whitespace-nowrap text-sm text-slate-500">{jobCount} 次</span>
              </div>
              <ul className="space-y-4">
                {jobStatusStats.map((item) => {
                  const percentage = jobCount ? Math.round((item.count / jobCount) * 100) : 0;
                  return (
                    <li key={item.status}>
                      <div className="mb-1 flex items-center justify-between gap-3 text-sm">
                        <span className="flex items-center gap-2 text-slate-700">
                          <span className={`h-2.5 w-2.5 rounded-full ${item.color}`} />
                          {item.label}
                        </span>
                        <span className="whitespace-nowrap text-slate-500">{item.count} 次 · {percentage}%</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className={`h-full rounded-full ${item.color}`}
                          style={{ width: `${percentage}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
              <p className="mt-4 text-xs text-slate-500">数据基于最近最多 40 条抓取记录。</p>
            </article>
          </div>
          <article className="mb-4 rounded-2xl border border-slate-200 bg-white p-4">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div>
                <h3 className="font-medium text-slate-900">最近一次抓取</h3>
                <p className="mt-1 text-sm text-slate-500">最近任务的运行时间、触发方式和结果。</p>
              </div>
              {latest && (
                <span className={`shrink-0 rounded-full px-3 py-1 text-sm ${latest.status === "failed" ? "bg-rose-50 text-rose-700" : latest.status === "running" ? "bg-blue-50 text-blue-700" : "bg-emerald-50 text-emerald-700"}`}>
                  {JOB_STATUS[latest.status] || latest.status}
                </span>
              )}
            </div>
            <p className="text-sm leading-6 text-slate-600">
              {!ready ? "正在加载…" : latest ? `${TRIGGER_LABEL[latest.trigger_type] || latest.trigger_type} · ${latest.started_at || ""} · ${latest.message || ""}` : "还没有抓取记录。"}
            </p>
          </article>
          <article className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div>
                <h3 className="font-medium text-slate-900">用户监测主题</h3>
                <p className="mt-1 text-sm text-slate-500">各用户已保存的热点发现分类。</p>
              </div>
              <span className="whitespace-nowrap text-sm text-slate-500">{(data.users || []).length} 位用户</span>
            </div>
            <div className="overflow-x-auto rounded-xl border border-slate-100">
              <table className="min-w-[720px] w-full text-left text-sm">
                <thead className="bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-3 py-3 font-medium">用户</th>
                    <th className="px-3 py-3 font-medium">账号状态</th>
                    <th className="px-3 py-3 font-medium">角色</th>
                    <th className="px-3 py-3 font-medium">主题数</th>
                    <th className="px-3 py-3 font-medium">监测主题</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(data.users || []).map((item) => {
                    const topics = parseList(item.schedule_keywords);
                    return (
                      <tr key={item.id} className="align-top">
                        <td className="px-3 py-3">
                          <p className="font-medium text-slate-800">{item.display_name || item.username}</p>
                          <p className="mt-0.5 text-xs text-slate-500">{item.username}</p>
                        </td>
                        <td className="px-3 py-3">
                          <span className={`rounded-full px-2.5 py-1 text-xs ${item.status === "active" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>
                            {USER_STATUS[item.status] || item.status}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-slate-600">{ROLE_LABEL[item.role] || item.role}</td>
                        <td className="px-3 py-3 text-slate-600">{topics.length}</td>
                        <td className="px-3 py-3">
                          {topics.length ? (
                            <div className="flex max-w-2xl flex-wrap gap-1.5">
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
                    <tr><td colSpan={5} className="px-3 py-8 text-center text-slate-500">还没有用户。</td></tr>
                  )}
                  {!ready && (
                    <tr><td colSpan={5} className="px-3 py-8 text-center text-slate-500">正在加载用户数据…</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </article>
        </section>
      )}

      {view === "users" && (
        <section>
          <PageHead title="用户管理" description="在表格中查看账号和通知偏好，可通过弹窗新增或编辑用户，也可勾选后统一删除。" />
          <div className="mb-3 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <form
              className="flex w-full flex-col gap-2 sm:flex-row sm:items-center md:max-w-xl"
              onSubmit={(event) => {
                event.preventDefault();
                setAppliedUserQuery(userQuery);
                setSelectedUserIds([]);
              }}
            >
              <input className={`${inputClass} w-full`} value={userQuery} placeholder="按用户名、显示名、邮箱、角色或状态查询" onChange={(event) => setUserQuery(event.target.value)} />
              <button className={`${buttonClass} shrink-0 whitespace-nowrap`} type="submit">搜索</button>
            </form>
            <div className="flex gap-2">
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
          {userHint && !userDialog && <p className="mb-3 text-sm text-slate-500">{userHint}</p>}
          <div className="max-h-[62vh] overflow-auto rounded-2xl border border-slate-200 bg-white">
            <table className="min-w-full whitespace-nowrap text-left text-sm">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="w-10 px-3 py-3 font-medium">
                    <input
                      type="checkbox"
                      className="h-4 w-4 cursor-pointer accent-blue-700"
                      aria-label="全选用户"
                      checked={allUsersSelected}
                      ref={(element) => {
                        if (element) element.indeterminate = !allUsersSelected && visibleUserIds.some((id) => selectedUserIds.includes(id));
                      }}
                      onChange={() => toggleVisible(visibleUserIds, selectedUserIds, setSelectedUserIds, allUsersSelected)}
                    />
                  </th>
                  <th className="px-3 py-3 font-medium">编号</th>
                  <th className="px-3 py-3 font-medium">用户名</th>
                  <th className="px-3 py-3 font-medium">显示名</th>
                  <th className="px-3 py-3 font-medium">角色</th>
                  <th className="px-3 py-3 font-medium">状态</th>
                  <th className="px-3 py-3 font-medium">通知状态</th>
                  <th className="px-3 py-3 font-medium">邮件通知</th>
                  <th className="px-3 py-3 font-medium">接收邮箱</th>
                  <th className="px-3 py-3 font-medium">提醒门槛</th>
                  <th className="px-3 py-3 font-medium">会话数</th>
                  <th className="px-3 py-3 font-medium">创建时间</th>
                  <th className="px-3 py-3 font-medium">操作</th>
                </tr>
              </thead>
              <tbody>
                {visibleUsers.map((item) => (
                  <tr key={item.id} className="border-t border-slate-100">
                    <td className="px-3 py-3">
                      <input
                        type="checkbox"
                        className="h-4 w-4 cursor-pointer accent-blue-700"
                        aria-label={`选择用户 ${item.username}`}
                        checked={selectedUserIds.includes(item.id)}
                        onChange={() => toggleSelected(selectedUserIds, item.id, setSelectedUserIds)}
                      />
                    </td>
                    <td className="px-3 py-3">{item.id}</td>
                    <td className="px-3 py-3">{item.username}</td>
                    <td className="px-3 py-3">{item.display_name || item.username}</td>
                    <td className="px-3 py-3">{ROLE_LABEL[item.role] || item.role}</td>
                    <td className="px-3 py-3">{USER_STATUS[item.status] || item.status}</td>
                    <td className="px-3 py-3">
                      <span className={`rounded-full px-2.5 py-1 text-xs ${item.notify_enabled ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>
                        {item.notify_enabled ? "已开启" : "已关闭"}
                      </span>
                    </td>
                    <td className="px-3 py-3">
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
                    <td className="max-w-64 whitespace-normal break-all px-3 py-3 text-slate-600">{item.notify_email || "未配置"}</td>
                    <td className="px-3 py-3">{IMPORTANCE_LABEL[item.notify_min_importance] || item.notify_min_importance || "-"}</td>
                    <td className="px-3 py-3">{item.session_count || 0}</td>
                    <td className="px-3 py-3">{item.created_at || "-"}</td>
                    <td className="px-3 py-3">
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
          </div>
          {userDialog && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onClick={() => setUserDialog(null)}>
              <form
                className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-xl"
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
                <h3 className="text-lg font-semibold text-slate-900">{userDialog === "create" ? "新增用户" : "编辑用户"}</h3>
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
                {userHint && <p className="mt-3 text-sm text-slate-500">{userHint}</p>}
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
            className="mb-4 grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 md:grid-cols-5"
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
          <div className="mb-3 flex items-center justify-between gap-3">
            {sessionHint && !sessionDialog ? <p className="text-sm text-slate-500">{sessionHint}</p> : <span />}
            <button type="button" className={`${ghostButtonClass} shrink-0 whitespace-nowrap`} disabled={!selectedSessionIds.some((id) => visibleSessionIds.includes(id))} onClick={deleteSelectedSessions}>删除所选</button>
          </div>
          <div className="max-h-[68vh] overflow-auto rounded-2xl border border-slate-200 bg-white">
            <table className="min-w-full whitespace-nowrap text-left text-sm">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="w-10 px-3 py-3 font-medium">
                    <input
                      type="checkbox"
                      className="h-4 w-4 cursor-pointer accent-blue-700"
                      aria-label="全选会话"
                      checked={allSessionsSelected}
                      ref={(element) => {
                        if (element) element.indeterminate = !allSessionsSelected && visibleSessionIds.some((id) => selectedSessionIds.includes(id));
                      }}
                      onChange={() => toggleVisible(visibleSessionIds, selectedSessionIds, setSelectedSessionIds, allSessionsSelected)}
                    />
                  </th>
                  <th className="px-3 py-3 font-medium">编号</th>
                  <th className="px-3 py-3 font-medium">所属用户</th>
                  <th className="px-3 py-3 font-medium">标题</th>
                  <th className="px-3 py-3 font-medium">类型</th>
                  <th className="px-3 py-3 font-medium">主题</th>
                  <th className="px-3 py-3 font-medium">状态</th>
                  <th className="px-3 py-3 font-medium">创建时间</th>
                  <th className="px-3 py-3 font-medium">操作</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((item) => (
                  <tr
                    key={item.id}
                    className={`border-t border-slate-100 ${Number(item.id) === Number(selectedSessionId) ? "bg-slate-50" : ""}`}
                  >
                    <td className="px-3 py-3">
                      <input
                        type="checkbox"
                        className="h-4 w-4 cursor-pointer accent-blue-700"
                        aria-label={`选择会话 ${item.id}`}
                        checked={selectedSessionIds.includes(item.id)}
                        onChange={() => toggleSelected(selectedSessionIds, item.id, setSelectedSessionIds)}
                      />
                    </td>
                    <td className="px-3 py-3">{item.id}</td>
                    <td className="px-3 py-3">{item.display_name || item.username || "未分配用户"}</td>
                    <td className="px-3 py-3">{item.user_goal}</td>
                    <td className="px-3 py-3">{SESSION_INTENT[item.intent] || item.intent || "-"}</td>
                    <td className="px-3 py-3">{item.keyword || "-"}</td>
                    <td className="px-3 py-3">{SESSION_STATUS[item.status] || item.status}</td>
                    <td className="px-3 py-3">{item.created_at || "-"}</td>
                    <td className="px-3 py-3">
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
                onClick={(event) => event.stopPropagation()}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-semibold">#{sessionDetail.session?.id} {sessionDetail.session?.keyword || sessionDetail.session?.user_goal}</h3>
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
              <PageHead
                title="调度配置"
                description="可按固定间隔运行，或设置每天的执行时间。每日时间使用服务器本地时间；每个用户的监测主题单独设置。"
                actions={<button type="button" className={ghostButtonClass} onClick={async () => {
                  setScheduleHint("正在为各用户抓取热点…");
                  try {
                    const result = await apiJson("/api/schedule/run", { method: "POST" });
                    setScheduleHint(result.message || "抓取完成。");
                    await refreshAdmin();
                  } catch (error) {
                    setScheduleHint(error.message);
                  }
                }}>立即抓取一次</button>}
              />
              <BentoGrid className="mb-4 max-w-none md:auto-rows-auto md:grid-cols-4">
                <StatCard label="定时状态" value={data.schedule?.running ? "抓取中" : data.schedule?.enabled ? "运行中" : "已暂停"} />
                <StatCard
                  label={data.schedule?.mode === "daily" ? "每日时间" : "抓取间隔"}
                  value={data.schedule?.mode === "daily" ? (data.schedule?.daily_time || scheduleDailyTime) : `${data.schedule?.interval_minutes || scheduleInterval} 分钟`}
                />
                <StatCard label="上次抓取" value={data.schedule?.last_run || "尚未执行"} />
                <StatCard label="下次抓取" value={data.schedule?.enabled ? data.schedule?.next_run || "待计算" : "—"} />
              </BentoGrid>
              <form
                className="rounded-2xl border border-slate-200 bg-white p-5"
                onSubmit={async (event) => {
                  event.preventDefault();
                  const validIntervalParts = scheduleHours !== ""
                    && scheduleMinutes !== ""
                    && Number.isInteger(Number(scheduleHours))
                    && Number.isInteger(Number(scheduleMinutes))
                    && Number(scheduleHours) >= 0
                    && Number(scheduleHours) <= 168
                    && Number(scheduleMinutes) >= 0
                    && Number(scheduleMinutes) <= 59;
                  if (scheduleMode === "interval" && (!validIntervalParts || scheduleInterval < 5 || scheduleInterval > 10080)) {
                    setScheduleHint("请填写有效的小时和分钟，总间隔需在 5 分钟到 7 天之间。");
                    return;
                  }
                  setScheduleSaving(true);
                  setScheduleHint("正在保存定时配置…");
                  try {
                    const payload = {
                      schedule_enabled: scheduleEnabled,
                      schedule_mode: scheduleMode,
                      schedule_interval_minutes: scheduleMode === "interval" ? Number(scheduleInterval) : undefined,
                      schedule_daily_time: scheduleMode === "daily" ? scheduleDailyTime : undefined,
                    };
                    const saved = await apiJson("/api/schedule", {
                      method: "PUT",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify(payload),
                    });
                    setScheduleDirty(false);
                    setScheduleEnabled(Boolean(saved.enabled));
                    setScheduleMode(saved.mode || "interval");
                    const interval = Number(saved.interval_minutes || 30);
                    setScheduleHours(Math.floor(interval / 60));
                    setScheduleMinutes(interval % 60);
                    setScheduleDailyTime(saved.daily_time || "09:00");
                    setScheduleHint("定时配置已保存。");
                    await refreshAdmin();
                  } catch (error) {
                    setScheduleHint(error.message || "保存定时配置失败。");
                  } finally {
                    setScheduleSaving(false);
                  }
                }}
              >
                <label className="mb-4 flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={scheduleEnabled} onChange={(event) => { setScheduleEnabled(event.target.checked); setScheduleDirty(true); }} />
                  启用定时抓取
                </label>
                <fieldset className="mb-4">
                  <legend className="mb-2 text-sm font-medium text-slate-700">运行方式</legend>
                  <div className="grid gap-3 md:grid-cols-2">
                    {[
                      ["interval", "固定间隔", "按照指定分钟数重复抓取"],
                      ["daily", "每日定时", "每天在指定时刻抓取一次"],
                    ].map(([mode, title, description]) => (
                      <label key={mode} className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-4 ${scheduleMode === mode ? "border-blue-400 bg-blue-50" : "border-slate-200"}`}>
                        <input
                          type="radio"
                          name="schedule-mode"
                          value={mode}
                          checked={scheduleMode === mode}
                          onChange={() => { setScheduleMode(mode); setScheduleDirty(true); }}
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
                  <div className="mb-4">
                    <div className="mb-3 grid gap-3 md:grid-cols-4">
                      {INTERVALS.map(([minutes, title, desc]) => (
                        <button
                          key={minutes}
                          type="button"
                          className={`cursor-pointer rounded-2xl border p-4 text-left ${scheduleInterval === minutes ? "border-blue-400 bg-blue-50" : "border-slate-200"}`}
                          onClick={() => {
                            setScheduleHours(Math.floor(minutes / 60));
                            setScheduleMinutes(minutes % 60);
                            setScheduleDirty(true);
                          }}
                        >
                          <strong className="block">{title}</strong>
                          <span className="text-sm text-slate-500">{desc}</span>
                        </button>
                      ))}
                    </div>
                    <fieldset>
                      <legend className="mb-2 text-sm font-medium text-slate-700">自定义间隔</legend>
                      <div className="grid max-w-xl gap-3 sm:grid-cols-2">
                        <label htmlFor="schedule-interval-hours" className="text-sm text-slate-600">
                          小时
                          <input
                            id="schedule-interval-hours"
                            className={`${inputClass} mt-1`}
                            type="number"
                            min="0"
                            max="168"
                            step="1"
                            required
                            value={scheduleHours}
                            aria-describedby="schedule-interval-hint"
                            onChange={(event) => { setScheduleHours(event.target.value === "" ? "" : Number(event.target.value)); setScheduleDirty(true); }}
                          />
                        </label>
                        <label htmlFor="schedule-interval-minutes" className="text-sm text-slate-600">
                          分钟
                          <input
                            id="schedule-interval-minutes"
                            className={`${inputClass} mt-1`}
                            type="number"
                            min="0"
                            max="59"
                            step="1"
                            required
                            value={scheduleMinutes}
                            aria-describedby="schedule-interval-hint"
                            onChange={(event) => { setScheduleMinutes(event.target.value === "" ? "" : Number(event.target.value)); setScheduleDirty(true); }}
                          />
                        </label>
                      </div>
                      <p id="schedule-interval-hint" className="mt-1 text-sm text-slate-500">总间隔需在 5 分钟到 7 天之间，例如 1 小时 30 分钟。</p>
                    </fieldset>
                  </div>
                ) : (
                  <div className="mb-4 max-w-xs">
                    <label htmlFor="schedule-daily-time" className="mb-1 block text-sm font-medium text-slate-700">每天运行时间</label>
                    <input
                      id="schedule-daily-time"
                      className={inputClass}
                      type="time"
                      step="60"
                      required
                      value={scheduleDailyTime}
                      onChange={(event) => { setScheduleDailyTime(event.target.value); setScheduleDirty(true); }}
                    />
                    <p className="mt-1 text-sm text-slate-500">按服务器本地时间每天执行一次。</p>
                  </div>
                )}
                <button className={`${buttonClass} disabled:cursor-not-allowed disabled:opacity-50`} type="submit" disabled={scheduleSaving}>
                  {scheduleSaving ? "保存中…" : "保存定时配置"}
                </button>
                <p className="mt-3 text-sm text-slate-500">{scheduleHint}</p>
              </form>
            </>
          )}
          {taskTab === "jobs" && (
            <>
              <PageHead title="运行记录" description={`最近最多 ${data.schedule?.jobs?.length || 0} 条定时与手动抓取任务的执行结果。`} />
              <div className="flex max-h-[70vh] flex-col gap-3 overflow-auto">
                {(data.schedule?.jobs || []).map((job) => (
                  <article key={job.id} className="rounded-2xl border border-slate-200 bg-white p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <strong>{TRIGGER_LABEL[job.trigger_type] || job.trigger_type} · {JOB_STATUS[job.status] || job.status}</strong>
                      <span className="text-sm text-slate-500">{job.started_at}</span>
                    </div>
                    <p className="mt-1 text-sm text-slate-500">{job.display_name || job.username || "未分配用户"}</p>
                    <p className="text-sm text-slate-600">主题：{job.keywords || "AI"} · 热点 {job.hotspot_count ?? 0} 条</p>
                    <p className="text-sm text-slate-600">{job.message}</p>
                  </article>
                ))}
                {ready && !(data.schedule?.jobs || []).length && (
                  <p className="rounded-2xl border border-slate-200 bg-white px-4 py-8 text-center text-sm text-slate-500">暂无抓取运行记录。</p>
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
            className="mb-4 grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-2 xl:grid-cols-6"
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
          <p className="mb-2 text-sm text-slate-500">显示最近最多 80 条记录中的 {notifications.length} 条。</p>
          <div className="max-h-[70vh] overflow-auto rounded-2xl border border-slate-200 bg-white">
            {notifications.map((item) => (
              <div key={item.id} className="flex flex-col gap-2 border-b border-slate-100 px-4 py-3 last:border-b-0 md:flex-row md:items-center md:justify-between">
                <div className="min-w-0">
                  <strong className="block truncate">{item.title}</strong>
                  <p className="text-sm text-slate-500">{item.display_name || item.username} · {item.topic || "未标注主题"}</p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2 text-sm">
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-700">{CHANNEL_LABEL[item.channel] || item.channel}</span>
                  <span className={`rounded-full px-2.5 py-1 ${item.status === "failed" ? "bg-rose-50 text-rose-700" : item.status === "sent" || item.status === "read" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}>{STATUS_LABEL[item.status] || item.status}</span>
                  <time className="text-xs text-slate-500">{item.created_at}</time>
                </div>
              </div>
            ))}
            {ready && !notifications.length && (
              <p className="px-4 py-8 text-center text-sm text-slate-500">没有符合筛选条件的通知记录。</p>
            )}
          </div>
        </section>
      )}
    </Shell>
  );
}
