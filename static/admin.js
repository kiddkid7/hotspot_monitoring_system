const state = {
  scheduleInterval: 30,
  scheduleDirty: false,
  selectedUserId: "",
  selectedSessionId: null,
};

const TRIGGER_LABEL = { schedule: "定时执行", manual: "手动执行" };
const JOB_STATUS = { running: "执行中", done: "已完成", failed: "失败" };
const STATUS_LABEL = { unread: "未读", read: "已读", sent: "已发送", skipped: "未发送", failed: "发送失败" };
const CHANNEL_LABEL = { inbox: "站内通知", email: "邮件通知" };
const ROLE_LABEL = { admin: "管理员", user: "普通用户" };
const USER_STATUS = { active: "启用", disabled: "停用" };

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

function renderUsers(users) {
  $("userTable").innerHTML = users.length
    ? users
        .map((user) => {
          const statusClass = user.status === "active" ? "ok" : "warn";
          return `
            <div class="row user-row" data-id="${user.id}">
              <div>
                <strong>${escapeHtml(user.display_name || user.username)}</strong>
                <div class="meta">${escapeHtml(user.username)} · ${escapeHtml(ROLE_LABEL[user.role] || user.role)} · 会话 ${user.session_count || 0} 条</div>
                <div class="meta">主题：${escapeHtml(user.schedule_keywords || "未配置")} · 邮箱：${escapeHtml(user.notify_email || "未填写")}</div>
              </div>
              <div class="user-actions">
                <span class="badge ${statusClass}">${escapeHtml(USER_STATUS[user.status] || user.status)}</span>
                <button type="button" class="ghost toggle-user" data-id="${user.id}" data-status="${user.status === "active" ? "disabled" : "active"}">
                  ${user.status === "active" ? "停用" : "启用"}
                </button>
              </div>
            </div>`;
        })
        .join("")
    : `<div class="row meta">还没有用户。</div>`;
}

function fillSessionFilter(users) {
  const current = state.selectedUserId;
  $("sessionUserFilter").innerHTML =
    `<option value="">全部用户</option>` +
    users.map((user) => `<option value="${user.id}">${escapeHtml(user.display_name || user.username)}</option>`).join("");
  $("sessionUserFilter").value = current;
}

function renderAdminSessions(sessions) {
  $("adminSessionList").innerHTML = sessions.length
    ? sessions
        .map((item) => {
          const owner = item.display_name || item.username || "未分配用户";
          const active = Number(item.id) === Number(state.selectedSessionId) ? "active" : "";
          return `
            <button type="button" class="row session-admin-item ${active}" data-id="${item.id}">
              <strong>#${item.id} ${escapeHtml(item.keyword || item.user_goal)}</strong>
              <div class="meta">${escapeHtml(owner)} · ${escapeHtml(item.status)} · ${escapeHtml(item.created_at)}</div>
            </button>`;
        })
        .join("")
    : `<div class="row meta">还没有会话。</div>`;
}

function renderAdminSessionDetail(detail) {
  if (!detail) {
    $("adminSessionDetail").innerHTML = `<div class="empty">选择左侧会话后，可查看该用户的热点结果。</div>`;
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
      <p class="paper-byline">${escapeHtml(session.created_at || "")} · ${escapeHtml(session.status || "")} · ${hotspots.length} 条热点</p>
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
  fillSessionFilter(data.users || []);
  const sessions = state.selectedUserId
    ? (data.sessions || []).filter((item) => String(item.user_id) === String(state.selectedUserId))
    : data.sessions || [];
  renderAdminSessions(sessions);
  if (state.selectedSessionId) {
    const detail = await apiFetch(`/api/sessions/${state.selectedSessionId}`).then((r) => r.json());
    renderAdminSessionDetail(detail);
  } else {
    renderAdminSessionDetail(null);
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

$("userCreateForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const response = await apiFetch("/api/admin/users", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      username: $("newUsername").value.trim(),
      display_name: $("newDisplayName").value.trim(),
      password: $("newPassword").value,
      role: $("newRole").value,
    }),
  });
  const data = await response.json();
  if (!response.ok) {
    $("userHint").textContent = data.detail || "新增失败";
    return;
  }
  $("userCreateForm").reset();
  $("userHint").textContent = "用户已创建。";
  await refreshAdmin();
});

$("userTable").addEventListener("click", async (event) => {
  const btn = event.target.closest(".toggle-user");
  if (!btn) return;
  const response = await apiFetch(`/api/admin/users/${btn.dataset.id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status: btn.dataset.status }),
  });
  const data = await response.json();
  $("userHint").textContent = response.ok ? "用户状态已更新。" : data.detail || "更新失败";
  await refreshAdmin();
});

$("sessionUserFilter").addEventListener("change", async () => {
  state.selectedUserId = $("sessionUserFilter").value;
  state.selectedSessionId = null;
  await refreshAdmin();
});

$("adminSessionList").addEventListener("click", async (event) => {
  const btn = event.target.closest(".session-admin-item");
  if (!btn) return;
  state.selectedSessionId = Number(btn.dataset.id);
  await refreshAdmin();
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
