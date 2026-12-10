import { PROJECTS } from "@/lib/projects";
import type { ErrorCode, FieldErrors } from "@/lib/dashboard/validation";

/** Public address of the bucket, as used by the other projects. */
export const CDN_URL = "https://cdn.osthelia.org";

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const IMAGE_MIMES = ["image/png", "image/jpeg", "image/webp"] as const;
export const LOGO_MIMES = [...IMAGE_MIMES, "image/svg+xml"] as const;

export type GameId = "valorant" | "lol";
export const GAMES: { id: GameId; name: string }[] = [
  { id: "valorant", name: "Valorant" },
  { id: "lol", name: "League of Legends" },
];

export type SlotId = "icon" | "artwork" | "splash" | "minimap" | "image";

/** One picture to provide, and every file generated from it. `max` is the largest side in pixels. */
export type Slot = { id: SlotId; outputs: { folder: string; max?: number }[] };

export type CategoryId = "agents" | "maps" | "utilities" | "weapons" | "wins" | "champions" | "roles" | "scoreboard";

export type Category = {
  id: CategoryId;
  game: GameId;
  slots: Slot[];
  /** Can be filled from the public API of the game. */
  synced: boolean;
  /** Names are "folder/file" ("jett/ability1"), one folder per element of the parent. */
  nested?: boolean;
};

const single: Slot[] = [{ id: "image", outputs: [{ folder: "" }] }];

export const CATEGORIES: Category[] = [
  {
    id: "agents",
    game: "valorant",
    synced: true,
    slots: [
      { id: "icon", outputs: [{ folder: "icon", max: 256 }] },
      { id: "artwork", outputs: [{ folder: "artwork", max: 1600 }] },
    ],
  },
  {
    id: "maps",
    game: "valorant",
    synced: true,
    slots: [
      {
        id: "splash",
        outputs: [
          { folder: "icon", max: 640 },
          { folder: "artwork", max: 1920 },
        ],
      },
      { id: "minimap", outputs: [{ folder: "minimap", max: 1024 }] },
    ],
  },
  { id: "utilities", game: "valorant", synced: true, nested: true, slots: single },
  { id: "weapons", game: "valorant", synced: true, slots: single },
  { id: "wins", game: "valorant", synced: false, slots: single },
  {
    id: "champions",
    game: "lol",
    synced: true,
    slots: [
      { id: "icon", outputs: [{ folder: "icon", max: 256 }] },
      { id: "artwork", outputs: [{ folder: "artwork", max: 1600 }] },
    ],
  },
  { id: "roles", game: "lol", synced: false, slots: single },
  { id: "scoreboard", game: "lol", synced: false, slots: single },
];

export function getCategory(id: unknown): Category | undefined {
  return CATEGORIES.find((category) => category.id === id);
}

export const foldersOf = (category: Category) => category.slots.flatMap((slot) => slot.outputs.map((output) => output.folder));

export function assetKey(category: Category, folder: string, name: string): string {
  return [category.game, category.id, folder, `${name}.webp`].filter(Boolean).join("/");
}

/**
 * File name of an element. Agents, maps and champions only keep letters and digits ("KAY/O" is "kayo"),
 * the other categories also keep underscores ("bomb_defused"). A nested name needs exactly two cleaned parts.
 */
export function assetName(category: Category, text: string): string {
  const clean = (part: string) => {
    const lower = part.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
    return category.synced ? lower.replace(/[^a-z0-9]/g, "") : lower.replace(/[\s-]+/g, "_").replace(/[^a-z0-9_]/g, "");
  };
  if (!category.nested) return clean(text);
  const parts = text.split("/").map(clean);
  return parts.length === 2 && parts.every(Boolean) ? parts.join("/") : "";
}

export type AssetFiles = Partial<Record<SlotId, File | null>>;
export type AssetErrorKey = "name" | SlotId;

/** Size and declared type of a picked file, the content is checked again on the server. */
export function checkImageFile(file: File, mimes: readonly string[], typeError: ErrorCode): ErrorCode | null {
  if (file.size === 0) return "required";
  if (file.size > MAX_IMAGE_BYTES) return "fileTooLarge";
  return mimes.includes(file.type) ? null : typeError;
}

/** A new element needs every picture, an existing one can have any of them replaced. `keepName` skips the name checks. */
export function validateAsset(category: Category, rawName: string, files: AssetFiles, isNew: boolean, keepName = false): FieldErrors<AssetErrorKey> {
  const errors: FieldErrors<AssetErrorKey> = {};
  const name = assetName(category, rawName);
  if (!keepName) {
    if (!rawName.trim()) errors.name = "required";
    else if (!name) errors.name = "invalidSlug";
    else if (name.length > 60) errors.name = "tooLong";
  }

  const hasAny = category.slots.some((slot) => files[slot.id]);
  for (const slot of category.slots) {
    const file = files[slot.id];
    if (file) {
      const error = checkImageFile(file, IMAGE_MIMES, "invalidImage");
      if (error) errors[slot.id] = error;
    } else if (isNew || !hasAny) errors[slot.id] = "required";
  }
  return errors;
}

// Sponsor logos

export const SPONSOR_LOGO_MAX = 800;
export const sponsorLogoKey = (slug: string) => `Osthelia/sponsors/${slug}.webp`;

// News pictures

export const NEWS_IMAGE_MAX = 1600;
export const newsImageKey = (id: string) => `Osthelia/news/${id}.webp`;

// Project logos

export const LOGO_SIZES = [250, 500, 1000] as const;
export const LOGO_VARIANTS = ["black", "white"] as const;
export type LogoVariant = (typeof LOGO_VARIANTS)[number];

/** The association and each of its projects, with their folder on the CDN. */
export const LOGO_OWNERS = ["Osthelia", ...PROJECTS.map((project) => project.name)].map((name) => {
  const folder = name.replace(/\s+/g, "-");
  return { id: folder, name };
});

export const logoKey = (owner: string, variant: LogoVariant, size: number) => `${owner}/logo/${variant}/${size}x${size}.webp`;

export type LogoInput = { owner: string; variant: string; file: File | null };
export type LogoErrorKey = keyof LogoInput;

export function validateLogo(input: LogoInput): FieldErrors<LogoErrorKey> {
  const errors: FieldErrors<LogoErrorKey> = {};
  if (!input.owner) errors.owner = "required";
  else if (!LOGO_OWNERS.some((owner) => owner.id === input.owner)) errors.owner = "invalidChoice";
  if (!(LOGO_VARIANTS as readonly string[]).includes(input.variant)) errors.variant = input.variant ? "invalidChoice" : "required";
  if (!input.file) errors.file = "required";
  else {
    const error = checkImageFile(input.file, LOGO_MIMES, "invalidLogo");
    if (error) errors.file = error;
  }
  return errors;
}
