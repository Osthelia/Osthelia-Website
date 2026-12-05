"use client";

import { useState } from "react";

/** Round avatar, falls back to the initials when the image is missing or fails to load. */
export function Avatar({ name, src }: { name: string; src: string | null }) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <span className="avatar avatar--fallback" role="img" aria-label={name}>
        {name.slice(0, 2)}
      </span>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element -- external avatars of changing hosts, not worth an image loader
  return <img className="avatar" src={src} alt="" width={72} height={72} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
}
