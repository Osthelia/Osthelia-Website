"use client";

import { useEffect } from "react";
import { DatabaseZap } from "lucide-react";
import { useTranslations } from "next-intl";
import { captureBoundaryError } from "@/lib/monitoring/capture-boundary-error";
import { Button } from "@osthelia/dashboard-ui/components/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@osthelia/dashboard-ui/components/empty";

export default function DashboardError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    captureBoundaryError(error);
  }, [error]);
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
