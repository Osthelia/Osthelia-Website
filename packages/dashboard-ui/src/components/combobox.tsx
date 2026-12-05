"use client";

import * as React from "react";
import { Command as CommandPrimitive } from "cmdk";
import { CheckIcon, ChevronDownIcon, ExternalLinkIcon, PencilLineIcon, SearchIcon, Undo2Icon } from "lucide-react";
import { cn } from "@osthelia/dashboard-ui/lib/utils";
import { Button } from "@osthelia/dashboard-ui/components/button";
import { Input } from "@osthelia/dashboard-ui/components/input";
import { Popover, PopoverContent, PopoverTrigger } from "@osthelia/dashboard-ui/components/popover";
import { Spinner } from "@osthelia/dashboard-ui/components/spinner";

export type ComboboxOption = {
  value: string;
  label: string;
  /** Secondary line, also searched. */
  description?: string;
  /** Extra searchable terms (ids, aliases...) that are not displayed. */
  keywords?: string[];
  /** Icon, flag or logo shown before the label. */
  icon?: React.ReactNode;
  /** When set, an "open" button next to the select links to it. */
  href?: string;
  disabled?: boolean;
};

export type ComboboxLabels = {
  placeholder: string;
  search: string;
  empty: string;
  /** Shown instead of the list while the search is empty and `idle` is "none". */
  idle: string;
  loading: string;
  /** Last entry of the list, switches the field to a free input. */
  custom: string;
  customPlaceholder: string;
  backToList: string;
  openLink: string;
};

type Props = {
  options: ComboboxOption[];
  value: string;
  onValueChange: (value: string, option?: ComboboxOption) => void;
  labels: ComboboxLabels;
  /** Adds the search bar. Plain list otherwise. */
  searchable?: boolean;
  /** What the list shows before anything is typed: everything, or a hint only. Ignored when `idleOptions` is set. */
  idle?: "all" | "none";
  /** Shown before anything is typed, instead of the full list (suggestions, recent picks...). */
  idleOptions?: ComboboxOption[];
  /** Adds a last entry that replaces the select with a free input. */
  allowCustom?: boolean;
  /** Search is done by the parent (server side): options are not filtered here. */
  onQueryChange?: (query: string) => void;
  loading?: boolean;
  /** Rendering cap for long lists, narrowing the search shows the rest. */
  maxVisible?: number;
  id?: string;
  invalid?: boolean;
  disabled?: boolean;
  className?: string;
  "aria-label"?: string;
};

const CUSTOM_KEY = "__custom";

