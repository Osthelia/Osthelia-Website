import { ArrowUpRight } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import type { CarbonActionRow } from "@osthelia/db";
import { actionStatus } from "@/lib/carbon/summary";
import { carbonTitle } from "@/lib/carbon/title";
import { sortSources } from "./providers";
import { ProviderName } from "./shared";

/** What each provider does, with its source and whether we deduct it. */
export function ProviderActions({ actions, today }: { actions: CarbonActionRow[]; today: string }) {
  const t = useTranslations("ecology");
  const locale = useLocale();
  const format = useFormatter();
  const date = (day: string) => format.dateTime(new Date(day), { dateStyle: "medium", timeZone: "UTC" });

  return (
    <div className="grid-3">
      {sortSources(actions.map((action) => action.source)).map((source) => (
        <article className="card" key={source}>
          <h3 className="h3">
            <ProviderName source={source} />
          </h3>
          <ul className="mt-3 flex flex-col gap-4">
            {actions
              .filter((action) => action.source === source)
              .map((action) => (
                <li key={action.id}>
                  <span className="tag">{action.percent === null ? t("actions.notDeducted") : t("actions.deducted", { percent: action.percent })}</span>
                  {actionStatus(action, today) === "active" ? null : <span className="tag ml-2">{t(`actions.${actionStatus(action, today)}`)}</span>}
                  <p className="muted mt-2 text-sm">
                    {action.validTo
                      ? t("actions.period", { from: date(action.validFrom), to: date(action.validTo) })
                      : t("actions.since", { from: date(action.validFrom) })}
                  </p>
                  <p className="muted mt-2">{carbonTitle(action, locale)}</p>
                  <a className="mt-1 inline-flex items-center gap-1 text-sm active:opacity-70" href={action.url} target="_blank" rel="noopener noreferrer">
                    {t("actions.source")}
                    <ArrowUpRight className="size-3.5" aria-hidden="true" />
                  </a>
                </li>
              ))}
          </ul>
        </article>
      ))}
    </div>
  );
}
