const state = {
  scheduleInterval: 30,
  scheduleDirty: false,
  selectedUserId: "",
  selectedIntent: "",
  selectedStatus: "",
  selectedKeyword: "",
  selectedSessionId: null,
  sessions: [],
  users: [],
  userQuery: "",
  userDialogMode: "create",
  editingUserId: null,
};

const TRIGGER_LABEL = { schedule: "定时执行", manual: "手动执行" };
const JOB_STATUS = { running: "执行中", done: "已完成", failed: "失败" };
const STATUS_LABEL = { unread: "未读", read: "已读", sent: "已发送", skipped: "未发送", failed: "发送失败" };
const CHANNEL_LABEL = { inbox: "站内通知", email: "邮件通知" };
const ROLE_LABEL = { admin: "管理员", user: "普通用户" };
const USER_STATUS = { active: "启用", disabled: "停用" };
const SESSION_STATUS = { running: "进行中", done: "已完成", failed: "失败" };
const SESSION_INTENT = { chat: "闲聊", discover: "检索", track: "跟踪", followup: "追问", schedule: "定时抓取" };

const $ = (id) => document.getElementById(id);

function escapeHtml(text) {
  return String(text ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

async function apiFetch(url, options) {
  const response = await fetch(url, options);
  if (response.status === 401) {
    location.href = "/login";
    throw new Error("请先登录");
  }
  if (response.status === 403) {
    location.href = "/";
    throw new Error("需要管理员权限");
  }
  return response;
}

function switchView(name) {
  document.querySelectorAll(".view").forEach((el) => el.classList.remove("active"));
  document.querySelectorAll(".nav-btn").forEach((el) => el.classList.toggle("active", el.dataset.view === name));
  $(`view-${name}`).classList.add("active");
}

function parseKeywords(raw) {
  return String(raw || "")
    .replaceAll("，", ",")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function renderStats(el, items) {
  el.innerHTML = items
    .map((item) => `<div class="stat"><span class="meta">${escapeHtml(item.label)}</span><strong>${escapeHtml(item.value)}</strong></div>`)
    .join("");
}

function renderScheduleForm() {
  document.querySelectorAll(".interval-card").forEach((card) => {
    card.classList.toggle("active", Number(card.dataset.minutes) === state.scheduleInterval);
  });
}

function renderJobs(jobs) {
  $("jobTimeline").innerHTML = jobs.length
    ? jobs
        .map((job) => {
          const statusClass = job.status === "done" ? "ok" : job.status === "failed" ? "fail" : "warn";
          const owner = job.display_name || job.username || "未分配用户";
          return `
            <article class="timeline-item">
              <div class="timeline-dot ${statusClass}"></div>
              <div>
                <strong>${escapeHtml(TRIGGER_LABEL[job.trigger_type] || job.trigger_type)} · ${escapeHtml(JOB_STATUS[job.status] || job.status)}</strong>
                <p class="meta">${escapeHtml(owner)} · ${escapeHtml(job.started_at || "")}${job.finished_at ? " → " + escapeHtml(job.finished_at) : ""}</p>
                <p class="meta">主题：${escapeHtml(job.keywords || "AI")} · 热点 ${job.hotspot_count ?? 0} 条</p>
                <p class="meta">${escapeHtml(job.message || "")}</p>
              </div>
              <span class="badge ${statusClass}">${escapeHtml(JOB_STATUS[job.status] || job.status)}</span>
            </article>`;
        })
        .join("")
    : `<div class="empty">还没有抓取记录。保存配置后可点“立即抓取一次”。</div>`;
}

function renderSchedule(schedule, { syncForm = true } = {}) {
  const data = schedule || {};
  if (syncForm && !state.scheduleDirty) {
    state.scheduleInterval = Number(data.interval_minutes || 30);
    $("scheduleEnabled").checked = Boolean(data.enabled);
    renderScheduleForm();
  }

  const statusText = data.running
    ? "正在为各用户抓取热点…"
    : data.enabled
      ? `已启用，下次抓取时间：${data.next_run || "待计算"}`
      : "定时抓取已暂停";
  $("scheduleStatusText").textContent = statusText;
  renderStats($("scheduleStats"), [
    { label: "定时状态", value: data.running ? "抓取中" : data.enabled ? "运行中" : "已暂停" },
    { label: "抓取间隔", value: `${data.interval_minutes || state.scheduleInterval} 分钟` },
    { label: "上次抓取", value: data.last_run || "尚未执行" },
    { label: "下次抓取", value: data.enabled ? data.next_run || "待计算" : "—" },
  ]);
  renderJobs(data.jobs || []);
}

function fillSettings(settings) {
  $("notifyEmail").value = settings.notify_email || "";
  $("smtpHost").value = settings.smtp_host || "";
  $("smtpPort").value = settings.smtp_port || 465;
  $("smtpUser").value = settings.smtp_user || "";
  $("smtpPassword").value = "";
  $("smtpPassword").placeholder = settings.smtp_password_set ? "已保存，留空则不修改" : "SMTP 授权码";
  $("smtpFrom").value = settings.smtp_from || "";
  $("smtpSsl").checked = Boolean(settings.smtp_ssl);
}

function renderOverview(data) {
  const schedule = data.schedule || {};
  const notifications = data.notifications || [];
  const users = data.users || [];
  const unread = notifications.filter((item) => item.channel === "inbox" && item.status === "unread").length;
  const sent = notifications.filter((item) => item.channel === "email" && item.status === "sent").length;
  renderStats($("adminStats"), [
    { label: "启用用户", value: `${users.filter((item) => item.status === "active").length} 人` },
    { label: "定时状态", value: schedule.running ? "抓取中" : schedule.enabled ? "运行中" : "已暂停" },
    { label: "站内未读", value: `${unread} 条` },
    { label: "邮件已发", value: `${sent} 条` },
  ]);
  $("topicPills").innerHTML = users.length
    ? users
        .map((user) => `<span>${escapeHtml(user.display_name || user.username)}：${escapeHtml(user.schedule_keywords || "未配置")}</span>`)
        .join("")
    : `<span>尚未配置用户</span>`;
  const latest = (schedule.jobs || [])[0];
  $("latestJob").innerHTML = latest
    ? `${escapeHtml(TRIGGER_LABEL[latest.trigger_type] || latest.trigger_type)} · ${escapeHtml(JOB_STATUS[latest.status] || latest.status)}<br>${escapeHtml(latest.started_at || "")}<br>${escapeHtml(latest.message || "")}`
    : "还没有抓取记录。";
}

function renderNoticeTable(notifications) {
  $("noticeTable").innerHTML = notifications.length
    ? notifications
        .map((item) => {
          const statusClass = item.status === "sent" || item.status === "unread" || item.status === "read" ? "ok" : item.status === "failed" ? "fail" : "warn";
          const owner = item.display_name || item.username || "未分配用户";
          return `
            <div class="row notice-row">
              <div>
                <strong>${escapeHtml(item.title)}</strong>
                <div class="meta">${escapeHtml(owner)} · ${escapeHtml(item.topic || "未标注主题")} · ${escapeHtml(item.created_at || "")}</div>
              </div>
              <span class="badge ${statusClass}">${escapeHtml(CHANNEL_LABEL[item.channel] || item.channel)} · ${escapeHtml(STATUS_LABEL[item.status] || item.status)}</span>
            </div>`;
        })
        .join("")
    : `<div class="row meta">还没有通知记录。</div>`;
}

function filteredUsers(users) {
  const query = state.userQuery.trim().toLowerCase();
  if (!query) return users;
  return users.filter((user) => {
    const text = `${user.username} ${user.display_name || ""} ${user.role} ${user.status} ${ROLE_LABEL[user.role] || ""} ${USER_STATUS[user.status] || ""}`.toLowerCase();
    return text.includes(query);
  });
}

function openUserDialog(mode, user) {
  state.userDialogMode = mode;
  state.editingUserId = user?.id || null;
  $("userDialogTitle").textContent = mode === "create" ? "新增用户" : "编辑用户";
  $("saveUserDialogBtn").textContent = mode === "create" ? "创建" : "保存";
  $("userCreateFields").classList.toggle("hidden", mode !== "create");
  $("userEditFields").classList.toggle("hidden", mode !== "edit");
  $("userDialogHint").textContent = "";
  if (mode === "create") {
    $("newUsername").value = "";
    $("newDisplayName").value = "";
    $("newPassword").value = "";
    $("newRole").value = "user";
  } else if (user) {
    $("editUsername").value = user.username || "";
    $("editDisplayName").value = user.display_name || "";
    $("editRole").value = user.role || "user";
    $("editStatus").value = user.status || "active";
    $("editPassword").value = "";
  }
  $("userDialog").classList.remove("hidden");
}

function closeUserDialog() {
  $("userDialog").classList.add("hidden");
}

function renderUsers(users) {
  state.users = users;
  const visible = filteredUsers(users);
  $("userTable").innerHTML = visible.length
    ? `
      <table class="admin-table">
        <thead>
          <tr>
            <th>编号</th>
            <th>用户名</th>
            <th>显示名</th>
            <th>角色</th>
            <th>状态</th>
            <th>会话数</th>
            <th>创建时间</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          ${visible
            .map((user) => `
              <tr>
                <td>${user.id}</td>
                <td>${escapeHtml(user.username)}</td>
                <td>${escapeHtml(user.display_name || user.username)}</td>
                <td>${escapeHtml(ROLE_LABEL[user.role] || user.role)}</td>
                <td>${escapeHtml(USER_STATUS[user.status] || user.status)}</td>
                <td>${user.session_count || 0}</td>
                <td>${escapeHtml(user.created_at || "-")}</td>
                <td>
                  <div class="row-actions">
                    <button type="button" class="ghost edit-user" data-id="${user.id}">编辑</button>
                    <button type="button" class="ghost delete-user" data-id="${user.id}" data-username="${escapeHtml(user.username)}">删除</button>
                  </div>
                </td>
              </tr>`)
            .join("")}
        </tbody>
      </table>`
    : `<div class="row meta">没有匹配的用户。</div>`;
}

function fillSessionFilter(users, sessions) {
  const options = users.map((user) => `<option value="${user.id}">${escapeHtml(user.display_name || user.username)}</option>`).join("");
  $("sessionUserFilter").innerHTML = `<option value="">全部用户</option>` + options;
  $("sessionUserFilter").value = state.selectedUserId;
  $("sessionIntentFilter").value = state.selectedIntent;
  $("sessionStatusFilter").value = state.selectedStatus;
  const keywords = [...new Set((sessions || []).map((item) => item.keyword).filter(Boolean))].sort();
  $("sessionKeywordFilter").innerHTML = `<option value="">全部主题</option>` + keywords.map((keyword) => `<option value="${escapeHtml(keyword)}">${escapeHtml(keyword)}</option>`).join("");
  $("sessionKeywordFilter").value = state.selectedKeyword;
}

function filteredSessions(sessions) {
  return sessions.filter((item) => {
    if (state.selectedUserId && String(item.user_id) !== String(state.selectedUserId)) return false;
    if (state.selectedIntent && String(item.intent || "") !== state.selectedIntent) return false;
    if (state.selectedStatus && item.status !== state.selectedStatus) return false;
    if (state.selectedKeyword && (item.keyword || "") !== state.selectedKeyword) return false;
    return true;
  });
}

function openSessionDialog() {
  $("sessionDialog").classList.remove("hidden");
}

function closeSessionDialog() {
  $("sessionDialog").classList.add("hidden");
  state.selectedSessionId = null;
  renderAdminSessionDetail(null);
}

function renderAdminSessions(sessions) {
  $("adminSessionList").innerHTML = sessions.length
    ? `
      <table class="admin-table">
        <thead>
          <tr>
            <th>编号</th>
            <th>所属用户</th>
            <th>标题</th>
            <th>类型</th>
            <th>主题</th>
            <th>状态</th>
            <th>创建时间</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          ${sessions
            .map((item) => {
              const owner = item.display_name || item.username || "未分配用户";
              return `
                <tr class="session-admin-item" data-id="${item.id}">
                  <td>${item.id}</td>
                  <td>${escapeHtml(owner)}</td>
                  <td>${escapeHtml(item.user_goal || "")}</td>
                  <td>${escapeHtml(SESSION_INTENT[item.intent] || item.intent || "-")}</td>
                  <td>${escapeHtml(item.keyword || "-")}</td>
                  <td>${escapeHtml(SESSION_STATUS[item.status] || item.status || "")}</td>
                  <td>${escapeHtml(item.created_at || "-")}</td>
                  <td>
                    <div class="row-actions">
                      <button type="button" class="ghost view-session" data-id="${item.id}">查看</button>
                      <button type="button" class="ghost delete-session" data-id="${item.id}">删除</button>
                    </div>
                  </td>
                </tr>`;
            })
            .join("")}
        </tbody>
      </table>`
    : `<div class="row meta">没有匹配的会话。</div>`;
}

function renderAdminSessionDetail(detail) {
  if (!detail) {
    $("adminSessionDetail").innerHTML = "";
    return;
  }
  const session = detail.session || {};
  const report = (detail.reports || [])[0] || {};
  const hotspots = detail.hotspots || [];
  const isSchedule = session.intent === "schedule";
  $("adminSessionDetail").innerHTML = `
    <article class="paper">
      <p class="paper-kicker">${escapeHtml(session.display_name || session.username || "用户会话")}</p>
      <h3>#${session.id} ${escapeHtml(session.keyword || session.user_goal || "会话")}</h3>
      <p class="paper-byline">${escapeHtml(session.created_at || "")} · ${escapeHtml(SESSION_INTENT[session.intent] || session.intent || "未分类")} · ${escapeHtml(SESSION_STATUS[session.status] || session.status || "")} · ${hotspots.length} 条热点</p>
      <section class="paper-summary">
        <h4>用户目标</h4>
        <p>${escapeHtml(session.user_goal || "")}</p>
      </section>
      ${
        isSchedule
          ? `<section class="paper-summary">
        <h4>简报总述</h4>
        <p>${escapeHtml(report.summary || "暂无总述。")}</p>
      </section>`
          : ""
      }
      <div class="mini-list">
        ${
          hotspots.length
            ? hotspots
                .slice(0, 8)
                .map((item) => `<article class="mini-item"><strong>${escapeHtml(item.title || "")}</strong><p class="meta">${escapeHtml(item.source || "")}</p></article>`)
                .join("")
            : `<p class="meta">该会话暂无热点。</p>`
        }
      </div>
      ${
        isSchedule
          ? `<section class="paper-suggestion">
        <h4>建议</h4>
        <p>${escapeHtml(report.suggestion || "暂无建议。")}</p>
      </section>`
          : ""
      }
    </article>`;
}

async function refreshAdmin() {
  const data = await apiFetch("/api/admin/overview").then((r) => r.json());
  renderOverview(data);
  fillSettings(data.settings || {});
  renderSchedule(data.schedule || {}, { syncForm: !state.scheduleDirty });
  renderNoticeTable(data.notifications || []);
  renderUsers(data.users || []);
  state.sessions = data.sessions || [];
  fillSessionFilter(data.users || [], state.sessions);
  renderAdminSessions(filteredSessions(state.sessions));
  if (state.selectedSessionId && !$("sessionDialog").classList.contains("hidden")) {
    const detail = await apiFetch(`/api/admin/sessions/${state.selectedSessionId}`).then((r) => r.json());
    renderAdminSessionDetail(detail);
  }
}

document.querySelectorAll(".nav-btn").forEach((btn) => {
  btn.addEventListener("click", () => switchView(btn.dataset.view));
});

$("settingsForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const payload = {
    notify_email: $("notifyEmail").value.trim(),
    smtp_host: $("smtpHost").value.trim(),
    smtp_port: Number($("smtpPort").value || 465),
    smtp_user: $("smtpUser").value.trim(),
    smtp_password: $("smtpPassword").value,
    smtp_from: $("smtpFrom").value.trim(),
    smtp_ssl: $("smtpSsl").checked,
  };
  const saved = await apiFetch("/api/settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }).then((r) => r.json());
  fillSettings(saved);
  $("settingsHint").textContent = "配置已保存。";
});

$("testEmailBtn").addEventListener("click", async () => {
  $("settingsHint").textContent = "正在发送测试邮件…";
  const result = await apiFetch("/api/settings/test-email", { method: "POST" }).then((r) => r.json());
  $("settingsHint").textContent = result.message;
  await refreshAdmin();
});

$("scheduleEnabled").addEventListener("change", () => {
  state.scheduleDirty = true;
});

$("intervalCards").addEventListener("click", (event) => {
  const card = event.target.closest(".interval-card");
  if (!card) return;
  state.scheduleInterval = Number(card.dataset.minutes);
  state.scheduleDirty = true;
  document.querySelectorAll(".interval-card").forEach((item) => {
    item.classList.toggle("active", item === card);
  });
});

$("scheduleForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const saved = await apiFetch("/api/schedule", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      schedule_enabled: $("scheduleEnabled").checked,
      schedule_interval_minutes: state.scheduleInterval,
    }),
  }).then((r) => r.json());
  state.scheduleDirty = false;
  renderSchedule(saved);
  $("scheduleHint").textContent = "定时配置已保存。";
  await refreshAdmin();
});

