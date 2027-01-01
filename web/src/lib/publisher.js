export const SOURCE_KIND_LABELS = {
  official: "官网",
  platform: "平台",
};

export function sourceKindOf(item) {
  return item?.source_kind === "platform" ? "platform" : "official";
}

export function formatCount(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return "";
  if (number >= 100_000_000) return `${(number / 100_000_000).toFixed(1).replace(/\.0$/, "")}亿`;
  if (number >= 10_000) return `${(number / 10_000).toFixed(1).replace(/\.0$/, "")}万`;
  return String(number);
}

export function formatEngagementLine(item) {
  if (sourceKindOf(item) !== "platform") return "";
  const parts = [];
  const views = formatCount(item.view_count);
  const likes = formatCount(item.like_count);
  const favorites = formatCount(item.favorite_count);
  const comments = formatCount(item.comment_count);
  if (views) parts.push(`播放/阅读 ${views}`);
  if (likes) parts.push(`点赞 ${likes}`);
  if (favorites) parts.push(`收藏 ${favorites}`);
  if (comments) parts.push(`评论 ${comments}`);
  return parts.join(" · ");
}

export function publisherBadgeText(item) {
  const kind = SOURCE_KIND_LABELS[sourceKindOf(item)];
  const label = item?.publisher_label || item?.publisher || "";
  return label ? `${kind} · ${label}` : kind;
}

export function heatBadgeText(item) {
  const score = Number(item?.engagement_score);
  if (sourceKindOf(item) === "platform") {
    return `热度 ${Number.isFinite(score) ? score : 0}`;
  }
  if (Number.isFinite(score) && score > 0) return `热度 ${score}`;
  return "热度 -";
}

export function sourceFilterKey(item) {
  return item?.publisher_label || item?.publisher || publisherBadgeText(item);
}
