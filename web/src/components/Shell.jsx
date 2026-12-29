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
  admin = false,
  fill = false,
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className={cn("flex h-screen w-full flex-col overflow-hidden bg-slate-50 md:flex-row", admin && "bg-slate-100")}>
      <Sidebar open={open} setOpen={setOpen} animate={false}>
        <SidebarBody
          className={cn(
            "h-full justify-between gap-6 border-r border-blue-100 bg-white md:h-screen",
            admin && "border-slate-200 bg-slate-50",
          )}
        >
          <div className="flex flex-1 flex-col overflow-x-hidden overflow-y-auto">
            <div className="flex items-center gap-3 px-1 py-1">
              <div className={cn("flex h-10 w-10 items-center justify-center rounded-xl bg-blue-700 text-sm font-semibold text-white", admin && "bg-slate-800")}>
                {mark}
              </div>
              <div>
                <h1 className="text-base font-semibold text-slate-900">{brand}</h1>
                <p className="text-xs text-slate-500">{subtitle}</p>
              </div>
            </div>
            <nav className="mt-8 flex flex-col gap-1">
              {links.map((link) => (
                <SidebarLink
                  key={link.label}
                  link={link}
                  onClick={(event) => {
                    link.onClick?.(event);
                    setOpen(false);
                  }}
                  className={cn(
                    "rounded-xl px-2 transition-colors duration-200 hover:bg-blue-50",
                    link.sub && !admin && "ml-5 border-l border-blue-100 pl-4",
                    link.sub && admin && "ml-5 border-l border-slate-200 pl-4",
                    link.active && "bg-blue-50",
                    admin && "hover:bg-slate-200/70",
                    admin && link.active && "bg-slate-200/80",
                  )}
                />
              ))}
            </nav>
          </div>
          <div className="shrink-0">{footer}</div>
        </SidebarBody>
      </Sidebar>
      <main className={cn("flex min-h-0 flex-1 flex-col p-4 md:p-6", fill ? "overflow-hidden" : "overflow-auto")}>{children}</main>
    </div>
  );
}

export function PageHead({ title, description, actions }) {
  return (
    <header className="mb-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <h2 className="text-2xl font-semibold text-slate-900">{title}</h2>
          <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-600">{description}</p>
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
    <div className="rounded-xl border border-blue-100 bg-white p-4 shadow-sm">
      <p className="text-sm text-slate-500">{label}</p>
      <p className={`mt-2 font-semibold text-slate-900 ${compact ? "text-base leading-6" : "font-mono text-2xl"}`}>{text}</p>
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
  "h-11 rounded-xl border border-blue-100 bg-white px-3 text-sm text-slate-800 outline-none transition duration-200 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/20";

export const buttonClass =
  "inline-flex h-11 cursor-pointer items-center justify-center rounded-xl bg-blue-700 px-4 text-sm font-medium text-white transition duration-200 hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60";

export const ghostButtonClass =
  "inline-flex h-11 cursor-pointer items-center justify-center rounded-xl border border-blue-100 bg-white px-4 text-sm font-medium text-blue-800 transition duration-200 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-60";
