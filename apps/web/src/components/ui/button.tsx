import type { ComponentProps } from "react";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

type Variant = "primary" | "secondary" | "dark";

/** Pill button for actions (not navigation). */
export function Button({
  variant = "primary",
  small,
  className,
  type = "button",
  ...props
}: { variant?: Variant; small?: boolean } & ComponentProps<"button">) {
  return <button type={type} className={cn("btn", `btn--${variant}`, small && "btn--sm", className)} {...props} />;
}

/** Pill button rendered as a link: internal paths use the locale-aware Link, absolute URLs open in a new tab. */
export function ButtonLink({
  href,
  variant = "primary",
  small,
  className,
  children,
  ...props
}: { href: string; variant?: Variant; small?: boolean } & Omit<ComponentProps<"a">, "href">) {
  const classes = cn("btn", `btn--${variant}`, small && "btn--sm", className);
  if (/^https?:\/\//.test(href)) {
    return (
      <a href={href} className={classes} target="_blank" rel="noopener noreferrer" {...props}>
        {children}
      </a>
    );
  }
  return (
    <Link href={href} className={classes} {...props}>
      {children}
    </Link>
  );
}
