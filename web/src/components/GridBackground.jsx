import { cn } from "@/lib/utils";

export function GridBackground({ className }) {
  return (
    <div className={cn("pointer-events-none absolute inset-0", className)}>
      <div
        className={cn(
          "absolute inset-0 [background-size:40px_40px]",
          "[background-image:linear-gradient(to_right,#dbeafe_1px,transparent_1px),linear-gradient(to_bottom,#dbeafe_1px,transparent_1px)]",
        )}
      />
      <div className="absolute inset-0 bg-slate-50 [mask-image:radial-gradient(ellipse_at_center,transparent_20%,black)]" />
    </div>
  );
}
