const state = {
  running: false,
  currentSessionId: null,
  currentKeyword: "",
  selectedTopic: null,
  noticeFilter: "all",
  user: null,
  profileDirty: false,
  profileTopics: [],
  profileEmails: [],
};

const IMPORTANCE_LABEL = { urgent: "紧急", high: "重要", medium: "一般", low: "较低" };
const ROLE_LABEL = { admin: "管理员", user: "普通用户" };
const STATUS_LABEL = { unread: "未读", read: "已读", sent: "已发送", skipped: "未发送", failed: "发送失败" };
const CHANNEL_LABEL = { inbox: "站内通知", email: "邮件通知" };

const $ = (id) => document.getElementById(id);

async function apiFetch(url, options) {
  const response = await fetch(url, options);
  if (response.status === 401) {
    location.href = "/login";
    throw new Error("请先登录");
  }
  return response;
}

function escapeHtml(text) {
  return String(text ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function cleanText(text) {
  return String(text ?? "")
    .replace(/<[^>]*>?/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function parseLooseItems(content) {
  const lines = String(content || "").split("\n");
  const items = [];
  for (const line of lines) {
    const match = line.match(/\[(urgent|high|medium|low)\]\s*(.+)$/i) || line.match(/^-\s+(.+)$/);
    if (!match) continue;
    const importance = match[2] ? match[1].toLowerCase() : "high";
    const title = cleanText(match[2] || match[1]).replace(/\s+来源：.*$/, "");
    if (title && !title.startsWith("摘要") && !title.startsWith("来源")) {
      items.push({ title, summary: "", source: "", relevance: "-", importance, url: "" });
    }
  }
  return items;
}

function switchView(name) {
  document.querySelectorAll(".view").forEach((el) => el.classList.remove("active"));
  document.querySelectorAll(".nav-btn").forEach((el) => el.classList.toggle("active", el.dataset.view === name));
  $(`view-${name}`).classList.add("active");
}

function addBubble(role, text) {
  const div = document.createElement("div");
  div.className = `bubble ${role}`;
  div.textContent = text;
  if (role === "agent") {
    const row = document.createElement("div");
    const avatar = document.createElement("img");
    row.className = "agent-message";
    avatar.className = "agent-avatar";
    avatar.src = "/assets/assistant-robot.png";
    avatar.alt = "智讯雷达助手";
    row.appendChild(avatar);
    row.appendChild(div);
    $("chatLog").appendChild(row);
  } else {
    $("chatLog").appendChild(div);
  }
  $("chatLog").scrollTop = $("chatLog").scrollHeight;
  return div;
}

function renderChatMessages(messages) {
  $("chatLog").innerHTML = "";
  if (!messages.length) {
    addBubble("agent", "你好。我是热点监测智能体。你可以先和我聊聊，也可以直接说“帮我看看最近 DeepSeek 有没有重要动态”。");
    return;
  }
  messages.forEach((item) => addBubble(item.role === "user" ? "user" : "agent", item.content || ""));
}

function resetChat() {
  state.currentSessionId = null;
  state.currentKeyword = "";
  renderChatMessages([]);
  $("resultPanel").classList.add("hidden");
  $("hotspotCards").innerHTML = "";
  $("reportBox").innerHTML = "";
}

function countBy(items, key) {
  return items.reduce((acc, item) => {
    const value = item[key] || "unknown";
    acc[value] = (acc[value] || 0) + 1;
    return acc;
  }, {});
}

function renderBars(counts, labels = {}) {
  const entries = Object.entries(counts);
  const max = Math.max(1, ...entries.map(([, value]) => value));
  if (!entries.length) return `<p class="meta">暂无数据</p>`;
  return entries
    .map(([key, value]) => {
      const width = Math.round((value / max) * 100);
      return `
        <div class="bar-row">
          <span>${escapeHtml(labels[key] || key)}</span>
          <div class="bar-track"><div class="bar-fill ${escapeHtml(key)}" style="width:${width}%"></div></div>
          <span>${value}</span>
        </div>`;
    })
    .join("");
}

function renderHotspotItem(item) {
  const importance = item.importance || "medium";
  const summary = cleanText(item.summary || item.content || "");
  const link = item.url ? `<a href="${escapeHtml(item.url)}" target="_blank" rel="noreferrer">查看原文</a>` : "";
  return `
    <article class="mini-item">
      <strong>${escapeHtml(cleanText(item.title))}</strong>
      <p class="meta">${escapeHtml(summary)}</p>
      <p class="meta">
        <span class="badge ${escapeHtml(importance)}">${escapeHtml(IMPORTANCE_LABEL[importance] || importance)}</span>
        ${escapeHtml(item.source || "")} · 相关性 ${item.relevance ?? "-"}
        ${link}
      </p>
    </article>`;
}

function renderGroupedHotspots(items) {
  const groups = { urgent: [], high: [], medium: [], low: [] };
  items.forEach((item) => {
    const key = groups[item.importance] ? item.importance : "medium";
    groups[key].push(item);
  });
  return Object.entries(groups)
    .filter(([, list]) => list.length)
    .map(
      ([key, list]) => `
      <div class="group">
        <h4>${IMPORTANCE_LABEL[key]} · ${list.length} 条</h4>
        <div class="mini-list">${list.map(renderHotspotItem).join("")}</div>
      </div>`
    )
    .join("");
}

function sourceNames(items) {
  return [...new Set(items.map((item) => item.source).filter(Boolean))];
}

function renderBriefing(briefing) {
  const items = briefing?.hotspots || [];
  if (!briefing) {
    return `<div class="empty">还没有简报。等待后台完成一次抓取后即可查看。</div>`;
  }
  const sources = sourceNames(items);
  return `
    <article class="paper">
      <p class="paper-kicker">主题热点简报</p>
      <h3>${escapeHtml(briefing.topic)} 近 ${briefing.days || 7} 天</h3>
      <p class="paper-byline">${escapeHtml(briefing.updated_at || "尚未更新")} · ${items.length} 条热点</p>
      <section class="paper-summary">
        <h4>Agent 总述</h4>
        <p>${escapeHtml(briefing.summary || "暂无总述。")}</p>
      </section>
      <div class="source-pills">
        ${sources.length ? sources.map((name) => `<span>${escapeHtml(name)}</span>`).join("") : `<span>暂无来源</span>`}
      </div>
      ${items.length ? renderGroupedHotspots(items) : `<p class="meta">近 7 天暂无该主题热点。</p>`}
      <section class="paper-suggestion">
        <h4>建议</h4>
        <p>${escapeHtml(briefing.suggestion || "可维持现有监测节奏。")}</p>
      </section>
    </article>`;
}

function renderReportCenter(briefings) {
  const catalog = $("reportCatalog");
  const reader = $("reportReader");
  if (!briefings.length) {
    catalog.innerHTML = "";
    reader.innerHTML = `<div class="empty">还没有主题分类。请先在后台保存监测主题。</div>`;
    return;
  }
  if (!briefings.some((item) => item.topic === state.selectedTopic)) {
    state.selectedTopic = briefings[0].topic;
  }
  catalog.innerHTML = briefings
    .map((item) => {
      const count = (item.hotspots || []).length;
      const active = item.topic === state.selectedTopic ? "active" : "";
      return `
        <button class="catalog-item ${active}" data-topic="${escapeHtml(item.topic)}">
          <strong>${escapeHtml(item.topic)}</strong>
          <span>近 ${item.days || 7} 天</span>
          <em>${count} 条</em>
        </button>`;
    })
    .join("");
  reader.innerHTML = renderBriefing(briefings.find((item) => item.topic === state.selectedTopic));
}

function alertItems(items) {
  const important = items.filter((item) => ["urgent", "high"].includes(item.importance));
  return (important.length ? important : items).slice(0, 4);
}

function groupNotifications(items) {
  const groups = [];
  const index = new Map();
  items.forEach((item) => {
    const key = item.session_id ? `s-${item.session_id}-${item.title}` : `n-${item.id}`;
    if (!index.has(key)) {
      const group = {
        key,
        title: item.title,
        created_at: item.created_at,
        topic: item.topic || "",
        summary: item.summary || "",
        suggestion: item.suggestion || "",
        channels: [],
        hotspots: [],
      };
      index.set(key, group);
      groups.push(group);
    }
    const group = index.get(key);
    group.channels.push(item);
    if ((!group.hotspots.length) && item.hotspots?.length) group.hotspots = item.hotspots;
    if (!group.summary && item.summary) group.summary = item.summary;
    if (!group.suggestion && item.suggestion) group.suggestion = item.suggestion;
    if (!group.topic && item.topic) group.topic = item.topic;
  });
  groups.forEach((group) => {
    if (!group.hotspots.length) {
      const inbox = group.channels.find((item) => item.channel === "inbox");
      group.hotspots = parseLooseItems(inbox?.content || "");
    }
  });
  return groups;
}

function channelStatus(item) {
  const statusClass = item.status === "sent" || item.status === "unread" ? "ok" : item.status === "failed" ? "fail" : "warn";
  return `<span class="badge ${statusClass}">${escapeHtml(CHANNEL_LABEL[item.channel] || item.channel)} · ${escapeHtml(STATUS_LABEL[item.status] || item.status)}</span>`;
}

function renderInbox(notifications) {
  const visibleGroups = groupNotifications(notifications).filter((group) => group.hotspots.length || group.summary);
  const groups = visibleGroups.filter((group) => {
    if (state.noticeFilter === "all") return true;
    return group.channels.some((item) => item.channel === state.noticeFilter);
  });
  const unread = notifications.filter((item) => item.channel === "inbox" && item.status === "unread").length;
  const sent = notifications.filter((item) => item.channel === "email" && item.status === "sent").length;
  const pending = notifications.filter((item) => item.channel === "email" && item.status !== "sent").length;
  $("inboxToolbar").innerHTML = [
    ["all", `全部 ${visibleGroups.length}`],
    ["inbox", "站内"],
    ["email", "邮件"],
  ]
    .map(([key, label]) => `<button type="button" class="filter-btn ${state.noticeFilter === key ? "active" : ""}" data-filter="${key}">${escapeHtml(label)}</button>`)
    .join("") + `<span class="meta inbox-summary">站内未读 ${unread} · 邮件已发 ${sent} · 邮件未发 ${pending}</span>`;

  $("notificationList").innerHTML = groups.length
    ? groups
        .map((group) => {
          const unreadInbox = group.channels.filter((item) => item.channel === "inbox" && item.status === "unread");
          const lines = alertItems(group.hotspots);
          const email = group.channels.find((item) => item.channel === "email");
          const emailNote = email && email.status !== "sent"
            ? (/\[(urgent|high|medium|low)\]|监测主题/.test(email.content || "")
              ? (STATUS_LABEL[email.status] || "邮件未发出")
              : (email.content || STATUS_LABEL[email.status] || "邮件未发出"))
            : "";
          const delivery = emailNote ? `<p class="meta">${escapeHtml(emailNote)}</p>` : "";
          const summary = group.summary
            ? `<section class="mail-note"><h4>总述</h4><p>${escapeHtml(group.summary)}</p></section>`
            : "";
          const suggestion = group.suggestion
            ? `<section class="mail-note"><h4>建议</h4><p>${escapeHtml(group.suggestion)}</p></section>`
            : "";
          return `
            <article class="mail ${unreadInbox.length ? "unread" : ""}">
              <div class="mail-top">
                <span class="mail-dot"></span>
                <div>
                  <strong>${escapeHtml(group.title)}</strong>
                  <p class="meta">${lines.length ? `提醒 ${lines.length} 条达到门槛的热点` : "这条通知没有附带热点标题"}</p>
                </div>
                <time>${escapeHtml(group.created_at || "")}</time>
              </div>
              <div class="mail-channels">${group.channels.map(channelStatus).join("")}</div>
              ${delivery}
              ${summary}
              ${
                lines.length
                  ? `<ul class="mail-lines">${lines
                      .map((item) => {
                        const link = item.url
                          ? `<a href="${escapeHtml(item.url)}" target="_blank" rel="noreferrer">查看原文</a>`
                          : "";
                        return `<li><span class="badge ${escapeHtml(item.importance || "high")}">${escapeHtml(IMPORTANCE_LABEL[item.importance] || item.importance)}</span>${escapeHtml(cleanText(item.title))} ${link}</li>`;
                      })
                      .join("")}</ul>`
                  : ""
              }
              ${suggestion}
              ${
                unreadInbox.length
                  ? `<button type="button" class="ghost mark-read" data-ids="${unreadInbox.map((item) => item.id).join(",")}">标为已读</button>`
                  : ""
              }
            </article>`;
        })
        .join("")
    : `<div class="empty">这个分类下还没有通知。</div>`;
}

function renderDashboard(title, time, items, extraMeta = "") {
  const importanceCounts = countBy(items, "importance");
  const sourceCounts = countBy(items, "source");
  return `
    <article class="dash-card">
      <div class="dash-head">
        <div>
          <h3>${escapeHtml(title)}</h3>
          <p class="meta">${escapeHtml(time || "")}${extraMeta ? " · " + extraMeta : ""}</p>
        </div>
        <span class="badge">${items.length} 条热点</span>
      </div>
      <div class="charts">
        <div class="chart">
          <h4>重要程度分布</h4>
          ${renderBars(importanceCounts, IMPORTANCE_LABEL)}
        </div>
        <div class="chart">
          <h4>来源分布</h4>
          ${renderBars(sourceCounts)}
        </div>
      </div>
      ${items.length ? renderGroupedHotspots(items) : `<p class="meta">暂无结构化热点数据</p>`}
    </article>`;
}

function renderHotspots(items) {
  $("hotspotCards").innerHTML = items.map((item) => `
    <article class="card">
      <h4>${escapeHtml(cleanText(item.title))}</h4>
      <p>${escapeHtml(cleanText(item.summary || item.content || ""))}</p>
      <p class="meta">
        <span class="badge ${escapeHtml(item.importance || "medium")}">${escapeHtml(IMPORTANCE_LABEL[item.importance] || item.importance)}</span>
        ${escapeHtml(item.source)} · 相关性 ${item.relevance}
      </p>
    </article>`).join("");
}

function renderWorkbenchReport(title, items) {
  $("reportBox").innerHTML = renderDashboard(title || "本轮热点", "", items);
}

function renderAvatar(el, user) {
  const name = user?.display_name || user?.username || "用";
  const avatar = user?.avatar || "/assets/user-avatar.png";
  el.innerHTML = `<img src="${escapeHtml(avatar)}" alt="${escapeHtml(name)}" />`;
}

function parseList(raw) {
  return String(raw || "")
    .replaceAll("，", ",")
    .replaceAll("；", ",")
    .replaceAll(";", ",")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function renderTagList(el, items, emptyText) {
  el.innerHTML = items.length
    ? items
        .map(
          (item) => `
          <button type="button" class="tag-chip" data-value="${escapeHtml(item)}">
            ${escapeHtml(item)} <span>×</span>
          </button>`
        )
        .join("")
    : `<span class="meta">${escapeHtml(emptyText)}</span>`;
}

function renderProfileTags() {
  renderTagList($("profileTopicTags"), state.profileTopics, "还没有监测主题");
  renderTagList($("profileEmailTags"), state.profileEmails, "还没有接收邮箱");
}

function renderProfileScheduleFields() {
  const isDaily = $("profileScheduleMode").value === "daily";
  $("profileScheduleIntervalFields").classList.toggle("hidden", isDaily);
  $("profileScheduleDailyField").classList.toggle("hidden", !isDaily);
}

function renderProfileScheduleToggle() {
  const enabled = $("profileScheduleEnabled").checked;
  const toggle = $("profileScheduleToggle");
  toggle.classList.toggle("is-on", enabled);
  toggle.classList.toggle("is-off", !enabled);
  $("profileScheduleEnabledState").textContent = enabled ? "已开启" : "已关闭";
}

function fillProfile(settings) {
  state.profileTopics = parseList(settings.schedule_keywords);
  state.profileEmails = parseList(settings.notify_email);
  renderProfileTags();
  $("profileScheduleEnabled").checked = Boolean(settings.schedule_enabled);
  renderProfileScheduleToggle();
  $("profileScheduleMode").value = settings.schedule_mode || "interval";
  const interval = Number(settings.schedule_interval_minutes || 30);
  $("profileScheduleHours").value = Math.floor(interval / 60);
  $("profileScheduleMinutes").value = interval % 60;
  $("profileScheduleDailyTime").value = settings.schedule_daily_time || "09:00";
  renderProfileScheduleFields();
  $("profileScheduleStatus").textContent = settings.schedule_system_enabled === false
    ? "管理员暂时暂停了全局定时抓取；你的设置会保留。"
    : settings.schedule_enabled
      ? `下次抓取：${settings.schedule_next_run || "待计算"}`
      : "当前未启用定时抓取。";
  $("profileNotifyEnabled").checked = Boolean(settings.notify_enabled);
  $("profileNotifyMinImportance").value = settings.notify_min_importance || "high";
  if (state.user) $("profileDisplayNameInput").value = state.user.display_name || state.user.username;
}

function renderProfileHome(user, data) {
  const name = user.display_name || user.username;
  renderAvatar($("profileAvatar"), user);
  $("profileDisplayName").textContent = name;
  $("profileAccountMeta").textContent = `${user.username} · ${ROLE_LABEL[user.role] || user.role} · 注册于 ${user.created_at || "未知"}`;
  const unread = (data.notifications || []).filter((item) => item.channel === "inbox" && item.status === "unread").length;
  $("profileStats").innerHTML = [
    { label: "会话", value: `${(data.sessions || []).length} 条` },
    { label: "监测任务", value: `${(data.tasks || []).length} 个` },
    { label: "未读通知", value: `${unread} 条` },
    { label: "监测主题", value: `${parseList(data.settings?.schedule_keywords).length} 个` },
  ]
    .map((item) => `<div class="stat"><span class="meta">${escapeHtml(item.label)}</span><strong>${escapeHtml(item.value)}</strong></div>`)
    .join("");
}

function renderCurrentUser(user) {
  state.user = user;
  const name = user.display_name || user.username;
  $("currentUserName").textContent = name;
  $("currentUserMeta").textContent = user.username;
  renderAvatar($("currentUserAvatar"), user);
  $("adminEntry").classList.toggle("hidden", user.role !== "admin");
  $("adminNavEntry")?.classList.toggle("hidden", user.role !== "admin");
}

function closeUserMenu() {
  $("userMenu").classList.add("hidden");
  $("userMenuBtn").classList.remove("open");
}

async function refreshOverview() {
  const data = await apiFetch("/api/overview").then((r) => r.json());
  if (data.user) renderCurrentUser(data.user);
  if (data.user) renderProfileHome(data.user, data);
  if (data.settings && !state.profileDirty) fillProfile(data.settings);
  $("sessionList").innerHTML = data.sessions
    .map(
      (item) => `
      <button class="session-item" data-id="${item.id}">
        #${item.id} ${escapeHtml(item.keyword || item.user_goal)}
        <small>${escapeHtml(item.status)} · ${escapeHtml(item.created_at)}</small>
      </button>`
    )
    .join("") || `<p class="meta">还没有会话</p>`;

  $("taskTable").innerHTML = data.tasks.length
    ? data.tasks
        .map((item) => `<div class="row"><strong>${escapeHtml(item.keyword)}</strong><div class="meta">${escapeHtml(item.status)} · ${escapeHtml(item.created_at)}</div></div>`)
        .join("")
    : `<div class="row meta">还没有监测任务。试试发送“帮我持续关注 Claude 的最新进展”。</div>`;

  renderReportCenter(data.briefings || []);
  renderInbox(data.notifications || []);
}

async function openSession(sessionId) {
  const data = await apiFetch(`/api/sessions/${sessionId}`).then((r) => r.json());
  switchView("workbench");
  state.currentSessionId = sessionId;
  state.currentKeyword = data.session.keyword || "";
  const messages = data.messages || [];
  if (messages.length) {
    renderChatMessages(messages);
  } else {
    renderChatMessages([]);
    if (data.session.user_goal) addBubble("user", data.session.user_goal);
  }
  if ((data.hotspots || []).length) {
    renderHotspots(data.hotspots || []);
    renderWorkbenchReport(data.session.keyword ? `「${data.session.keyword}」本轮热点` : "本轮热点", data.hotspots || []);
    $("resultPanel").classList.remove("hidden");
  } else {
    $("resultPanel").classList.add("hidden");
  }
  $("saveTaskBtn").classList.add("hidden");
}

async function runChat(message) {
  if (state.running) return;
  state.running = true;
  $("sendBtn").disabled = true;
  addBubble("user", message);
  const agentBubble = addBubble("agent", "");
  agentBubble.classList.add("streaming");

  const response = await apiFetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, session_id: state.currentSessionId }),
  });

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finalEvent = null;
  let answerStarted = false;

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
      if (event.type === "session") state.currentSessionId = event.session_id;
      if (event.type === "status" && !answerStarted) {
        agentBubble.textContent = event.text || "";
        $("chatLog").scrollTop = $("chatLog").scrollHeight;
      }
      if (event.type === "delta") {
        if (!answerStarted) {
          agentBubble.textContent = "";
          answerStarted = true;
        }
        agentBubble.textContent += event.text || "";
        $("chatLog").scrollTop = $("chatLog").scrollHeight;
      }
      if (event.type === "done") finalEvent = event;
      if (event.type === "error") {
        agentBubble.textContent = `执行失败：${event.message}`;
      }
    }
  }

  agentBubble.classList.remove("streaming");
  if (finalEvent) {
    if (!agentBubble.textContent && finalEvent.reply) agentBubble.textContent = finalEvent.reply;
    state.currentKeyword = finalEvent.keyword || state.currentKeyword;
    if (finalEvent.intent === "discover" || finalEvent.intent === "track") {
      renderHotspots(finalEvent.hotspots || []);
      renderWorkbenchReport(finalEvent.keyword ? `「${finalEvent.keyword}」本轮热点` : "本轮热点", finalEvent.hotspots || []);
      $("resultPanel").classList.remove("hidden");
      $("saveTaskBtn").classList.toggle("hidden", Boolean(finalEvent.task));
    } else if ((finalEvent.hotspots || []).length) {
      renderHotspots(finalEvent.hotspots || []);
      renderWorkbenchReport(finalEvent.keyword ? `「${finalEvent.keyword}」本轮热点` : "本轮热点", finalEvent.hotspots || []);
      $("resultPanel").classList.remove("hidden");
    }
  }

  state.running = false;
  $("sendBtn").disabled = false;
  await refreshOverview();
}

