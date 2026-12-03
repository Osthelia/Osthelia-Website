"use client";

import { CheckIcon, MonitorIcon, MoonIcon, SunIcon } from "lucide-react";

import { Button } from "@osthelia/dashboard-ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@osthelia/dashboard-ui/components/dropdown-menu";
import { useTheme } from "@osthelia/dashboard-ui/components/theme-provider";
import type { Theme } from "@osthelia/dashboard-ui/lib/theme";

type ThemeToggleProps = {
  /** Accessible name of the button. */
  label: string;
  /** Translated name of each option. */
  labels: Record<Theme, string>;
};

const OPTIONS: { value: Theme; icon: typeof SunIcon }[] = [
  { value: "light", icon: SunIcon },
  { value: "dark", icon: MoonIcon },
  { value: "system", icon: MonitorIcon },
];

function ThemeToggle({ label, labels }: ThemeToggleProps) {
  const { theme, setTheme } = useTheme();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="icon" aria-label={label}>
          {/* Both icons are rendered and swapped by CSS, so the server and client markup always match. */}
          <SunIcon className="dark:hidden" aria-hidden="true" />
          <MoonIcon className="hidden dark:block" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {OPTIONS.map(({ value, icon: Icon }) => (
          <DropdownMenuItem key={value} onSelect={() => setTheme(value)}>
            <Icon aria-hidden="true" />
            {labels[value]}
            {theme === value ? <CheckIcon className="ml-auto" aria-hidden="true" /> : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export { ThemeToggle };
