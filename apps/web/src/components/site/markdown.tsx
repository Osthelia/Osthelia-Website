import ReactMarkdown from "react-markdown";
import { cn } from "@/lib/utils";

type Props = { children: string; className?: string };

/** Renders Markdown text. Raw HTML is not interpreted, and links open in a new tab. */
export function Markdown({ children, className }: Props) {
  return (
    <div className={cn("markdown", className)}>
      <ReactMarkdown
        components={{
          a: ({ node: _node, ...props }) => <a {...props} target="_blank" rel="noopener noreferrer" />,
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
