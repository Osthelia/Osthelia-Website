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

export function BrandMark({ className = "brand-mark" }: { className?: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <FallbackMark className={className} />;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img className={className} src="https://cdn.osthelia.org/Osthelia/logo/black/250x250.webp" alt="" width={32} height={32} onError={() => setFailed(true)} />
  );
}

export function Brand() {
  const t = useTranslations("common");
  return (
    <Link className="brand" href="/" aria-label={t("brandHome")}>
      <BrandMark />
      <span className="brand-name">Osthelia</span>
    </Link>
  );
}
