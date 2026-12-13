import * as React from "react";

import { cn } from "@/lib/utils";

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, inputMode, ...props }, ref) => {
    // Auto-pick the right on-screen keyboard on mobile based on the input type
    const autoInputMode: React.HTMLAttributes<HTMLInputElement>["inputMode"] =
      inputMode ??
      (type === "number"
        ? "decimal"
        : type === "tel"
          ? "tel"
          : type === "email"
            ? "email"
            : type === "url"
              ? "url"
              : type === "search"
                ? "search"
                : undefined);
    return (
      <input
        type={type}
        inputMode={autoInputMode}
        className={cn(
          "flex min-h-[52px] w-full rounded-md border-2 border-input bg-background px-4 py-2.5 text-base shadow-sm transition-colors [touch-action:manipulation] [-webkit-tap-highlight-color:transparent] file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
          className,
        )}
        ref={ref}
        {...props}
      />
    );
  },
);
Input.displayName = "Input";

export { Input };
