import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import { AppSidebar } from "@/components/dashboard/app-sidebar";
import { DashboardProviders } from "@/components/dashboard/dashboard-providers";
import { SettingsMenu } from "@/components/dashboard/settings-menu";
import { requireDashboardAccess } from "@/lib/dashboard/access";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@osthelia/dashboard-ui/components/sidebar";

// Every page reads the database, so nothing here is rendered at build time.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Dashboard", robots: { index: false, follow: false } };

export default async function DashboardLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireDashboardAccess();

  return (
    <DashboardProviders locale={locale}>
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
    </DashboardProviders>
  );
}
