import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@osthelia/dashboard-ui/lib/utils";

const iconTileVariants = cva(
  "inline-flex shrink-0 items-center justify-center text-white shadow-sm [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-1/2",
  {
    variants: {
      tone: {
        primary: "bg-linear-to-br from-gradient-from to-gradient-to",
        success: "bg-linear-to-br from-success to-success/70",
        info: "bg-linear-to-br from-info to-info/70",
        warning: "bg-linear-to-br from-warning to-warning/70",
        destructive: "bg-linear-to-br from-destructive to-destructive/70",
      },
      size: {
        sm: "size-8 rounded-lg",
        default: "size-12 rounded-xl",
        lg: "size-14 rounded-2xl",
      },
    },
    defaultVariants: { tone: "primary", size: "default" },
  },
);

type IconTileProps = React.ComponentProps<"span"> & VariantProps<typeof iconTileVariants>;

/** Gradient square holding an icon, the accent used on cards and the sidebar. */
function IconTile({ className, tone, size, ...props }: IconTileProps) {
  return <span data-slot="icon-tile" aria-hidden="true" className={cn(iconTileVariants({ tone, size }), className)} {...props} />;
}

export { IconTile, iconTileVariants };
export type { IconTileProps };
