import { Eyebrow } from "./section-head";

/** Title block at the top of a content page. */
export function PageHead({ eyebrow, title, lead }: { eyebrow: string; title: string; lead?: string }) {
  return (
    <header className="page-head">
      <Eyebrow num="··">{eyebrow}</Eyebrow>
      <h1 className="h1">{title}</h1>
      {lead ? <p className="lead">{lead}</p> : null}
    </header>
  );
}
