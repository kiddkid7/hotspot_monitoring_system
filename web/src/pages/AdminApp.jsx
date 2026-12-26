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
import { apiFetch, apiJson } from "@/lib/api";
import {
  CHANNEL_LABEL,
  JOB_STATUS,
  ROLE_LABEL,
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
  const [selectedUserId, setSelectedUserId] = useState("");
  const [selectedSessionId, setSelectedSessionId] = useState(null);
  const [sessionDetail, setSessionDetail] = useState(null);

  async function refreshAdmin(syncForm = true) {
    const next = await apiJson("/api/admin/overview");
    setData(next);
    if (syncForm && !scheduleDirty) {
      setScheduleInterval(Number(next.schedule?.interval_minutes || 30));
      setScheduleEnabled(Boolean(next.schedule?.enabled));
    }
    setSettings(next.settings || {});
    if (selectedSessionId) {
      setSessionDetail(await apiJson(`/api/sessions/${selectedSessionId}`));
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

  const sessions = selectedUserId
    ? (data.sessions || []).filter((item) => String(item.user_id) === String(selectedUserId))
    : data.sessions || [];
  const unread = (data.notifications || []).filter((item) => item.channel === "inbox" && item.status === "unread").length;
  const sent = (data.notifications || []).filter((item) => item.channel === "email" && item.status === "sent").length;
  const latest = (data.schedule?.jobs || [])[0];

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
          <PageHead title="运行概况" description="查看用户数量、定时抓取和通知发送的当前状态。" />
          <BentoGrid className="mb-4 max-w-none md:auto-rows-auto md:grid-cols-4">
            <StatCard label="启用用户" value={ready ? `${(data.users || []).filter((item) => item.status === "active").length} 人` : "加载中"} />
            <StatCard label="定时状态" value={ready ? (data.schedule?.running ? "抓取中" : data.schedule?.enabled ? "运行中" : "已暂停") : "加载中"} />
            <StatCard label="站内未读" value={ready ? `${unread} 条` : "加载中"} />
            <StatCard label="邮件已发" value={ready ? `${sent} 条` : "加载中"} />
          </BentoGrid>
          <div className="grid gap-4 md:grid-cols-2">
            <article className="rounded-2xl border border-slate-200 bg-white p-4">
              <h3 className="mb-3 font-medium">用户监测主题</h3>
              <div className="flex flex-col gap-3">
                {(data.users || []).map((item) => (
                  <div key={item.id}>
                    <p className="mb-2 text-sm font-medium text-slate-700">{item.display_name || item.username}</p>
                    <div className="flex flex-wrap gap-2">
                      {parseList(item.schedule_keywords).map((topic) => (
                        <span key={`${item.id}-${topic}`} className="whitespace-nowrap rounded-full bg-slate-100 px-3 py-1 text-sm">{topic}</span>
                      ))}
                      {!parseList(item.schedule_keywords).length && <span className="text-sm text-slate-500">未配置</span>}
                    </div>
                  </div>
                ))}
                {ready && !(data.users || []).length && <p className="text-sm text-slate-500">还没有用户。</p>}
              </div>
            </article>
            <article className="rounded-2xl border border-slate-200 bg-white p-4">
              <h3 className="mb-3 font-medium">最近一次抓取</h3>
              <p className="text-sm leading-6 text-slate-600">
                {!ready ? "正在加载…" : latest ? `${TRIGGER_LABEL[latest.trigger_type] || latest.trigger_type} · ${JOB_STATUS[latest.status] || latest.status} · ${latest.started_at || ""} · ${latest.message || ""}` : "还没有抓取记录。"}
              </p>
            </article>
          </div>
        </section>
      )}

      {view === "users" && (
        <section>
          <PageHead title="用户管理" description="每个用户有独立的监测主题、通知配置和会话数据。" />
          <form
            className="mb-4 grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 md:grid-cols-2"
            onSubmit={async (event) => {
              event.preventDefault();
              try {
                await apiJson("/api/admin/users", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify(newUser),
                });
                setNewUser({ username: "", display_name: "", password: "", role: "user" });
                setUserHint("用户已创建。");
                await refreshAdmin();
              } catch (error) {
                setUserHint(error.message);
              }
            }}
          >
            <Field label="用户名"><input className={inputClass} value={newUser.username} onChange={(event) => setNewUser({ ...newUser, username: event.target.value })} /></Field>
            <Field label="显示名"><input className={inputClass} value={newUser.display_name} onChange={(event) => setNewUser({ ...newUser, display_name: event.target.value })} /></Field>
            <Field label="初始密码"><input className={inputClass} type="password" value={newUser.password} onChange={(event) => setNewUser({ ...newUser, password: event.target.value })} /></Field>
            <Field label="角色">
              <select className={inputClass} value={newUser.role} onChange={(event) => setNewUser({ ...newUser, role: event.target.value })}>
                <option value="user">普通用户</option>
                <option value="admin">管理员</option>
              </select>
            </Field>
            <button className={buttonClass} type="submit">新增用户</button>
            <p className="text-sm text-slate-500">{userHint}</p>
          </form>
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
            {(data.users || []).map((item) => (
              <div key={item.id} className="flex flex-col gap-2 border-b border-slate-100 px-4 py-3 last:border-b-0 md:flex-row md:items-center md:justify-between">
                <div>
                  <strong>{item.display_name || item.username}</strong>
                  <p className="text-sm text-slate-500">{item.username} · {ROLE_LABEL[item.role] || item.role} · 会话 {item.session_count || 0} 条</p>
                  <p className="text-sm text-slate-500">主题：{item.schedule_keywords || "未配置"} · 邮箱：{item.notify_email || "未填写"}</p>
                </div>
                <button
                  type="button"
                  className={ghostButtonClass}
                  onClick={async () => {
                    await apiFetch(`/api/admin/users/${item.id}`, {
                      method: "PUT",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ status: item.status === "active" ? "disabled" : "active" }),
                    });
                    await refreshAdmin();
                  }}
                >
                  {item.status === "active" ? "停用" : "启用"} · {USER_STATUS[item.status] || item.status}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {view === "sessions" && (
        <section>
          <PageHead
            title="会话管理"
            description="按用户查看智能体对话和定时抓取产生的会话。"
            actions={
              <select className={inputClass} value={selectedUserId} onChange={(event) => { setSelectedUserId(event.target.value); setSelectedSessionId(null); setSessionDetail(null); }}>
                <option value="">全部用户</option>
                {(data.users || []).map((item) => <option key={item.id} value={item.id}>{item.display_name || item.username}</option>)}
              </select>
            }
          />
          <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
            <div className="max-h-[70vh] overflow-auto rounded-2xl border border-slate-200 bg-white">
              {sessions.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`block w-full cursor-pointer border-b border-slate-100 px-4 py-3 text-left last:border-b-0 ${Number(item.id) === Number(selectedSessionId) ? "bg-slate-100" : ""}`}
                  onClick={async () => {
                    setSelectedSessionId(item.id);
                    setSessionDetail(await apiJson(`/api/sessions/${item.id}`));
                  }}
                >
                  <strong className="block truncate">#{item.id} {item.keyword || item.user_goal}</strong>
                  <p className="text-xs text-slate-500">{item.display_name || item.username} · {SESSION_STATUS[item.status] || item.status}</p>
                </button>
              ))}
              {ready && !sessions.length && <p className="px-4 py-6 text-sm text-slate-500">还没有会话。</p>}
            </div>
            <article className="max-h-[70vh] overflow-auto rounded-2xl border border-slate-200 bg-white p-5">
              {sessionDetail ? (
                <>
                  <h3 className="text-lg font-semibold">#{sessionDetail.session?.id} {sessionDetail.session?.keyword || sessionDetail.session?.user_goal}</h3>
                  <p className="mt-2 text-sm text-slate-600">{sessionDetail.session?.user_goal}</p>
                  <p className="mt-1 text-xs text-slate-500">{sessionDetail.session?.display_name || sessionDetail.session?.username} · {SESSION_STATUS[sessionDetail.session?.status] || sessionDetail.session?.status} · {sessionDetail.session?.created_at}</p>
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
                </>
              ) : <p className="text-sm text-slate-500">选择左侧会话后，可查看该用户的热点结果。</p>}
            </article>
          </div>
        </section>
      )}

      {view === "schedule" && (
        <section>
          <PageHead
            title="定时抓取"
            description="配置全局抓取开关和间隔。每个用户的监测主题在用户管理或前台监测任务中单独设置。"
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
