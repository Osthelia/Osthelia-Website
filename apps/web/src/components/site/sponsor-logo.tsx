"use client";

import { useState } from "react";

/** Sponsor logo, falls back to the sponsor name when the picture is missing or fails to load. */
export function SponsorLogo({ name, src, alt }: { name: string; src: string | null; alt: string }) {
  const [failed, setFailed] = useState(false);
  const showImage = src && !failed;
  return (
    <div className="sponsor-logo" role="img" aria-label={alt}>
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element -- external logos of changing hosts, not worth an image loader
        <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      ) : (
        name
      )}
    </div>
  );
}
