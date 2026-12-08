"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { CATEGORIES, GAMES, type CategoryId, type GameId } from "@/lib/cdn/catalog";
import { Segmented } from "@osthelia/dashboard-ui/components/segmented";
import { AssetManager, type AssetRow } from "./asset-manager";
import { LogoManager, type LogoRow } from "./logo-manager";

type Section = GameId | "logos";

export function CdnManager({ assets, logos }: { assets: Record<CategoryId, AssetRow[]>; logos: LogoRow[] }) {
  const t = useTranslations("dashboard.cdn");
  const [section, setSection] = useState<Section>("valorant");
  // Each game remembers its own category.
  const [selected, setSelected] = useState<Record<GameId, CategoryId>>({ valorant: "agents", lol: "champions" });

  const categories = CATEGORIES.filter((category) => category.game === section);
  const category = section === "logos" ? undefined : categories.find((item) => item.id === selected[section]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <Segmented<Section>
          label={t("section")}
          value={section}
          options={[...GAMES.map((game) => ({ value: game.id, label: game.name })), { value: "logos" as const, label: t("logos.tab") }]}
          onValueChange={setSection}
        />
        {category ? (
          <Segmented<CategoryId>
            label={t("category")}
            value={category.id}
            options={categories.map((item) => ({ value: item.id, label: t(`categories.${item.id}`) }))}
            onValueChange={(value) => setSelected((current) => ({ ...current, [category.game]: value }))}
          />
        ) : null}
      </div>

      {category ? <AssetManager key={category.id} category={category} assets={assets[category.id]} /> : <LogoManager logos={logos} />}
    </div>
  );
}