$("runScheduleBtn").addEventListener("click", async () => {
  $("runScheduleBtn").disabled = true;
  $("scheduleHint").textContent = "正在为各用户抓取热点…";
  try {
    const result = await apiFetch("/api/schedule/run", { method: "POST" }).then(async (response) => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || data.message || "抓取失败");
      return data;
    });
    $("scheduleHint").textContent = result.message || "抓取完成。";
    renderSchedule(result.schedule || {});
    await refreshAdmin();
  } catch (error) {
    $("scheduleHint").textContent = error.message;
  } finally {
    $("runScheduleBtn").disabled = false;
  }
});

$("openCreateUserBtn").addEventListener("click", () => openUserDialog("create"));
$("closeUserDialogBtn").addEventListener("click", closeUserDialog);
$("userDialog").addEventListener("click", (event) => {
  if (event.target === $("userDialog")) closeUserDialog();
});
$("userSearchForm").addEventListener("submit", (event) => {
  event.preventDefault();
  state.userQuery = $("userQuery").value;
  renderUsers(state.users);
});

$("userDialogForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const creating = state.userDialogMode === "create";
  const response = await apiFetch(creating ? "/api/admin/users" : `/api/admin/users/${state.editingUserId}`, {
    method: creating ? "POST" : "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(
      creating
        ? {
            username: $("newUsername").value.trim(),
            display_name: $("newDisplayName").value.trim(),
            password: $("newPassword").value,
            role: $("newRole").value,
          }
        : {
            display_name: $("editDisplayName").value.trim(),
            role: $("editRole").value,
            status: $("editStatus").value,
            ...($("editPassword").value ? { password: $("editPassword").value } : {}),
          },
    ),
  });
  const data = await response.json();
  if (!response.ok) {
    $("userDialogHint").textContent = data.detail || (creating ? "新增失败" : "保存失败");
    return;
  }
  closeUserDialog();
  $("userHint").textContent = creating ? "用户已创建。" : "用户已更新。";
  await refreshAdmin();
});

