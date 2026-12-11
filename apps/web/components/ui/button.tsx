import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[var(--radius-md)] text-sm font-medium leading-none transition-[background-color,border-color,color,transform] duration-150 active:translate-y-[0.5px] disabled:pointer-events-none disabled:opacity-50 cursor-pointer select-none",
  {
    variants: {
      variant: {
        primary:
          "border border-accent bg-accent text-white hover:border-accent-hover hover:bg-accent-hover shadow-panel",
        secondary:
          "border border-border bg-muted text-ink hover:border-border-strong hover:bg-subtle",
        outline:
          "border border-border bg-panel text-ink hover:border-border-strong hover:bg-muted/70",
        ghost: "border border-transparent text-ink-muted hover:bg-muted hover:text-ink",
        success:
          "border border-ok bg-ok text-white hover:border-[#1e4f38] hover:bg-[#1e4f38] shadow-panel",
        destructive:
          "border border-error bg-error text-white hover:border-[#891d1d] hover:bg-[#891d1d]",
      },
      size: {
        sm: "h-8 px-3 text-xs",
        md: "h-10 px-4 text-sm",
        lg: "h-11 px-5 text-sm sm:text-[15px]",
        icon: "h-9 w-9",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "md",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        ref={ref}
        className={cn(buttonVariants({ variant, size, className }))}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";

export { buttonVariants };
