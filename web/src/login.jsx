import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { GridBackground } from "@/components/GridBackground";
import { Spotlight } from "@/components/ui/spotlight";
import "./index.css";

const DEMOS = [
  { user: "demo", pass: "demo123", label: "普通用户", account: "demo / demo123" },
  { user: "alice", pass: "alice123", label: "普通用户", account: "alice / alice123" },
  { user: "admin", pass: "admin123", label: "管理员", account: "admin / admin123" },
];

function LoginPage() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [hint, setHint] = useState("");
  const [loading, setLoading] = useState(false);

  async function login(nextUser = username, nextPass = password) {
    setLoading(true);
    setHint("正在登录…");
    try {
      const response = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: nextUser.trim(), password: nextPass }),
      });
      const data = await response.json();
      if (!response.ok) {
        setHint(data.detail || "登录失败，请检查账号和密码。");
        return;
      }
      location.href = data.user.role === "admin" ? "/admin" : "/";
    } catch {
      setHint("暂时无法连接服务，请检查网络后重试。");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-[#0f172a] px-4 py-6 md:py-10">
      <GridBackground />
      <main className="relative z-10 grid w-full max-w-5xl overflow-hidden rounded-[28px] border border-white/15 bg-white shadow-[0_32px_100px_rgba(0,0,0,0.32),0_0_80px_rgba(59,130,246,0.16)] md:grid-cols-[1.05fr_0.95fr]">
        <aside className="relative isolate flex min-h-56 flex-col justify-between overflow-hidden bg-gradient-to-br from-[#16395f] via-[#102a43] to-[#0d2138] p-7 text-white md:min-h-[620px] md:p-11">
          <Spotlight className="-left-24 -top-44 opacity-40 md:-left-40 md:-top-56" fill="#60a5fa" />
          <div aria-hidden="true" className="pointer-events-none absolute -right-16 top-16 h-72 w-72 rounded-full bg-blue-400/15 blur-3xl" />
          <div className="relative z-10">
            <div className="mb-12 flex items-center gap-3 md:mb-20">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#93c5fd] text-sm font-bold text-[#102a43] shadow-[0_0_28px_rgba(96,165,250,0.35)]">智</div>
              <div>
                <p className="text-sm font-semibold text-white">智讯雷达</p>
                <p className="text-xs text-[#b6c9df]">AI HOTSPOT INTELLIGENCE</p>
              </div>
            </div>
            <p className="mb-4 text-xs font-semibold tracking-[0.22em] text-[#bfdbfe]">发现 · 判断 · 分享</p>
            <h1 className="max-w-lg text-3xl font-semibold leading-tight tracking-tight text-white md:text-4xl">
              <span className="block whitespace-nowrap">AI 热点，</span>
              <span className="block text-[#93c5fd]">早一步被发现。</span>
            </h1>
            <p className="mt-5 max-w-md text-sm leading-7 text-[#c7d7e8] md:text-base">
              聚焦人工智能前沿动态，让值得阅读、值得分享的信号及时抵达。
            </p>
          </div>
          <div className="relative z-10 mt-8 hidden gap-2 sm:grid sm:grid-cols-3 md:mt-12">
            {["主题追踪", "智能摘要", "即时分享"].map((item) => (
              <div key={item} className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-3 text-center text-xs text-[#dce3d9]">{item}</div>
            ))}
          </div>
        </aside>
        <section className="p-6 sm:p-9 md:flex md:flex-col md:justify-center md:p-11">
          <p className="text-xs font-semibold tracking-[0.18em] text-[#667168]">WELCOME BACK</p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">进入你的热点工作台</h2>
          <p className="mt-2 text-sm leading-6 text-slate-500">登录后继续追踪主题，及时发现新信号。</p>
          <form
            className="mt-7 flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              login();
            }}
          >
            <label className="flex flex-col gap-2 text-sm font-medium text-slate-700">
              用户名
              <input
                className="h-12 rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none transition-colors focus:border-blue-700 focus:ring-2 focus:ring-blue-700/20"
                autoComplete="username"
                placeholder="例如 demo"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
              />
            </label>
            <label className="flex flex-col gap-2 text-sm font-medium text-slate-700">
              密码
              <input
                className="h-12 rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none transition-colors focus:border-blue-700 focus:ring-2 focus:ring-blue-700/20"
                type="password"
                autoComplete="current-password"
                placeholder="请输入密码"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </label>
            <button
              className="mt-1 flex min-h-12 w-full cursor-pointer items-center justify-center rounded-xl bg-blue-700 px-4 text-sm font-semibold text-white shadow-[0_8px_24px_rgba(37,99,235,0.22)] transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60"
              type="submit"
              disabled={loading}
            >
              {loading ? "登录中…" : "登录并开始发现"}
            </button>
            <p className="min-h-5 text-sm text-slate-500" role="status">{hint}</p>
          </form>
          <div className="mt-5 border-t border-slate-200 pt-5">
            <div className="mb-3 flex items-center justify-between gap-3">
              <p className="text-sm font-medium text-slate-800">快速体验</p>
              <span className="text-xs text-slate-500">选择演示账号</span>
            </div>
            <div className="grid gap-2">
              {DEMOS.map((item) => (
                <button
                  key={item.user}
                  type="button"
                  disabled={loading}
                  className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3 text-left text-sm transition-colors hover:border-blue-200 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-60"
                  onClick={() => {
                    setUsername(item.user);
                    setPassword(item.pass);
                    login(item.user, item.pass);
                  }}
                >
                  <span className="font-medium text-slate-700">{item.label}</span>
                  <span className="font-mono text-xs text-slate-500">{item.account}</span>
                </button>
              ))}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <LoginPage />
  </StrictMode>,
);
