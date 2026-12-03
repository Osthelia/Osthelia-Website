"use client";

import { DatabaseZap } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@osthelia/dashboard-ui/components/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@osthelia/dashboard-ui/components/empty";

export default function DashboardError({ reset }: { error: Error; reset: () => void }) {
  const t = useTranslations("dashboard.error");
  return (
    <Empty className="border">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <DatabaseZap aria-hidden="true" />
        </EmptyMedia>
        <EmptyTitle>{t("title")}</EmptyTitle>
        <EmptyDescription>{t("body")}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button onClick={reset}>{t("retry")}</Button>
      </EmptyContent>
    </Empty>
  );
}
