"use client";

import { useState } from "react";
import { cn } from "@osthelia/dashboard-ui/lib/utils";

type LogoProps = {
  name: string;
  src: string | null;
  className?: string;
  /** Placeholder shown instead of the initials when the picture is missing or fails to load. */
  icon?: React.ElementType;
  /** Rounded square instead of a circle, for organizations and projects. */
  square?: boolean;
};

/** Picture that is replaced by an icon (when given) or the initials when the URL is missing or fails to load. Never both. */
export function Logo({ name, src, className, icon: Icon, square }: LogoProps) {
  const [failed, setFailed] = useState(false);
  const showImage = src && !failed;
  return (
    <span
      data-slot="logo"
      className={cn(
        "relative flex size-8 shrink-0 items-center justify-center overflow-hidden select-none",
        square ? "rounded-lg" : "rounded-full",
        !showImage && "bg-accent text-xs font-medium text-accent-foreground uppercase",
        className,
      )}
    >
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element -- external logos of changing hosts, not worth an image loader
        <img src={src} alt="" loading="lazy" className="aspect-square size-full object-cover" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      ) : Icon ? (
        <Icon className="size-1/2" aria-hidden="true" />
      ) : (
        name.slice(0, 2)
      )}
    </span>
  );
}