document.querySelectorAll(".nav-btn").forEach((btn) => {
  btn.addEventListener("click", () => switchView(btn.dataset.view));
});

document.querySelectorAll(".chip").forEach((btn) => {
  btn.addEventListener("click", () => {
    $("chatInput").value = btn.dataset.prompt;
    $("chatForm").requestSubmit();
  });
});

$("chatForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const message = $("chatInput").value.trim();
  if (!message) return;
  $("chatInput").value = "";
  runChat(message);
});

$("newChatBtn").addEventListener("click", () => {
  if (state.running) return;
  resetChat();
});

$("sessionList").addEventListener("click", (event) => {
  const btn = event.target.closest(".session-item");
  if (btn) openSession(btn.dataset.id);
});

$("reportCatalog").addEventListener("click", async (event) => {
  const btn = event.target.closest(".catalog-item");
  if (!btn) return;
  state.selectedTopic = btn.dataset.topic;
  document.querySelectorAll("#reportCatalog .catalog-item").forEach((item) => {
    item.classList.toggle("active", item.dataset.topic === state.selectedTopic);
  });
  await refreshOverview();
});

$("inboxToolbar").addEventListener("click", (event) => {
  const btn = event.target.closest(".filter-btn");
  if (!btn) return;
  state.noticeFilter = btn.dataset.filter;
  refreshOverview();
});

