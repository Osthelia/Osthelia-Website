"use client";

import {
  Activity,
  Building2,
  ArrowUpRight,
  Briefcase,
  Globe,
  HandCoins,
  Handshake,
  Images,
  KeyRound,
  LayoutDashboard,
  Leaf,
  Newspaper,
  ShieldCheck,
  UserRound,
  UsersRound,
  Contact,
  type LucideIcon,
} from "lucide-react";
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

const ITEMS: { href: string; key: "overview" | "team" | "sponsors" | "news" | "positions" | "finance" | "cdn" | "carbon"; icon: LucideIcon }[] = [
  { href: "/dashboard", key: "overview", icon: LayoutDashboard },
  { href: "/dashboard/team", key: "team", icon: Contact },
  { href: "/dashboard/sponsors", key: "sponsors", icon: Handshake },
  { href: "/dashboard/news", key: "news", icon: Newspaper },
  { href: "/dashboard/positions", key: "positions", icon: Briefcase },
  { href: "/dashboard/finance", key: "finance", icon: HandCoins },
  { href: "/dashboard/cdn", key: "cdn", icon: Images },
  { href: "/dashboard/carbon", key: "carbon", icon: Leaf },
];

const IDENTITY_ITEMS: { href: string; key: "accounts" | "admins" | "groups" | "claims" | "sites" | "clients" | "activity"; icon: LucideIcon }[] = [
  { href: "/dashboard/accounts", key: "accounts", icon: UserRound },
  { href: "/dashboard/admins", key: "admins", icon: ShieldCheck },
  { href: "/dashboard/groups", key: "groups", icon: UsersRound },
  { href: "/dashboard/organization-claims", key: "claims", icon: Building2 },
  { href: "/dashboard/sites", key: "sites", icon: Globe },
  { href: "/dashboard/clients", key: "clients", icon: KeyRound },
  { href: "/dashboard/activity", key: "activity", icon: Activity },
];

export function AppSidebar() {
  const t = useTranslations("dashboard.nav");
  const pathname = usePathname();
  const { setOpenMobile } = useSidebar();
  const identity = useTranslations("dashboard.identity");
  const groups = [
    { label: t("manage"), items: ITEMS.map((item) => ({ ...item, title: t(item.key) })) },
    { label: identity("navTitle"), items: IDENTITY_ITEMS.map((item) => ({ ...item, title: identity(`nav.${item.key}`) })) },
  ];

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
        {groups.map(({ label, items }) => (
          <SidebarCollapsibleGroup key={label} label={label}>
            <SidebarGroupContent>
              <SidebarMenu>
                {items.map(({ href, title, icon: Icon }) => {
                  const active = href === "/dashboard" ? pathname === href : pathname.startsWith(href);
                  return (
                    <SidebarMenuItem key={href}>
                      <SidebarMenuButton asChild isActive={active} tooltip={title}>
                        <Link href={href} aria-current={active ? "page" : undefined} onClick={() => setOpenMobile(false)}>
                          <SidebarMenuIcon>
                            <Icon />
                          </SidebarMenuIcon>
                          <span>{title}</span>
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarCollapsibleGroup>
        ))}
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
