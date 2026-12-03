/** Fake data for the playground. */

export type Player = { id: string; name: string; vlrId: string; team: string };

const NAMES = ["Aria", "Bolt", "Cipher", "Dune", "Echo", "Flux", "Ghost", "Halo", "Ivy", "Jinx", "Kite", "Lynx", "Mira", "Nova", "Onyx", "Pixel"];
const TEAMS = ["Nova Esports", "Pixel Wolves", "Aurora", "Black Mamba", "Solstice"];

const HANDMADE: Player[] = [
  { id: "p-1001", name: "Luna", vlrId: "8821", team: "Aurora" },
  { id: "p-1002", name: "Éclair", vlrId: "9034", team: "Nova Esports" },
  { id: "p-1003", name: "Shadow", vlrId: "7710", team: "Black Mamba" },
  { id: "p-1004", name: "Mistral", vlrId: "6502", team: "Solstice" },
  { id: "p-1005", name: "Zephyr", vlrId: "10417", team: "Pixel Wolves" },
];

export const PLAYERS: Player[] = [
  ...HANDMADE,
  ...Array.from({ length: 300 }, (_, index) => ({
    id: `p-${2000 + index}`,
    name: `${NAMES[index % NAMES.length]}${Math.floor(index / NAMES.length) + 1}`,
    vlrId: String(11000 + index * 7),
    team: TEAMS[index % TEAMS.length]!,
  })),
];

/** The first entries, shown before anything is typed. */
export const SUGGESTED_PLAYERS = HANDMADE;

export const VLR_URL = (vlrId: string) => `https://www.vlr.gg/player/${vlrId}`;

export type Team = { slug: string; name: string; logo: string | null; href: string };

// Some logos are missing or broken on purpose to exercise the fallback.
export const TEAMS_DATA: Team[] = [
  { slug: "nova", name: "Nova Esports", logo: "/logo.png", href: "https://example.com/teams/nova" },
  { slug: "pixel-wolves", name: "Pixel Wolves", logo: null, href: "https://example.com/teams/pixel-wolves" },
  { slug: "aurora", name: "Aurora", logo: "https://example.invalid/aurora.png", href: "https://example.com/teams/aurora" },
  { slug: "black-mamba", name: "Black Mamba", logo: "/logo.png", href: "https://example.com/teams/black-mamba" },
  { slug: "solstice", name: "Solstice", logo: null, href: "https://example.com/teams/solstice" },
];

export const COUNTRIES: { code: string; fr: string; en: string }[] = [
  { code: "FR", fr: "France", en: "France" },
  { code: "BE", fr: "Belgique", en: "Belgium" },
  { code: "CH", fr: "Suisse", en: "Switzerland" },
  { code: "CA", fr: "Canada", en: "Canada" },
  { code: "DE", fr: "Allemagne", en: "Germany" },
  { code: "ES", fr: "Espagne", en: "Spain" },
  { code: "IT", fr: "Italie", en: "Italy" },
  { code: "PT", fr: "Portugal", en: "Portugal" },
  { code: "GB", fr: "Royaume-Uni", en: "United Kingdom" },
  { code: "US", fr: "États-Unis", en: "United States" },
  { code: "BR", fr: "Brésil", en: "Brazil" },
  { code: "JP", fr: "Japon", en: "Japan" },
  { code: "KR", fr: "Corée du Sud", en: "South Korea" },
  { code: "SE", fr: "Suède", en: "Sweden" },
  { code: "TR", fr: "Turquie", en: "Türkiye" },
];

export const ROLES = ["duelist", "controller", "initiator", "sentinel", "coach"] as const;
export type Role = (typeof ROLES)[number];

export const STATUSES = ["active", "paused", "archived"] as const;
