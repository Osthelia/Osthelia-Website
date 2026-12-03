"use client";

import * as React from "react";

import { cn } from "@osthelia/dashboard-ui/lib/utils";

type SegmentedOption<T extends string> = { value: T; label: string; icon?: React.ElementType };

type SegmentedProps<T extends string> = {
  /** Accessible name of the group. */
  label: string;
  value: T;
  options: SegmentedOption<T>[];
  onValueChange: (value: T) => void;
  className?: string;
};

/** Row of mutually exclusive choices, for settings with a handful of options. */
function Segmented<T extends string>({ label, value, options, onValueChange, className }: SegmentedProps<T>) {
  return (
    <div role="radiogroup" aria-label={label} className={cn("grid auto-cols-fr grid-flow-col gap-1 rounded-xl bg-muted p-1", className)}>
      {options.map(({ value: option, label: text, icon: Icon }) => {
        const selected = option === value;
        return (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onValueChange(option)}
            className={cn(
              "inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 text-sm font-medium transition-all outline-none select-none focus-visible:ring-[3px] focus-visible:ring-ring/50 active:translate-y-px [&_svg]:size-4 [&_svg]:shrink-0",
              selected ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:bg-card/60 hover:text-foreground",
            )}
          >
            {Icon ? <Icon aria-hidden="true" /> : null}
            {text}
          </button>
        );
      })}
    </div>
  );
}

export { Segmented };
export type { SegmentedOption };
