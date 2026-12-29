export const IMPORTANCE_LABEL = { urgent: "紧急", high: "重要", medium: "一般", low: "较低" };
export const ROLE_LABEL = { admin: "管理员", user: "普通用户" };
export const STATUS_LABEL = { unread: "未读", read: "已读", sent: "已发送", skipped: "未发送", failed: "发送失败" };
export const CHANNEL_LABEL = { inbox: "站内通知", email: "邮件通知" };
export const TRIGGER_LABEL = { schedule: "定时执行", manual: "手动执行" };
export const JOB_STATUS = { running: "执行中", done: "已完成", failed: "失败" };
export const SESSION_STATUS = { running: "进行中", done: "已完成", failed: "失败" };
export const SESSION_INTENT = { chat: "闲聊", discover: "检索", track: "跟踪", followup: "追问", schedule: "定时抓取" };
export const TASK_STATUS = { active: "跟踪中", paused: "已暂停", done: "已完成" };
export const USER_STATUS = { active: "启用", disabled: "停用" };

export function cleanText(text) {
  return String(text ?? "")
    .replace(/<[^>]*>?/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, "\"")
    .replace(/&#39;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/\s+/g, " ")
    .trim();
}

export function parseList(raw) {
  return String(raw || "")
    .replaceAll("，", ",")
    .replaceAll("；", ",")
    .replaceAll(";", ",")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

export function parseLooseItems(content) {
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

export function countBy(items, key) {
  return items.reduce((acc, item) => {
    const value = item[key] || "unknown";
    acc[value] = (acc[value] || 0) + 1;
    return acc;
  }, {});
}

export function groupNotifications(items) {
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
    if (!group.hotspots.length && item.hotspots?.length) group.hotspots = item.hotspots;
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
