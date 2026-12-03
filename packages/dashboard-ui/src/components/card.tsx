import * as React from "react";
import { cn } from "@osthelia/dashboard-ui/lib/utils";
import { IconTile, type IconTileProps } from "@osthelia/dashboard-ui/components/icon-tile";

function Card({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card"
      className={cn("flex flex-col gap-6 rounded-2xl border border-border/60 bg-card py-6 text-card-foreground shadow-soft", className)}
      {...props}
    />
  );
}

function CardHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-header"
      className={cn(
        "@container/card-header grid auto-rows-min grid-rows-[auto_auto] items-start gap-1.5 px-6 has-data-[slot=card-action]:grid-cols-[1fr_auto] [.border-b]:pb-6",
        className,
      )}
      {...props}
    />
  );
}

function CardTitle({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="card-title" className={cn("leading-none font-semibold tracking-tight", className)} {...props} />;
}

function CardDescription({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="card-description" className={cn("text-sm text-muted-foreground", className)} {...props} />;
}

function CardAction({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="card-action" className={cn("col-start-2 row-span-2 row-start-1 self-start justify-self-end", className)} {...props} />;
}

/** Accent icon on the right of the card header. */
function CardIcon({ icon: Icon, tone, className }: { icon: React.ElementType } & Pick<IconTileProps, "tone" | "className">) {
  return (
    <CardAction>
      <IconTile tone={tone} className={className}>
        <Icon />
      </IconTile>
    </CardAction>
  );
}

function CardContent({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="card-content" className={cn("px-6", className)} {...props} />;
}

function CardFooter({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="card-footer" className={cn("flex items-center px-6 [.border-t]:pt-6", className)} {...props} />;
}

type StatCardProps = {
  label: string;
  value: React.ReactNode;
  icon: React.ElementType;
  tone?: IconTileProps["tone"];
  /** Small line under the value, e.g. a trend. */
  footer?: React.ReactNode;
  className?: string;
};

/** Metric card: label and value on the left, accent icon on the right. */
function StatCard({ label, value, icon, tone, footer, className }: StatCardProps) {
  return (
    <Card className={cn("gap-3 py-5", className)}>
      <CardHeader>
        <CardDescription className="text-xs font-semibold tracking-wide uppercase">{label}</CardDescription>
        <CardTitle className="text-2xl leading-tight tabular-nums">{value}</CardTitle>
        <CardIcon icon={icon} tone={tone} />
      </CardHeader>
      {footer ? <CardContent className="text-xs text-muted-foreground">{footer}</CardContent> : null}
    </Card>
  );
}

export { Card, CardHeader, CardFooter, CardTitle, CardAction, CardIcon, CardDescription, CardContent, StatCard };
