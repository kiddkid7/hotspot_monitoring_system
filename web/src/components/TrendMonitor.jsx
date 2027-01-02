import { useId, useState } from "react";
import { ArrowSquareOut, CaretDown, ChartLineUp, TrendUp } from "@phosphor-icons/react";

const action = "cursor-pointer rounded-lg px-3 py-2 text-sm font-medium text-blue-700 hover:bg-blue-100 focus-visible:outline-2 focus-visible:outline-blue-600";
const statuses = { pending: "积累数据中", steady: "未触发预警", rising: "快速升温" };
const number = (value) => value == null ? "—" : Number(value.toFixed(1)).toLocaleString("zh-CN");
const clock = (point) => point.time.slice(11, 16);
const platformName = item => item.platform === "bilibili" ? "哔哩哔哩" : "Hacker News";
const itemKey = item => item.url || item.title;
const PREVIEW_SIZE = 5;

function RateChart({ history, selected, onSelect }) {
  const gradient = useId();
  const points = history.slice(1);
  const max = Math.max(1, ...points.flatMap(p => [p.rate, p.baseline]));
  const x = i => (i + 0.5) * 600 / points.length;
  const y = value => 106 - value / max * 92;
  const line = points.map((p, i) => `${x(i)},${y(p.rate)}`).join(" ");
  const base = points.map((p, i) => p.baseline == null ? "" : `${x(i)},${y(p.baseline)}`).join(" ");
  const step = Math.ceil(points.length / 6);
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
        <span className="flex items-center gap-1.5"><span className="w-5 border-t-2 border-blue-600" />评论增速（条/小时）</span>
        <span className="flex items-center gap-1.5"><span className="w-5 border-t-2 border-dashed border-slate-500" />EWMA 基线</span>
      </div>
      <div className="relative mt-2">
        <svg className="h-28 w-full" viewBox="0 0 600 112" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
              <stop stopColor="#3b82f6" stopOpacity=".22" />
              <stop offset="1" stopColor="#3b82f6" stopOpacity=".01" />
            </linearGradient>
          </defs>
          {[14, 60, 106].map(v => <path key={v} d={`M0 ${v}H600`} stroke="#e2e8f0" />)}
          <polygon fill={`url(#${gradient})`} points={`${x(0)},106 ${line} ${x(points.length - 1)},106`} />
          <polyline points={line} stroke="#2563eb" strokeWidth="2.5" fill="none" vectorEffect="non-scaling-stroke" />
          <polyline points={base} stroke="#64748b" strokeWidth="1.8" strokeDasharray="5 4" fill="none" vectorEffect="non-scaling-stroke" />
        </svg>
        <div className="absolute inset-x-0 top-0 flex">
          {points.map((p, i) => (
            <button key={p.time} type="button" onClick={() => onSelect(i + 1)}
              aria-label={`${p.time}，评论增速 ${number(p.rate)} 条每小时`} aria-pressed={i + 1 === selected}
              className="group relative h-[136px] min-w-0 flex-1 cursor-pointer rounded-md hover:bg-blue-500/5 focus-visible:outline-2 focus-visible:outline-blue-600">
              <span style={{ top: y(p.rate) }} className={`absolute left-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white group-hover:scale-125 ${p.status === "rising" ? "bg-orange-600" : "bg-blue-600"} ${i + 1 === selected ? "ring-4 ring-blue-500/20" : ""}`} />
              {(points.length - i - 1) % step === 0 && (
                <span className={`absolute bottom-0 left-1/2 -translate-x-1/2 text-xs tabular-nums ${i + 1 === selected ? "font-semibold text-blue-700" : "text-slate-500"}`}>{clock(p)}</span>
              )}
            </button>
          ))}
        </div>
        <div className="h-6" />
      </div>
    </div>
  );
}

