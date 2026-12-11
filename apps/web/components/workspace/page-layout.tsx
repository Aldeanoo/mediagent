import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export function PageHeader({ title, description, badge, actions, icon: Icon, className }: {
  title: string;
  description?: ReactNode;
  badge?: ReactNode;
  actions?: ReactNode;
  icon?: LucideIcon;
  className?: string;
}) {
  return (
    <header className={cn("flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between", className)}>
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex items-start gap-3">
          {Icon ? <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary sm:size-11"><Icon aria-hidden="true" className="size-5" /></span> : null}
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="type-page-title">{title}</h1>
            {badge}
          </div>
        </div>
        {description ? <p className="max-w-[72ch] text-sm leading-relaxed text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

const layouts = {
  stack: "flex flex-col",
  grid: "grid grid-cols-1 items-start @2xl:grid-cols-2",
  cards: "grid grid-cols-[repeat(auto-fit,minmax(min(100%,16rem),1fr))] items-stretch",
};

export function PageBody({ children, variant = "stack", stagger = false, className }: {
  children: ReactNode;
  variant?: keyof typeof layouts;
  stagger?: boolean;
  className?: string;
}) {
  return <div className={cn("workspace-page-body min-w-0", layouts[variant], stagger && "workspace-stagger", className)}>{children}</div>;
}

