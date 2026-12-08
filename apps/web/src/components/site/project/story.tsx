import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

type Entry = { key: string; title: string; body: string };

/** In page navigation to the sections of a long project page. */
export function ProjectToc({ label, items }: { label: string; items: { id: string; label: string }[] }) {
  return (
    <nav className="project-toc" aria-label={label}>
      <ol>
        {items.map((item) => (
          <li key={item.id}>
            <a className="chip" href={`#${item.id}`}>
              {item.label}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function FactStrip({ label, facts }: { label: string; facts: { key: string; value: string; label: string }[] }) {
  return (
    <dl className="stats project-facts" aria-label={label}>
      {facts.map((fact) => (
        <div className="stat" key={fact.key}>
          <dt>{fact.label}</dt>
          <dd>{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Borderless grid of short entries, lighter than cards. */
export function FeatureList({ items }: { items: (Entry & { icon: LucideIcon })[] }) {
  return (
    <ul className="feature-list">
      {items.map(({ key, icon: Icon, title, body }) => (
        <li key={key}>
          <Icon aria-hidden="true" strokeWidth={1.6} />
          <h3 className="h3">{title}</h3>
          <p>{body}</p>
        </li>
      ))}
    </ul>
  );
}

type SpotlightProps = { tag: string; title: string; needLabel: string; need: string; note: string; steps: Entry[]; children?: ReactNode };

/** One tool: the need it answers on one side, its steps in order on the other. */
export function ToolSpotlight({ tag, title, needLabel, need, note, steps, children }: SpotlightProps) {
  return (
    <article className="card tool-spotlight">
      <div className="tool-intro">
        <span className="tag tag--accent">{tag}</span>
        <h3 className="h3">{title}</h3>
        <p>
          <strong>{needLabel}</strong>
          {need}
        </p>
        <p className="tool-note">{note}</p>
        {children}
      </div>
      <ol className="flow">
        {steps.map((step) => (
          <li key={step.key}>
            <h4>{step.title}</h4>
            <p>{step.body}</p>
          </li>
        ))}
      </ol>
    </article>
  );
}

type StatusItem = Entry & { status: string; pending?: boolean; action?: ReactNode };

/** Cards flagged with their state, `pending` marks what is not available or not settled yet. */
export function StatusCards({ items }: { items: StatusItem[] }) {
  return (
    <div className="grid-3">
      {items.map((item) => (
        <article className="card access-card" key={item.key}>
          <span className={item.pending ? "tag tag--rose" : "tag tag--accent"}>{item.status}</span>
          <h3 className="h3">{item.title}</h3>
          <p>{item.body}</p>
          {item.action}
        </article>
      ))}
    </div>
  );
}

type CompareProps = { caption: string; head: [string, string, string]; rows: { key: string; topic: string; before: string; after: string }[] };

export function CompareTable({ caption, head, rows }: CompareProps) {
  return (
    <div className="compare">
      <table>
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {head.map((cell) => (
              <th scope="col" key={cell}>
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              <th scope="row">{row.topic}</th>
              <td data-label={head[1]}>{row.before}</td>
              <td data-label={head[2]}>{row.after}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Timeline({ items }: { items: (Entry & { date: string })[] }) {
  return (
    <ol className="timeline">
      {items.map((item) => (
        <li key={item.key}>
          <span className="mono">{item.date}</span>
          <h4>{item.title}</h4>
          <p>{item.body}</p>
        </li>
      ))}
    </ol>
  );
}