function normalize(text: string) {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** Every word of the query must match the label, the value, the description or a keyword. Exact and prefix matches come first. */
export function filterOptions(options: ComboboxOption[], query: string): ComboboxOption[] {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return options;
  const scored: { option: ComboboxOption; score: number }[] = [];
  for (const option of options) {
    const fields = [option.label, option.value, option.description ?? "", ...(option.keywords ?? [])].map(normalize);
    let total = 0;
    let matched = true;
    for (const word of words) {
      let best = Infinity;
      for (const field of fields) {
        if (field === word) best = Math.min(best, 0);
        else if (field.startsWith(word)) best = Math.min(best, 1);
        else if (field.includes(word)) best = Math.min(best, 2);
      }
      if (best === Infinity) {
        matched = false;
        break;
      }
      total += best;
    }
    if (matched) scored.push({ option, score: total });
  }
  return scored.sort((a, b) => a.score - b.score).map((entry) => entry.option);
}

function Combobox({
  options,
  value,
  onValueChange,
  labels,
  searchable = true,
  idle = "all",
  idleOptions,
  allowCustom = false,
  onQueryChange,
  loading = false,
  maxVisible = 100,
  id,
  invalid,
  disabled,
  className,
  "aria-label": ariaLabel,
}: Props) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  // Keeps the chosen option when a server search replaces `options`.
  const [picked, setPicked] = React.useState<ComboboxOption>();
  const remote = !!onQueryChange;
  const [custom, setCustom] = React.useState(() => allowCustom && !remote && value !== "" && !options.some((option) => option.value === value));

  const selected =
    options.find((option) => option.value === value) ?? idleOptions?.find((option) => option.value === value) ?? (picked?.value === value ? picked : undefined);

  const idling = searchable && query.trim() === "";
  const source = idling && idleOptions ? idleOptions : options;
  const hidden = idling && !idleOptions && idle === "none";
  const results = hidden ? [] : remote || idling ? source : filterOptions(source, query);
  const visible = results.slice(0, maxVisible);

  function changeQuery(next: string) {
    setQuery(next);
    onQueryChange?.(next);
  }

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) changeQuery("");
  }

  function choose(option: ComboboxOption) {
    setPicked(option);
    onValueChange(option.value, option);
    handleOpenChange(false);
  }

  if (custom) {
    return (
      <div className={cn("flex items-center gap-2", className)}>
        <Input
          id={id}
          value={value}
          onChange={(event) => onValueChange(event.target.value)}
          placeholder={labels.customPlaceholder}
          aria-invalid={invalid}
          disabled={disabled}
          autoFocus
        />
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="shrink-0"
          disabled={disabled}
          aria-label={labels.backToList}
          title={labels.backToList}
          onClick={() => {
            setCustom(false);
            onValueChange("");
          }}
        >
          <Undo2Icon />
        </Button>
      </div>
    );
  }

  return (
    <div className={cn("flex items-center gap-2", className)}>
      <Popover open={open} onOpenChange={handleOpenChange}>
        <PopoverTrigger asChild>
          <button
            type="button"
            id={id}
            role="combobox"
            aria-expanded={open}
            aria-invalid={invalid}
            aria-label={ariaLabel}
            disabled={disabled}
            data-slot="combobox-trigger"
            data-placeholder={selected ? undefined : ""}
            className="flex h-10 w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-input bg-card px-3.5 py-2 text-sm whitespace-nowrap shadow-xs transition-[color,box-shadow] outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 data-[placeholder]:text-muted-foreground dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"
          >
            <span className="flex min-w-0 items-center gap-2">
              {selected?.icon}
              <span className="truncate">{selected ? selected.label : labels.placeholder}</span>
            </span>
            <ChevronDownIcon className={cn("size-4 text-muted-foreground transition-transform", open && "rotate-180")} />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-(--radix-popover-trigger-width) min-w-60 p-0">
          <CommandPrimitive shouldFilter={false} loop label={ariaLabel ?? labels.search}>
            {searchable ? (
              <div className="flex items-center gap-2 border-b border-border px-3">
                <SearchIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <CommandPrimitive.Input
                  value={query}
                  onValueChange={changeQuery}
                  placeholder={labels.search}
                  className="h-10 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                />
                {loading ? <Spinner className="text-muted-foreground" aria-label={labels.loading} /> : null}
              </div>
            ) : null}
            <CommandPrimitive.List className="max-h-64 overflow-y-auto p-1">
              {visible.map((option) => (
                <CommandPrimitive.Item
                  key={option.value}
                  value={option.value}
                  disabled={option.disabled}
                  onSelect={() => choose(option)}
                  className="relative flex cursor-default items-center gap-2 rounded-lg py-2 pr-8 pl-2.5 text-sm outline-hidden select-none data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50 data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"
                >
                  {option.icon}
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate">{option.label}</span>
                    {option.description ? <span className="truncate text-xs text-muted-foreground">{option.description}</span> : null}
                  </span>
                  {option.value === value ? <CheckIcon className="absolute right-2.5 size-4" /> : null}
                </CommandPrimitive.Item>
              ))}
              {hidden ? <p className="px-3 py-6 text-center text-sm text-muted-foreground">{labels.idle}</p> : null}
              {!hidden && !loading && visible.length === 0 ? <p className="px-3 py-6 text-center text-sm text-muted-foreground">{labels.empty}</p> : null}
              {!hidden && loading && visible.length === 0 ? (
                <p className="flex items-center justify-center gap-2 px-3 py-6 text-sm text-muted-foreground">
                  <Spinner /> {labels.loading}
                </p>
              ) : null}
              {allowCustom ? (
                <>
                  <div className="-mx-1 my-1 h-px bg-border" role="separator" />
                  <CommandPrimitive.Item
                    key={CUSTOM_KEY}
                    value={CUSTOM_KEY}
                    onSelect={() => {
                      setCustom(true);
                      setPicked(undefined);
                      onValueChange("");
                      handleOpenChange(false);
                    }}
                    className="flex cursor-default items-center gap-2 rounded-lg py-2 pr-2.5 pl-2.5 text-sm outline-hidden select-none data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"
                  >
                    <PencilLineIcon className="text-muted-foreground" />
                    {labels.custom}
                  </CommandPrimitive.Item>
                </>
              ) : null}
            </CommandPrimitive.List>
          </CommandPrimitive>
        </PopoverContent>
      </Popover>
      {selected?.href ? (
        <Button asChild variant="outline" size="icon" className="shrink-0">
          <a href={selected.href} target="_blank" rel="noopener noreferrer" aria-label={labels.openLink} title={labels.openLink}>
            <ExternalLinkIcon />
          </a>
        </Button>
      ) : null}
    </div>
  );
}

export { Combobox };