$("userTable").addEventListener("click", async (event) => {
  const editBtn = event.target.closest(".edit-user");
  if (editBtn) {
    const user = state.users.find((item) => String(item.id) === String(editBtn.dataset.id));
    if (user) openUserDialog("edit", user);
    return;
  }
  const btn = event.target.closest(".delete-user");
  if (!btn) return;
  if (!window.confirm(`确定删除用户 ${btn.dataset.username} 吗？其会话和相关数据会一并删除。`)) return;
  const response = await apiFetch(`/api/admin/users/${btn.dataset.id}`, { method: "DELETE" });
  const data = await response.json();
  $("userHint").textContent = response.ok ? "用户已删除。" : data.detail || "删除失败";
  await refreshAdmin();
});

$("sessionQueryForm").addEventListener("submit", (event) => {
  event.preventDefault();
  state.selectedUserId = $("sessionUserFilter").value;
  state.selectedIntent = $("sessionIntentFilter").value;
  state.selectedStatus = $("sessionStatusFilter").value;
  state.selectedKeyword = $("sessionKeywordFilter").value;
  state.selectedSessionId = null;
  closeSessionDialog();
  renderAdminSessions(filteredSessions(state.sessions));
});

$("closeSessionDialogBtn").addEventListener("click", closeSessionDialog);
$("sessionDialog").addEventListener("click", (event) => {
  if (event.target === $("sessionDialog")) closeSessionDialog();
});

