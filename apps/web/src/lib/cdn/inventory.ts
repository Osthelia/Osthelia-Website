import type { AssetRow } from "@/components/dashboard/asset-manager";
import type { LogoRow } from "@/components/dashboard/logo-manager";
import { assetKey, CATEGORIES, CDN_URL, foldersOf, LOGO_OWNERS, LOGO_SIZES, LOGO_VARIANTS, logoKey, type Category, type CategoryId } from "./catalog";
import { bucketUrl } from "./storage";

const fileOf = (key: string, updatedAt: string) => ({ preview: bucketUrl(key, updatedAt), url: `${CDN_URL}/${key}`, updatedAt });

const latest = (dates: (string | undefined)[]) => dates.reduce<string>((max, date) => (date && date > max ? date : max), "");

/** One row per element of a category, whatever the number of files it has. */
function assetsOf(category: Category, objects: Map<string, string>): AssetRow[] {
  const folders = foldersOf(category);
  const names = new Set<string>();
  for (const folder of folders) {
    const prefix = assetKey(category, folder, "").replace(/\.webp$/, "");
    const start = prefix.endsWith("/") ? prefix : `${prefix}/`;
    for (const key of objects.keys()) {
      const rest = key.startsWith(start) ? key.slice(start.length) : "";
      if (rest.endsWith(".webp") && rest.split("/").length === (category.nested ? 2 : 1)) names.add(rest.slice(0, -".webp".length));
    }
  }
  return [...names].map((name) => {
    const files: AssetRow["files"] = {};
    for (const folder of folders) {
      const key = assetKey(category, folder, name);
      const updatedAt = objects.get(key);
      if (updatedAt !== undefined) files[folder] = fileOf(key, updatedAt);
    }
    return { name, files, updatedAt: latest(Object.values(files).map((file) => file?.updatedAt)) };
  });
}

export function buildInventory(objects: Map<string, string>): { assets: Record<CategoryId, AssetRow[]>; logos: LogoRow[] } {
  const assets = Object.fromEntries(CATEGORIES.map((category) => [category.id, assetsOf(category, objects)])) as Record<CategoryId, AssetRow[]>;
  const logos = LOGO_OWNERS.flatMap((owner) =>
    LOGO_VARIANTS.map((variant) => {
      const files: LogoRow["files"] = {};
      for (const size of LOGO_SIZES) {
        const key = logoKey(owner.id, variant, size);
        const updatedAt = objects.get(key);
        if (updatedAt !== undefined) files[size] = fileOf(key, updatedAt);
      }
      return { owner: owner.id, name: owner.name, variant, files, updatedAt: latest(Object.values(files).map((file) => file?.updatedAt)) || null };
    }),
  );
  return { assets, logos };
}
