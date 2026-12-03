"use client";

import { useState } from "react";
import { GlobeIcon } from "lucide-react";
import { cn } from "@osthelia/dashboard-ui/lib/utils";
import { Logo } from "./logo";

/** Round logo with an initials fallback, sized for a select option. */
export function OptionLogo({ name, src }: { name: string; src: string | null }) {
  return <Logo name={name} src={src} className="size-5" />;
}

/** Country flag from its ISO 3166-1 alpha-2 code, with a globe when the image is missing. */
export function OptionFlag({ code, className }: { code: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <GlobeIcon className={cn("size-4 text-muted-foreground", className)} aria-hidden="true" />;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- tiny external flag, not worth an image loader
    <img
      src={`https://flagcdn.com/w40/${code.toLowerCase()}.png`}
      alt=""
      className={cn("h-3.5 w-5 shrink-0 rounded-[3px] object-cover shadow-xs", className)}
      onError={() => setFailed(true)}
    />
  );
}
