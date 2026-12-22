"use client";

import { ArrowUpRight, Briefcase, HandCoins, Handshake, Images, LayoutDashboard, Leaf, Newspaper, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarCollapsibleGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuIcon,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@osthelia/dashboard-ui/components/sidebar";

const ITEMS: { href: string; key: "overview" | "sponsors" | "news" | "positions" | "finance" | "cdn" | "carbon"; icon: LucideIcon }[] = [
  { href: "/dashboard", key: "overview", icon: LayoutDashboard },
  { href: "/dashboard/sponsors", key: "sponsors", icon: Handshake },
  { href: "/dashboard/news", key: "news", icon: Newspaper },
  { href: "/dashboard/positions", key: "positions", icon: Briefcase },
  { href: "/dashboard/finance", key: "finance", icon: HandCoins },
  { href: "/dashboard/cdn", key: "cdn", icon: Images },
  { href: "/dashboard/carbon", key: "carbon", icon: Leaf },
];

export function AppSidebar() {
  const t = useTranslations("dashboard.nav");
  const pathname = usePathname();
  const { setOpenMobile } = useSidebar();

  return (
    <Sidebar collapsible="icon" variant="floating">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" asChild tooltip="Osthelia">
              <Link href="/dashboard" onClick={() => setOpenMobile(false)}>
                {/* eslint-disable-next-line @next/next/no-img-element -- small static logo */}
                <img src="https://cdn.osthelia.org/Osthelia/logo/black/250x250.webp" alt="" className="size-9 rounded-xl" />
                <div className="grid flex-1 text-left leading-tight">
                  <span className="truncate font-semibold text-sidebar-foreground">Osthelia</span>
                  <span className="truncate text-xs text-muted-foreground">{t("title")}</span>
                </div>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarCollapsibleGroup label={t("manage")}>
          <SidebarGroupContent>
            <SidebarMenu>
              {ITEMS.map(({ href, key, icon: Icon }) => {
                const active = href === "/dashboard" ? pathname === href : pathname.startsWith(href);
                return (
                  <SidebarMenuItem key={href}>
                    <SidebarMenuButton asChild isActive={active} tooltip={t(key)}>
                      <Link href={href} aria-current={active ? "page" : undefined} onClick={() => setOpenMobile(false)}>
                        <SidebarMenuIcon>
                          <Icon />
                        </SidebarMenuIcon>
                        <span>{t(key)}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarCollapsibleGroup>
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild tooltip={t("backToSite")}>
              <Link href="/">
                <SidebarMenuIcon>
                  <ArrowUpRight />
                </SidebarMenuIcon>
                <span>{t("backToSite")}</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
