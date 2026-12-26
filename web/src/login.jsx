import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { GridBackground } from "@/components/GridBackground";
import { HoverBorderGradient } from "@/components/ui/hover-border-gradient";
import { Spotlight } from "@/components/ui/spotlight";
import "./index.css";

const DEMOS = [
  { user: "demo", pass: "demo123", label: "普通用户 demo / demo123" },
  { user: "alice", pass: "alice123", label: "普通用户 alice / alice123" },
  { user: "admin", pass: "admin123", label: "管理员 admin / admin123" },
];

function LoginPage() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [hint, setHint] = useState("");
  const [loading, setLoading] = useState(false);

  async function login(nextUser = username, nextPass = password) {
    setLoading(true);
    setHint("正在登录…");
    const response = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: nextUser.trim(), password: nextPass }),
    });
    const data = await response.json();
    setLoading(false);
    if (!response.ok) {
      setHint(data.detail || "登录失败");
      return;
    }
    location.href = data.user.role === "admin" ? "/admin" : "/";
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-slate-50 px-4">
      <GridBackground />
      <Spotlight className="-top-40 left-0 md:-top-20 md:left-40" fill="#93c5fd" />
      <main className="relative z-10 w-full max-w-md rounded-3xl border border-blue-100 bg-white/90 p-8 shadow-xl backdrop-blur-md">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-blue-700 text-sm font-semibold text-white">智</div>
          <div>
            <h1 className="text-xl font-semibold text-slate-900">热点监测系统</h1>
            <p className="text-sm text-slate-500">登录后进入个人监测工作台</p>
          </div>
        </div>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            login();
          }}
        >
          <label className="flex flex-col gap-2 text-sm font-medium text-slate-700">
            用户名
            <input
              className="h-11 rounded-xl border border-blue-100 px-3 text-sm outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-700/20"
              autoComplete="username"
              placeholder="例如 demo"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
            />
          </label>
          <label className="flex flex-col gap-2 text-sm font-medium text-slate-700">
            密码
            <input
              className="h-11 rounded-xl border border-blue-100 px-3 text-sm outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-700/20"
              type="password"
              autoComplete="current-password"
              placeholder="请输入密码"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
          <HoverBorderGradient
            as="button"
            type="submit"
            disabled={loading}
            containerClassName="w-full rounded-xl"
            className="w-full rounded-[11px] bg-blue-700 px-4 py-2.5 text-sm font-medium text-white"
          >
            {loading ? "登录中…" : "登录"}
          </HoverBorderGradient>
          <p className="min-h-5 text-sm text-slate-500" role="status">{hint}</p>
        </form>
        <div className="mt-4 flex flex-col gap-2">
          <p className="text-sm text-slate-500">演示账号</p>
          {DEMOS.map((item) => (
            <button
              key={item.user}
              type="button"
              className="h-11 cursor-pointer rounded-xl border border-blue-100 bg-white text-sm text-blue-800 transition duration-200 hover:bg-blue-50"
              onClick={() => {
                setUsername(item.user);
                setPassword(item.pass);
                login(item.user, item.pass);
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <LoginPage />
  </StrictMode>,
);