$("adminSessionList").addEventListener("click", async (event) => {
  const viewBtn = event.target.closest(".view-session");
  if (viewBtn) {
    state.selectedSessionId = Number(viewBtn.dataset.id);
    const detail = await apiFetch(`/api/admin/sessions/${state.selectedSessionId}`).then((r) => r.json());
    renderAdminSessionDetail(detail);
    openSessionDialog();
    return;
  }
  const deleteBtn = event.target.closest(".delete-session");
  if (deleteBtn) {
    if (!window.confirm("确定删除这条会话吗？")) return;
    const response = await apiFetch(`/api/admin/sessions/${deleteBtn.dataset.id}`, { method: "DELETE" });
    const data = await response.json();
    $("sessionHint").textContent = response.ok ? "会话已删除。" : data.detail || "删除失败";
    if (Number(state.selectedSessionId) === Number(deleteBtn.dataset.id)) closeSessionDialog();
    await refreshAdmin();
  }
});

function closeUserMenu() {
  $("userMenu").classList.add("hidden");
  $("userMenuBtn").classList.remove("open");
}

$("userMenuBtn").addEventListener("click", (event) => {
  event.stopPropagation();
  const open = $("userMenu").classList.toggle("hidden") === false;
  $("userMenuBtn").classList.toggle("open", open);
});

document.addEventListener("click", (event) => {
  if (!event.target.closest(".user-footer")) closeUserMenu();
});

$("logoutBtn").addEventListener("click", async () => {
  await fetch("/api/logout", { method: "POST" });
  location.href = "/login";
});

apiFetch("/api/me")
  .then((r) => r.json())
  .then((data) => {
    const name = data.user?.display_name || "管理员";
    $("currentUserName").textContent = name;
    $("currentUserMeta").textContent = data.user?.username || "admin";
    if (data.user?.avatar) {
      $("currentUserAvatar").innerHTML = `<img src="${escapeHtml(data.user.avatar)}" alt="${escapeHtml(name)}" />`;
    } else {
      $("currentUserAvatar").textContent = name.slice(0, 1);
    }
  })
  .catch(() => {});

refreshAdmin();
setInterval(() => {
  if (document.getElementById("view-schedule").classList.contains("active") || document.getElementById("view-overview").classList.contains("active")) {
    refreshAdmin();
  }
}, 15000);
