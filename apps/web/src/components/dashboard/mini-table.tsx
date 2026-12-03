import { ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { Button } from "@osthelia/dashboard-ui/components/button";
import { cn } from "@osthelia/dashboard-ui/lib/utils";

export type MiniTableRow = {
  id: string;
  href?: string;
  /** Open the link in a new tab. */
  external?: boolean;
  /** First line, usually a logo and a name on the left and a date on the right. */
  top: { start: React.ReactNode; end?: React.ReactNode };
  /** Second line, usually a badge on the left and a secondary info on the right. */
  bottom?: { start?: React.ReactNode; end?: React.ReactNode };
};

type MiniTableProps = {
  /** Plain heading, ignored when `tabs` is given. */
  title?: string;
  tabs?: { key: string; label: string }[];
  activeTab?: string;
  onTabChange?: (key: string) => void;
  rows: MiniTableRow[];
  empty: string;
  pagination?: { page: number; totalPages: number; total: number; onPageChange: (page: number) => void };
  className?: string;
};

const ROW = "block border-b px-4 py-3 text-left transition-colors last:border-0";

function RowContent({ row }: { row: MiniTableRow }) {
  return (
    <>
      <div className="flex min-h-5 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">{row.top.start}</div>
        {row.top.end ? <span className="flex shrink-0 items-center gap-1.5 text-[11px] text-muted-foreground">{row.top.end}</span> : null}
      </div>
      {row.bottom ? (
        <div className="mt-2 flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center">{row.bottom.start}</span>
          {row.bottom.end ? <span className="shrink-0 text-[11px] text-muted-foreground">{row.bottom.end}</span> : null}
        </div>
      ) : null}
    </>
  );
}

/** Colored tag, e.g. a region or a status. Any CSS color, the primary color by default. */
export function MiniBadge({ children, color = "var(--primary)" }: { children: React.ReactNode; color?: string }) {
  return (
    <span
      className="inline-block max-w-full truncate rounded-md px-2 py-0.5 text-[10px] font-black tracking-widest uppercase"
      style={{ color, background: `color-mix(in srgb, ${color} 12%, transparent)` }}
    >
      {children}
    </span>
  );
}

/** Small colored dot, green when active and red otherwise. */
export function StatusDot({ active, label }: { active: boolean; label: string }) {
  return <span role="img" aria-label={label} title={label} className={cn("size-1.5 shrink-0 rounded-full", active ? "bg-success" : "bg-destructive")} />;
}

/** Micro table: a header (title or tabs), stacked two line rows, an empty state and an optional pagination. */
export function MiniTable({ title, tabs, activeTab, onTabChange, rows, empty, pagination, className }: MiniTableProps) {
  const t = useTranslations("dashboard.widgets");
  return (
    <div className={cn("flex flex-col overflow-hidden rounded-2xl border border-border/60 bg-card shadow-soft", className)}>
      <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
        {tabs ? (
          tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => onTabChange?.(tab.key)}
              aria-pressed={activeTab === tab.key}
              className={cn(
                "cursor-pointer rounded text-[11px] font-bold tracking-widest uppercase transition-all outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 active:scale-95",
                activeTab === tab.key ? "text-primary" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {tab.label}
            </button>
          ))
        ) : (
          <h2 className="text-[11px] font-bold tracking-widest text-muted-foreground uppercase">{title}</h2>
        )}
      </div>

      {rows.length === 0 ? (
        <p className="px-4 py-6 text-center text-xs text-muted-foreground">{empty}</p>
      ) : (
        <div>
          {rows.map((row) => {
            if (!row.href) {
              return (
                <div key={row.id} className={ROW}>
                  <RowContent row={row} />
                </div>
              );
            }
            const classes = cn(ROW, "outline-none hover:bg-muted/50 focus-visible:bg-muted/50 active:bg-muted");
            return row.external ? (
              <a key={row.id} href={row.href} target="_blank" rel="noopener noreferrer" className={classes}>
                <RowContent row={row} />
              </a>
            ) : (
              <Link key={row.id} href={row.href} className={classes}>
                <RowContent row={row} />
              </Link>
            );
          })}
        </div>
      )}

      {pagination && pagination.totalPages > 1 ? (
        <div className="flex items-center justify-between gap-4 border-t px-4 py-2">
          <span className="text-sm text-muted-foreground">{pagination.total}</span>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="icon-sm"
              aria-label={t("previous")}
              disabled={pagination.page <= 1}
              onClick={() => pagination.onPageChange(pagination.page - 1)}
            >
              <ChevronLeft />
            </Button>
            <span className="text-sm text-muted-foreground">
              {pagination.page} / {pagination.totalPages}
            </span>
            <Button
              variant="outline"
              size="icon-sm"
              aria-label={t("next")}
              disabled={pagination.page >= pagination.totalPages}
              onClick={() => pagination.onPageChange(pagination.page + 1)}
            >
              <ChevronRight />
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
