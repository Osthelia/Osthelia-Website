import { headers } from "next/headers";
import { DashboardSettingsProvider } from "./settings-provider";
import type { AppLocale } from "@/i18n/routing";
import { Toaster } from "@osthelia/dashboard-ui/components/sonner";
import { ThemeProvider } from "@osthelia/dashboard-ui/components/theme-provider";
import { UiLabelsProvider } from "@osthelia/dashboard-ui/components/ui-labels-provider";
import { densityInitScript } from "@osthelia/dashboard-ui/lib/density";
import { uiLabels } from "@osthelia/dashboard-ui/lib/labels";
import { themeInitScript } from "@osthelia/dashboard-ui/lib/theme";

/** Theme, texts and toasts of every page built with the dashboard components. */
export async function DashboardProviders({ locale, children }: { locale: string; children: React.ReactNode }) {
  return (
    <ThemeProvider>
      <UiLabelsProvider labels={uiLabels[locale as AppLocale]}>
        <DashboardSettingsProvider>
          <script nonce={(await headers()).get("x-nonce") ?? undefined} dangerouslySetInnerHTML={{ __html: themeInitScript + densityInitScript }} />
          <div className="dui-root min-h-svh bg-background text-foreground">
            {children}
            <Toaster position="bottom-right" />
          </div>
        </DashboardSettingsProvider>
      </UiLabelsProvider>
    </ThemeProvider>
  );
}
