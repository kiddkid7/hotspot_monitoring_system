export async function apiFetch(url, options) {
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

export async function apiJson(url, options) {
  const response = await apiFetch(url, options);
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.detail || data.message || "请求失败");
  }
  return data;
}