$("notificationList").addEventListener("click", async (event) => {
  const btn = event.target.closest(".mark-read");
  if (!btn) return;
  const ids = String(btn.dataset.ids || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  await Promise.all(ids.map((id) => apiFetch(`/api/notifications/${id}/read`, { method: "POST" })));
  await refreshOverview();
});

$("saveTaskBtn").addEventListener("click", async () => {
  if (!state.currentKeyword) return;
  await apiFetch("/api/tasks", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ keyword: state.currentKeyword, session_id: state.currentSessionId }),
  });
  $("saveTaskBtn").classList.add("hidden");
  addBubble("agent", `已将「${state.currentKeyword}」沉淀为监测任务。`);
  await refreshOverview();
});

["profileDisplayNameInput", "profileNotifyEnabled", "profileNotifyMinImportance"].forEach((id) => {
  $(id).addEventListener("input", () => {
    state.profileDirty = true;
  });
  $(id).addEventListener("change", () => {
    state.profileDirty = true;
  });
});

function addProfileTopic() {
  const input = $("profileTopicInput");
  const topic = input.value.trim().replaceAll(",", "").replaceAll("，", "");
  if (!topic) return;
  if (!state.profileTopics.includes(topic)) state.profileTopics = [...state.profileTopics, topic];
  input.value = "";
  state.profileDirty = true;
  renderProfileTags();
}