function TrendDetail({ item, rules, demo }) {
  const [time, setTime] = useState(null);
  const { history } = item;
  const index = history.findIndex(p => p.time === time);
  const selected = index > 0 ? index : history.length - 1;
  const p = history[selected];
  const ratio = p.baseline > 0 ? p.rate / p.baseline : null;
  const rising = p.status === "rising";
  return (
    <div className="min-w-0 space-y-4">
      <div aria-live="polite">
        <h4 className="text-base leading-6 font-semibold break-words text-slate-900">
          {demo ? item.title : <a className="hover:text-blue-700 hover:underline" href={item.url} target="_blank" rel="noreferrer">{item.title} <ArrowSquareOut className="inline" /></a>}
        </h4>
        <p className="mt-1 text-sm text-slate-500">
          {platformName(item)} · {item.topic && `${item.topic} · `}{demo ? clock(p) : p.time.slice(5, 16).replace("T", " ")} 观测
        </p>
        <dl className="mt-4 grid grid-cols-3 gap-2 text-sm text-slate-600">
          {[["本轮增速", number(p.rate)], ["历史基线", number(p.baseline)], ["相对基线", ratio == null ? "—" : `${number(ratio)}×`]].map(([label, value]) => (
            <div key={label}><dt>{label}</dt><dd className={`mt-1 text-xl font-semibold tabular-nums sm:text-2xl ${rising && label === "相对基线" ? "text-orange-700" : "text-slate-900"}`}>{value}</dd></div>
          ))}
        </dl>
      </div>
      {history.length > 1 ? <RateChart history={history} selected={selected} onSelect={i => setTime(history[i].time)} /> :
        <p className="rounded-xl bg-slate-50 p-5 text-sm text-slate-600">首次记录 {p.count} 条评论，下次观测后显示增速。</p>}
      <p className={`flex items-start gap-2 rounded-lg px-3 py-2 text-sm leading-6 ${rising ? "bg-orange-50 text-orange-900" : "bg-slate-50 text-slate-700"}`}>
        {rising && <TrendUp className="mt-1 shrink-0" size={16} weight="bold" />}
        <span><strong>{statuses[p.status]}</strong> · {p.status === "pending"
          ? `已观测 ${selected + 1} 次，至少需要 ${rules.min_samples} 次才能判断。`
          : `本轮新增 ${p.gain} 条评论，${rising ? "增速已达到预警门槛。" : "尚未同时达到增速和增量门槛。"}`}</span>
      </p>
    </div>
  );
}

function TrendList({ items, demo, rules, ranked }) {
  const [selection, setSelection] = useState("");
  const [showAll, setShowAll] = useState(false);
  const current = items.find(item => itemKey(item) === selection) || items[0];
  const expanded = showAll || items.indexOf(current) >= PREVIEW_SIZE;
  const visible = expanded ? items : items.slice(0, PREVIEW_SIZE);
  return (
    <div className="mt-4 grid gap-5 border-t border-slate-100 pt-4 @min-[660px]:grid-cols-[minmax(0,42fr)_minmax(0,58fr)]">
      <div className="min-w-0">
        <div className="flex items-center justify-between px-3 pb-2 text-xs text-slate-500">
          <span>{ranked ? "升温排名" : "近期观测"}</span>
          <span>{ranked ? "相对基线" : "监测状态"}</span>
        </div>
        <ol className="max-h-[340px] space-y-1 overflow-y-auto">
          {visible.map((item, i) => {
            const last = item.history.at(-1);
            const active = item === current;
            return (
              <li key={itemKey(item)}>
                <button type="button" aria-pressed={active} onClick={() => setSelection(itemKey(item))}
                  className={`flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-600 ${active ? "bg-blue-50 text-blue-900 ring-1 ring-blue-200 ring-inset" : "text-slate-800 hover:bg-slate-50"}`}>
                  {ranked && <span className={`w-4 shrink-0 text-center text-base font-semibold tabular-nums ${i < 3 ? "text-orange-700" : "text-slate-500"}`}>{i + 1}</span>}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium" title={item.title}>{item.title}</span>
                    <span className="mt-1 block truncate text-xs text-slate-500">{platformName(item)} · {demo ? clock(last) : last.time.slice(5, 16).replace("T", " ")}</span>
                  </span>
                  {ranked ? <span className="shrink-0 text-sm font-semibold text-orange-700 tabular-nums">
                    {item.ratio == null ? "基线为零" : `${number(item.ratio)}×`}
                  </span> : <span className="text-xs text-slate-600">{statuses[last.status]}</span>}
                </button>
              </li>
            );
          })}
        </ol>
        {items.length > PREVIEW_SIZE && <button type="button" aria-expanded={expanded} className={`${action} mt-1 w-full`}
          onClick={() => {
            if (expanded && items.indexOf(current) >= PREVIEW_SIZE) setSelection("");
            setShowAll(!expanded);
          }}>
          {expanded ? "只看前 5 条" : `展开全部 ${items.length} 条`}
        </button>}
      </div>
      <div className="min-w-0 border-slate-100 @min-[660px]:border-l @min-[660px]:pl-5">
        <TrendDetail key={itemKey(current)} item={current} rules={rules} demo={demo} />
      </div>
    </div>
  );
}

