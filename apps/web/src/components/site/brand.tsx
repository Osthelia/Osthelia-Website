"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Link } from "@/i18n/navigation";

function FallbackMark({ className }: { className: string }) {
  return (
    <svg className={className} viewBox="0 0 32 32" width="32" height="32" aria-hidden="true">
      <circle cx="16" cy="16" r="11.5" fill="none" stroke="#6e35c8" strokeWidth="2.5" />
      <circle cx="16" cy="16" r="4.5" fill="#f17fd8" />
    </svg>
  );
}

/** `variant` is the color of the logo details: "black" on light backgrounds, "white" on dark ones. */
type LogoVariant = "black" | "white";

export function BrandMark({ className = "brand-mark", variant = "black" }: { className?: string; variant?: LogoVariant }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <FallbackMark className={className} />;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className={className}
      src={`https://cdn.osthelia.org/Osthelia/logo/${variant}/250x250.webp`}
      alt=""
      width={32}
      height={32}
      onError={() => setFailed(true)}
    />
  );
}

export function Brand({ variant }: { variant?: LogoVariant }) {
  const t = useTranslations("common");
  return (
    <Link className="brand" href="/" aria-label={t("brandHome")}>
      <BrandMark variant={variant} />
      <span className="brand-name">Osthelia</span>
    </Link>
  );
}