function addProfileEmail() {
  const input = $("profileEmailInput");
  const email = input.value.trim();
  if (!email) return;
  if (!email.includes("@") || !email.split("@")[1]?.includes(".")) {
    $("profileHint").textContent = "请输入有效邮箱。";
    return;
  }
  if (!state.profileEmails.includes(email)) state.profileEmails = [...state.profileEmails, email];
  input.value = "";
  state.profileDirty = true;
  $("profileHint").textContent = "";
  renderProfileTags();
}

$("addProfileTopicBtn").addEventListener("click", addProfileTopic);
$("addProfileEmailBtn").addEventListener("click", addProfileEmail);
$("profileTopicInput").addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    addProfileTopic();
  }
});
$("profileEmailInput").addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    addProfileEmail();
  }
});

$("profileTopicTags").addEventListener("click", (event) => {
  const chip = event.target.closest(".tag-chip");
  if (!chip) return;
  if (state.profileTopics.length === 1) {
    $("profileHint").textContent = "至少保留一个监测主题。";
    return;
  }
  state.profileTopics = state.profileTopics.filter((item) => item !== chip.dataset.value);
  state.profileDirty = true;
  renderProfileTags();
});

$("profileEmailTags").addEventListener("click", (event) => {
  const chip = event.target.closest(".tag-chip");
  if (!chip) return;
  state.profileEmails = state.profileEmails.filter((item) => item !== chip.dataset.value);
  state.profileDirty = true;
  renderProfileTags();
});

