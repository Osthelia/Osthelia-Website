"use client";

import { useState } from "react";

/** Daily screenshot of the project website, falls back to the initials tile when it is unavailable. */
export function ProjectPreview({ slug, initials, alt }: { slug: string; initials: string; alt: string }) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <span className="logo-tile logo-tile--lg" role="img" aria-label={alt}>
        {initials}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- served by our own cached route, no loader needed
    <img className="project-shot" src={`/api/project-preview/${slug}`} alt={alt} width={1280} height={800} loading="lazy" onError={() => setFailed(true)} />
  );
}
