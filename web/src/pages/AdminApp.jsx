import { useEffect, useState } from "react";
import {
  Bell,
  ChartBar,
  Clock,
  Envelope,
  ListBullets,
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
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [data, setData] = useState({ users: [], sessions: [], notifications: [], settings: {}, schedule: {} });
  const [menuOpen, setMenuOpen] = useState(false);
  const [scheduleInterval, setScheduleInterval] = useState(30);
  const [scheduleEnabled, setScheduleEnabled] = useState(false);
  const [scheduleDirty, setScheduleDirty] = useState(false);
  const [scheduleHint, setScheduleHint] = useState("");
  const [settings, setSettings] = useState({});
  const [settingsHint, setSettingsHint] = useState("");
  const [userHint, setUserHint] = useState("");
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
  const [sessionDialog, setSessionDialog] = useState(false);
  const [selectedUserIds, setSelectedUserIds] = useState([]);
  const [selectedSessionIds, setSelectedSessionIds] = useState([]);

  async function refreshAdmin(syncForm = true) {
    const next = await apiJson("/api/admin/overview");
    setData(next);
    if (syncForm && !scheduleDirty) {
      setScheduleInterval(Number(next.schedule?.interval_minutes || 30));
      setScheduleEnabled(Boolean(next.schedule?.enabled));
    }
    setSettings(next.settings || {});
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
      if (view === "overview" || view === "schedule") refreshAdmin(false).catch(() => {});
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
    const text = `${item.username} ${item.display_name || ""} ${item.role} ${item.status} ${ROLE_LABEL[item.role] || ""} ${USER_STATUS[item.status] || ""}`.toLowerCase();
    return text.includes(appliedUserQuery.trim().toLowerCase());
  });
  const visibleUserIds = visibleUsers.map((item) => item.id);
  const visibleSessionIds = sessions.map((item) => item.id);
  const allUsersSelected = visibleUserIds.length > 0 && visibleUserIds.every((id) => selectedUserIds.includes(id));
  const allSessionsSelected = visibleSessionIds.length > 0 && visibleSessionIds.every((id) => selectedSessionIds.includes(id));
  const unread = (data.notifications || []).filter((item) => item.channel === "inbox" && item.status === "unread").length;
  const sent = (data.notifications || []).filter((item) => item.channel === "email" && item.status === "sent").length;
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
    ["overview", "运行概况", <ChartBar size={18} />],
    ["users", "用户管理", <Users size={18} />],
    ["sessions", "会话管理", <ChatCircle size={18} />],
    ["schedule", "定时抓取", <Clock size={18} />],
    ["settings", "通知配置", <Envelope size={18} />],
    ["jobs", "抓取记录", <ListBullets size={18} />],
    ["notices", "通知记录", <Bell size={18} />],
  ].map(([key, label, icon]) => ({
    label,
    href: "/admin",
    icon,
    active: view === key,
    onClick: (event) => {
      event.preventDefault();
      setView(key);
    },
  }));

  return (
    <Shell
      admin
      brand="后台管理"
      subtitle="用户 · 会话 · 抓取 · 通知"
      mark="管"
      links={links}
      footer={
        <div className="relative">
          <a href="/" className="mb-3 flex h-10 items-center justify-center rounded-xl border border-slate-200 text-sm text-slate-700 hover:bg-slate-100">返回前台</a>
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
          <button type="button" className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-1 py-2 text-left hover:bg-slate-100" onClick={() => setMenuOpen((open) => !open)}>
            <Avatar user={user} admin />
            <span>
              <strong className="block text-sm">{user?.display_name || "管理员"}</strong>
              <span className="text-xs text-slate-500">{user?.username || "admin"}</span>
            </span>
          </button>
        </div>
      }
    >
      {view === "overview" && (
        <section>
          <PageHead title="运行概况" description="查看用户规模、监测主题分布、抓取运行和通知发送情况。" />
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
          <PageHead title="用户管理" description="在表格中查看用户，可通过弹窗新增或编辑，也可勾选后统一删除。" />
          <div className="mb-3 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <form
              className="flex w-full flex-col gap-2 sm:flex-row sm:items-center md:max-w-xl"
              onSubmit={(event) => {
                event.preventDefault();
                setAppliedUserQuery(userQuery);
                setSelectedUserIds([]);
              }}
            >
              <input className={`${inputClass} w-full`} value={userQuery} placeholder="按用户名、显示名、角色或状态查询" onChange={(event) => setUserQuery(event.target.value)} />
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

      {view === "schedule" && (
        <section>
          <PageHead
            title="定时抓取"
            description="配置全局抓取开关和间隔。每个用户的监测主题在前台监测任务或个人信息中单独设置。"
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
            <StatCard label="抓取间隔" value={`${data.schedule?.interval_minutes || scheduleInterval} 分钟`} />
            <StatCard label="上次抓取" value={data.schedule?.last_run || "尚未执行"} />
            <StatCard label="下次抓取" value={data.schedule?.enabled ? data.schedule?.next_run || "待计算" : "—"} />
          </BentoGrid>
          <form
            className="rounded-2xl border border-slate-200 bg-white p-5"
            onSubmit={async (event) => {
              event.preventDefault();
              const saved = await apiJson("/api/schedule", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ schedule_enabled: scheduleEnabled, schedule_interval_minutes: scheduleInterval }),
              });
              setScheduleDirty(false);
              setScheduleEnabled(Boolean(saved.enabled));
              setScheduleInterval(Number(saved.interval_minutes || 30));
              setScheduleHint("定时配置已保存。");
              await refreshAdmin();
            }}
          >
            <label className="mb-4 flex items-center gap-2 text-sm">
              <input type="checkbox" checked={scheduleEnabled} onChange={(event) => { setScheduleEnabled(event.target.checked); setScheduleDirty(true); }} />
              启用定时抓取
            </label>
            <div className="mb-4 grid gap-3 md:grid-cols-4">
              {INTERVALS.map(([minutes, title, desc]) => (
                <button
                  key={minutes}
                  type="button"
                  className={`cursor-pointer rounded-2xl border p-4 text-left ${scheduleInterval === minutes ? "border-blue-400 bg-blue-50" : "border-slate-200"}`}
                  onClick={() => { setScheduleInterval(minutes); setScheduleDirty(true); }}
                >
                  <strong className="block">{title}</strong>
                  <span className="text-sm text-slate-500">{desc}</span>
                </button>
              ))}
            </div>
            <button className={buttonClass} type="submit">保存定时配置</button>
            <p className="mt-3 text-sm text-slate-500">{scheduleHint}</p>
          </form>
        </section>
      )}

      {view === "settings" && (
        <section>
          <PageHead title="通知配置" description="这里配置全局 SMTP。每个用户的接收邮箱和提醒门槛在各自账号中设置。" />
          <form
            className="grid max-w-2xl gap-4 rounded-2xl border border-slate-200 bg-white p-5"
            onSubmit={async (event) => {
              event.preventDefault();
              const saved = await apiJson("/api/settings", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  notify_email: settings.notify_email || "",
                  smtp_host: settings.smtp_host || "",
                  smtp_port: Number(settings.smtp_port || 465),
                  smtp_user: settings.smtp_user || "",
                  smtp_password: settings.smtp_password || "",
                  smtp_from: settings.smtp_from || "",
                  smtp_ssl: Boolean(settings.smtp_ssl),
                }),
              });
              setSettings({ ...saved, smtp_password: "" });
              setSettingsHint("配置已保存。");
            }}
          >
            {[
              ["notify_email", "测试接收邮箱", "email"],
              ["smtp_host", "SMTP 服务器", "text"],
              ["smtp_port", "SMTP 端口", "number"],
              ["smtp_user", "SMTP 账号", "text"],
              ["smtp_password", "SMTP 授权码", "password"],
              ["smtp_from", "发件人", "text"],
            ].map(([key, label, type]) => (
              <Field key={key} label={label}>
                <input
                  className={inputClass}
                  type={type}
                  value={settings[key] || ""}
                  placeholder={key === "smtp_password" ? (settings.smtp_password_set ? "已保存，留空则不修改" : "SMTP 授权码") : ""}
                  onChange={(event) => setSettings({ ...settings, [key]: event.target.value })}
                />
              </Field>
            ))}
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={Boolean(settings.smtp_ssl)} onChange={(event) => setSettings({ ...settings, smtp_ssl: event.target.checked })} />
              使用 SSL
            </label>
            <div className="flex gap-2">
              <button className={buttonClass} type="submit">保存配置</button>
              <button type="button" className={ghostButtonClass} onClick={async () => {
                setSettingsHint("正在发送测试邮件…");
                const result = await apiJson("/api/settings/test-email", { method: "POST" });
                setSettingsHint(result.message);
              }}>发送测试邮件</button>
            </div>
            <p className="text-sm text-slate-500">{settingsHint}</p>
          </form>
        </section>
      )}

      {view === "jobs" && (
        <section>
          <PageHead title="抓取记录" description="查看定时执行和手动执行的结果。" />
          <div className="flex max-h-[70vh] flex-col gap-3 overflow-auto">
            {(data.schedule?.jobs || []).map((job) => (
              <article key={job.id} className="rounded-2xl border border-slate-200 bg-white p-4">
                <strong>{TRIGGER_LABEL[job.trigger_type] || job.trigger_type} · {JOB_STATUS[job.status] || job.status}</strong>
                <p className="text-sm text-slate-500">{job.display_name || job.username || "未分配用户"} · {job.started_at}</p>
                <p className="text-sm text-slate-600">主题：{job.keywords || "AI"} · 热点 {job.hotspot_count ?? 0} 条</p>
                <p className="text-sm text-slate-600">{job.message}</p>
              </article>
            ))}
          </div>
        </section>
      )}

      {view === "notices" && (
        <section>
          <PageHead title="通知记录" description="查看站内通知和邮件发送状态。" />
          <div className="max-h-[70vh] overflow-auto rounded-2xl border border-slate-200 bg-white">
            {(data.notifications || []).map((item) => (
              <div key={item.id} className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 last:border-b-0">
                <div>
                  <strong>{item.title}</strong>
                  <p className="text-sm text-slate-500">{item.display_name || item.username} · {item.topic || "未标注主题"} · {item.created_at}</p>
                </div>
                <span className="text-xs text-slate-600">{CHANNEL_LABEL[item.channel] || item.channel} · {STATUS_LABEL[item.status] || item.status}</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </Shell>
  );
}
