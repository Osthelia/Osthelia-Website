import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { AppSidebar } from "@/components/dashboard/app-sidebar";
import { SettingsMenu } from "@/components/dashboard/settings-menu";
import { DashboardSettingsProvider } from "@/components/dashboard/settings-provider";
import type { AppLocale } from "@/i18n/routing";
import { isDashboardEnabled } from "@/lib/dashboard/access";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@osthelia/dashboard-ui/components/sidebar";
import { Toaster } from "@osthelia/dashboard-ui/components/sonner";
import { ThemeProvider } from "@osthelia/dashboard-ui/components/theme-provider";
import { UiLabelsProvider } from "@osthelia/dashboard-ui/components/ui-labels-provider";
import { densityInitScript } from "@osthelia/dashboard-ui/lib/density";
import { uiLabels } from "@osthelia/dashboard-ui/lib/labels";
import { themeInitScript } from "@osthelia/dashboard-ui/lib/theme";

// Every page reads the database, so nothing here is rendered at build time.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Dashboard", robots: { index: false, follow: false } };

export default async function DashboardLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  if (!isDashboardEnabled()) notFound();

  return (
    <ThemeProvider>
      <UiLabelsProvider labels={uiLabels[locale as AppLocale]}>
        <DashboardSettingsProvider>
          <script nonce={(await headers()).get("x-nonce") ?? undefined} dangerouslySetInnerHTML={{ __html: themeInitScript + densityInitScript }} />
          <div className="dui-root min-h-svh bg-background text-foreground">
            <SidebarProvider>
              <AppSidebar />
              <SidebarInset className="min-w-0 bg-transparent">
                <header data-slot="dashboard-header" className="sticky top-0 z-10 flex h-16 items-center gap-2 bg-background/80 px-4 backdrop-blur md:px-6">
                  <SidebarTrigger />
                  <div className="ml-auto">
                    <SettingsMenu />
                  </div>
                </header>
                <main data-slot="dashboard-main" className="flex flex-1 flex-col gap-6 p-4 pt-2 md:p-6 md:pt-2">
                  {children}
                </main>
              </SidebarInset>
            </SidebarProvider>
            <Toaster position="bottom-right" />
          </div>
        </DashboardSettingsProvider>
      </UiLabelsProvider>
    </ThemeProvider>
  );
}
