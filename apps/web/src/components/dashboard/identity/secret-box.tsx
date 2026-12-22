"use client";

import { Check, Copy } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@osthelia/dashboard-ui/components/button";

/** A secret that the server only shows once. */
export function SecretBox({ label, value }: { label: string; value: string }) {
  const t = useTranslations("dashboard.identity");
  const [copied, setCopied] = useState(false);
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 rounded-md border border-primary/40 bg-primary/5 px-3 py-2 text-sm">
      <strong>{label}</strong>
      <code className="font-mono break-all">{value}</code>
      <Button
        type="button"
        variant="outline"
        size="icon-sm"
        aria-label={t("copy")}
        title={t("copy")}
        onClick={() => void navigator.clipboard.writeText(value).then(() => setCopied(true))}
      >
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      </Button>
      <span className="w-full text-muted-foreground">{t("copyNow")}</span>
    </div>
  );
}
