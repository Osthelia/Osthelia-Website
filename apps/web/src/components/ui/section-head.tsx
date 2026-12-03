type Props = { id: string; num: string; eyebrow: string; title: string; lead?: string };

export function Eyebrow({ num, children }: { num: string; children: React.ReactNode }) {
  return (
    <p className="eyebrow">
      <span className="num">{num}</span>
      <span className="bar" />
      {children}
    </p>
  );
}

export function SectionHead({ id, num, eyebrow, title, lead }: Props) {
  return (
    <div className="section-head">
      <div className="section-head-title">
        <Eyebrow num={num}>{eyebrow}</Eyebrow>
        <h2 id={id} className="h2">
          {title}
        </h2>
      </div>
      {lead ? <p className="lead">{lead}</p> : null}
    </div>
  );
}