$("profileAvatarInput").addEventListener("change", async () => {
  const file = $("profileAvatarInput").files?.[0];
  if (!file) return;
  const form = new FormData();
  form.append("file", file);
  const response = await apiFetch("/api/me/avatar", { method: "POST", body: form });
  const data = await response.json();
  $("profileAvatarInput").value = "";
  if (!response.ok) {
    $("profileHint").textContent = data.detail || "头像上传失败";
    return;
  }
  if (data.user) {
    renderCurrentUser(data.user);
    renderAvatar($("profileAvatar"), data.user);
  }
  $("profileHint").textContent = "头像已更新。";
});

$("profileForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!state.profileTopics.length) {
    $("profileHint").textContent = "请至少添加一个监测主题。";
    return;
  }
  const response = await apiFetch("/api/me/settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      display_name: $("profileDisplayNameInput").value.trim(),
      schedule_keywords: state.profileTopics.join(","),
      schedule_enabled: $("profileScheduleEnabled").checked,
      schedule_mode: $("profileScheduleMode").value,
      schedule_interval_minutes: Number($("profileScheduleHours").value || 0) * 60 + Number($("profileScheduleMinutes").value || 0),
      schedule_daily_time: $("profileScheduleDailyTime").value,
      notify_enabled: $("profileNotifyEnabled").checked,
      notify_email: state.profileEmails.join(","),
      notify_min_importance: $("profileNotifyMinImportance").value,
    }),
  });
  const saved = await response.json();
  if (!response.ok) {
    $("profileHint").textContent = saved.detail || "保存失败";
    return;
  }
  state.profileDirty = false;
  fillProfile(saved);
  $("profileHint").textContent = "个人信息已保存。";
  await refreshOverview();
});

$("profileScheduleMode").addEventListener("change", renderProfileScheduleFields);
$("profileScheduleEnabled").addEventListener("change", renderProfileScheduleToggle);

$("userMenuBtn").addEventListener("click", (event) => {
  event.stopPropagation();
  const open = $("userMenu").classList.toggle("hidden") === false;
  $("userMenuBtn").classList.toggle("open", open);
});

$("userMenu").addEventListener("click", (event) => {
  const item = event.target.closest("[data-view]");
  if (!item) return;
  switchView(item.dataset.view);
  closeUserMenu();
});

document.addEventListener("click", (event) => {
  if (!event.target.closest(".user-footer")) closeUserMenu();
});

$("logoutBtn").addEventListener("click", async () => {
  await fetch("/api/logout", { method: "POST" });
  location.href = "/login";
});

refreshOverview();
