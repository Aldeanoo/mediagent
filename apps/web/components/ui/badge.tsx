import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium leading-5 tracking-[0.005em] whitespace-nowrap",
  {
    variants: {
      variant: {
        neutral: "border-border bg-muted text-ink-muted",
        accent: "border-[#e5c1b9] bg-accent-soft text-accent",
        ok: "border-[#bdd9ca] bg-ok-soft text-ok",
        warn: "border-[#e6c993] bg-warn-soft text-warn",
        error: "border-[#ecc0c0] bg-error-soft text-error",
        ink: "border-ink bg-ink text-canvas",
      },
    },
    defaultVariants: {
      variant: "neutral",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
