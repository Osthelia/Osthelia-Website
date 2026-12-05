import { TriangleAlert, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { PageHead } from "@/components/ui/page-head";
import { SectionHead } from "@/components/ui/section-head";
import { cn } from "@/lib/utils";

export type ProjectCard = { key: string; icon: LucideIcon; title: string; body: string };

/** Page shell shared by every project page. */
export function ProjectShell({ eyebrow, title, lead, children }: { eyebrow: string; title: string; lead: string; children: ReactNode }) {
  return (
    <section className="section">
      <div className="container">
        <PageHead eyebrow={eyebrow} title={title} lead={lead} />
        {children}
      </div>
    </section>
  );
}

type SectionProps = { id: string; num: string; eyebrow: string; title: string; lead?: string; children: ReactNode };

/** Numbered section with its heading. */
export function ProjectSection({ id, num, eyebrow, title, lead, children }: SectionProps) {
  return (
    <div className="project-block">
      <SectionHead id={id} num={num} eyebrow={eyebrow} title={title} lead={lead} />
      {children}
    </div>
  );
}

export function ProjectText({ paragraphs }: { paragraphs: string[] }) {
  return (
    <div className="legal-body">
      {paragraphs.map((text) => (
        <p className="muted" key={text}>
          {text}
        </p>
      ))}
    </div>
  );
}

export function CardGrid({ cards }: { cards: ProjectCard[] }) {
  return (
    <div className="grid-4">
      {cards.map(({ key, icon: Icon, title, body }, index) => (
        <article className="card value-card" key={key}>
          <span className={cn("value-icon", index % 2 === 1 && "value-icon--rose")}>
            <Icon aria-hidden="true" strokeWidth={1.6} />
          </span>
          <h3 className="h3">{title}</h3>
          <p>{body}</p>
        </article>
      ))}
    </div>
  );
}

export function CtaBand({ title, body, children }: { title: string; body: string; children: ReactNode }) {
  return (
    <div className="partner-band">
      <div className="band-grid" aria-hidden="true" />
      <div>
        <h2 className="h3">{title}</h2>
        <p>{body}</p>
      </div>
      <div className="cta-row">{children}</div>
    </div>
  );
}

export function ReworkNotice({ title, body }: { title: string; body: string }) {
  return (
    <div className="project-warning" role="note">
      <TriangleAlert aria-hidden="true" strokeWidth={1.6} />
      <div>
        <h2 className="h3">{title}</h2>
        <p>{body}</p>
      </div>
    </div>
  );
}
