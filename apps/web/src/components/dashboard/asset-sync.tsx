"use client";

import { DownloadCloud, Loader2, RefreshCw, SearchCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { useSignInAgainToast } from "./sign-in-again";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { planSync, syncAsset } from "@/actions/cdn";
import { useRouter } from "@/i18n/navigation";
import type { CategoryId } from "@/lib/cdn/catalog";
import { Button } from "@osthelia/dashboard-ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@osthelia/dashboard-ui/components/card";
import { ConfirmDialog } from "./confirm-dialog";

type Item = { name: string; label: string; missing: boolean };

/** Fills a category from the API of the game, one element at a time. */
export function AssetSync({ category }: { category: CategoryId }) {
  const t = useTranslations("dashboard.cdn.sync");
  const signInAgain = useSignInAgainToast();
  const router = useRouter();
  const [items, setItems] = useState<Item[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number; current: string } | null>(null);
  const [failed, setFailed] = useState<string[]>([]);
  const [error, setError] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const stopped = useRef(false);

  // Leaving the category stops the run after the current element.
  useEffect(() => {
    stopped.current = false;
    return () => {
      stopped.current = true;
    };
  }, []);

  const busy = checking || !!progress;
  const missing = items?.filter((item) => item.missing) ?? [];

  async function check() {
    setChecking(true);
    setError(false);
    setFailed([]);
    const result = await planSync(category).catch(() => null);
    setChecking(false);
    if (result?.ok) setItems(result.items);
    else if (result?.reason === "stale") signInAgain();
    else setError(true);
  }

  async function run(targets: Item[], force: boolean) {
    setFailed([]);
    const failures: string[] = [];
    for (const [index, item] of targets.entries()) {
      if (stopped.current) break;
      setProgress({ done: index, total: targets.length, current: item.label });
      const result = await syncAsset(category, item.name, force).catch(() => null);
      if (!result?.ok) failures.push(item.label);
      // Every other file would be refused too.
      if (result && !result.ok && result.reason === "stale") {
        signInAgain();
        break;
      }
    }
    router.refresh();
    if (stopped.current) return;
    setProgress(null);
    setFailed(failures);
    setItems(null);
    if (failures.length === 0) toast.success(t("done", { count: targets.length }));
    else toast.error(t("partial", { count: failures.length }));
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("title")}</CardTitle>
        <CardDescription>{t("lead")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="outline" onClick={check} disabled={busy}>
            {checking ? <Loader2 className="animate-spin" aria-hidden="true" /> : <SearchCheck aria-hidden="true" />}
            {checking ? t("checking") : t("check")}
          </Button>
          {items ? (
            <>
              <Button type="button" onClick={() => run(missing, false)} disabled={busy || missing.length === 0}>
                <DownloadCloud aria-hidden="true" />
                {t("importMissing", { count: missing.length })}
              </Button>
              <Button type="button" variant="outline" onClick={() => setConfirming(true)} disabled={busy || items.length === 0}>
                <RefreshCw aria-hidden="true" />
                {t("updateAll")}
              </Button>
            </>
          ) : null}
        </div>

        {items && !progress ? (
          <p className="text-sm text-muted-foreground" role="status">
            {missing.length === 0 ? t("upToDate", { total: items.length }) : t("missingList", { names: missing.map((item) => item.label).join(", ") })}
          </p>
        ) : null}

        {progress ? (
          <div className="flex flex-col gap-2" role="status">
            <div className="flex items-center gap-2 text-sm">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              {t("progress", { done: progress.done, total: progress.total, name: progress.current })}
            </div>
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={progress.total}
              aria-valuenow={progress.done}
              className="h-2 overflow-hidden rounded-full bg-muted"
            >
              <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
            </div>
          </div>
        ) : null}

        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {t("checkFailed")}
          </p>
        ) : null}
        {failed.length > 0 ? (
          <p role="alert" className="text-sm text-destructive">
            {t("failedList", { names: failed.join(", ") })}
          </p>
        ) : null}

        <ConfirmDialog
          open={confirming}
          title={t("confirmTitle")}
          body={t("confirmBody", { count: items?.length ?? 0 })}
          confirmLabel={t("updateAll")}
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            void run(items ?? [], true);
          }}
        />
      </CardContent>
    </Card>
  );
}
