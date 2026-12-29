import { cn } from "@/lib/utils";

export function GridBackground({ className }) {
  return (
    <div aria-hidden="true" className={cn("pointer-events-none absolute inset-0", className)}>
      <div
        className={cn(
          "absolute inset-0 [background-size:48px_48px]",
          "[background-image:linear-gradient(to_right,rgba(147,197,253,0.08)_1px,transparent_1px),linear-gradient(to_bottom,rgba(147,197,253,0.08)_1px,transparent_1px)]",
        )}
      />
      <div className="absolute inset-0 bg-[#0f172a] [mask-image:radial-gradient(ellipse_at_center,transparent_0%,black_85%)]" />
    </div>
  );
}
