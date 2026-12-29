import { useState } from "react";
import {
  Sidebar,
  SidebarBody,
  SidebarLink,
} from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";

export function Shell({
  brand,
  subtitle,
  mark,
  links,
  footer,
  children,
  fill = false,
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="flex h-dvh min-h-[100svh] w-full flex-col overflow-hidden bg-[#f4f8fd] md:flex-row">
      <Sidebar open={open} setOpen={setOpen} animate={false}>
        <SidebarBody
          className={cn(
            "h-full justify-between gap-6 border-r border-[#233f60] bg-[#102a43] md:h-dvh md:w-[260px]",
          )}
        >
          <div className="flex flex-1 flex-col overflow-x-hidden overflow-y-auto">
            <div className="flex items-center gap-3 px-1 py-1">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#93c5fd] text-sm font-bold text-[#102a43]">
                {mark}
              </div>
              <div>
                <h1 className="text-base font-semibold text-white">{brand}</h1>
                <p className="text-xs text-[#b6c9df]">{subtitle}</p>
              </div>
            </div>
            <nav aria-label="主导航" className="mt-8 flex flex-col gap-1">
              {links.map((link) => (
                <SidebarLink
                  key={link.label}
                  link={link}
                  onClick={(event) => {
                    link.onClick?.(event);
                    setOpen(false);
                  }}
                  className={cn(
                    "min-h-11 rounded-xl px-3 text-[#c7d7e8] transition-colors duration-150 hover:bg-white/10 hover:text-white",
                    link.sub && "ml-5 min-h-10 border-l border-white/15 pl-4",
                    link.active && "bg-[#1e3a5f] font-medium text-[#bfdbfe] ring-1 ring-white/10",
                  )}
                />
              ))}
            </nav>
          </div>
          <div className="shrink-0">{footer}</div>
        </SidebarBody>
      </Sidebar>
      <main className={cn("flex min-h-0 min-w-0 flex-1 flex-col bg-[#f4f8fd] p-4 md:p-7", fill ? "overflow-hidden" : "overflow-auto")}>{children}</main>
    </div>
  );
}

export function PageHead({ title, description, actions }) {
  return (
    <header className="mb-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900 md:text-3xl">{title}</h2>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">{description}</p>
        </div>
      </div>
      {actions ? <div className="mt-3">{actions}</div> : null}
    </header>
  );
}

export function StatCard({ label, value }) {
  const text = String(value ?? "—");
  const compact = text.length > 10;
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4">
      <p className="text-sm text-slate-500">{label}</p>
      <p className={`mt-2 font-semibold tracking-tight text-slate-900 ${compact ? "text-base leading-6" : "font-mono text-2xl"}`}>{text}</p>
    </div>
  );
}

export function Field({ label, children }) {
  return (
    <label className="flex flex-col gap-2 text-sm font-medium text-slate-700">
      {label}
      {children}
    </label>
  );
}

export const inputClass =
  "h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none transition-colors duration-150 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/20";

export const buttonClass =
  "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl bg-blue-700 px-4 text-sm font-semibold text-white transition-colors duration-150 hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60";

export const ghostButtonClass =
  "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-800 transition-colors duration-150 hover:border-blue-200 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-60";
