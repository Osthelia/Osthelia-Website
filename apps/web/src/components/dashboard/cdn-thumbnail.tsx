"use client";

import { ImageIcon } from "lucide-react";
import { Logo } from "./logo";

export type CdnFile = { preview: string; url: string; updatedAt: string };

/** Picture of a CDN file, opening its public address. A missing file shows the placeholder only. */
export function CdnThumbnail({ name, file, label, dark }: { name: string; file: CdnFile | undefined; label: string; dark?: boolean }) {
  const picture = (
    <Logo
      key={file?.preview}
      name={name}
      src={file?.preview ?? null}
      icon={ImageIcon}
      square
      className={dark ? "size-12 border border-border bg-neutral-800 text-neutral-300" : "size-12 border border-border"}
    />
  );
  if (!file) return <span title={label}>{picture}</span>;
  return (
    <a
      href={file.url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label}
      title={label}
      className="inline-flex rounded-lg transition-all outline-none hover:ring-2 hover:ring-ring/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 active:scale-95"
    >
      {picture}
    </a>
  );
}