export default function TrendMonitor({ trends }) {
  const { data, error, reload } = trends;
  const [mode, setMode] = useState("live");
  const [collapsed, setCollapsed] = useState(false);
  const demo = mode === "demo";
  const observing = mode === "observations" && data?.observations.length > 0;
  const items = (demo ? data.examples : observing ? data.observations : data?.items) || [];
  const rules = data?.rules;
  function switchMode(next) {
    setMode(next);
    setCollapsed(false);
  }
  return (
    <section id="trend-monitor" className="@container mb-4 rounded-2xl border border-blue-100 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">
          <ChartLineUp size={22} className="text-orange-600" />热点飙升榜
          {demo && <span className="rounded-md bg-blue-50 px-2 py-1 text-xs text-blue-700">模拟数据 · 不发送通知</span>}
          {!demo && data?.items.length > 0 && <span className="rounded-full bg-orange-50 px-2 py-1 text-xs text-orange-800">{data.items.length} 条升温</span>}
        </h3>
        {data && <div className="flex flex-wrap items-center gap-1">
          {!demo && data.observations.length > 0 && <button type="button" className={action} onClick={() => switchMode(observing ? "live" : "observations")}>{observing ? "返回榜单" : "观测记录"}</button>}
          <button type="button" className={`${action} bg-blue-50`} onClick={() => switchMode(demo ? "live" : "demo")}>{demo ? "返回实际监测" : "查看示例回放"}</button>
          {items.length > 0 && <button type="button" className={`${action} flex items-center gap-1`} aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}>
            {collapsed ? "展开" : "收起"}<CaretDown className={collapsed ? "" : "rotate-180"} />
          </button>}
        </div>}
      </div>
      {error && <p role="alert" className="text-sm text-red-700">趋势更新失败。<button className={action} onClick={reload}>重试</button></p>}
      {!error && !items.length && <p className="mt-1 text-sm leading-6 text-slate-600">{!data ? "正在读取监测记录…" :
        data.observations.length ? "当前没有升温预警，可查看近期观测记录。" : `暂无近期观测。定时监测会跟踪哔哩哔哩和 Hacker News 的评论变化，同一链接至少观测 ${rules.min_samples} 次后判断是否升温。`}</p>}
      {items.length > 0 && <div hidden={collapsed}>
        <TrendList key={mode} items={items} rules={rules} demo={demo} ranked={!observing} />
        <details className="mt-3 border-t border-slate-100 pt-3 text-sm leading-6 text-slate-600">
          <summary className="w-fit cursor-pointer text-blue-700 hover:underline">如何判断升温？</summary>
          <p className="mt-1">榜单取近 36 小时内各链接的最后一次观测，按评论增速相对历史基线的倍数降序排列。基线为零时不计算倍数，按增速排在榜尾。</p>
          <p className="mt-1">点击曲线查看历史判断。至少观测 {rules.min_samples} 次后，本轮新增不少于 {rules.min_gain} 条评论，且增速不低于每小时 {rules.min_rate} 条和 EWMA 历史基线的 {rules.factor} 倍，才触发预警。</p>
        </details>
      </div>}
    </section>
  );
}
