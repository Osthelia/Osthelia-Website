export type TeamCategory = "executive" | "communication" | "editors";
export type TeamRole = "president" | "coPresident" | "communityManager" | "valorantEditor" | "lolEditor";
export type SocialKey = "twitch" | "twitter" | "discord" | "tiktok" | "youtube" | "instagram";

export type TeamMember = {
  id: string;
  name: string;
  /** Avatar URL. Missing or broken = initials fallback. */
  image: string | null;
  role: TeamRole;
  category: TeamCategory;
  bio: { fr: string; en: string } | null;
  socials: Partial<Record<SocialKey, string>>;
};

/** Display order of the groups on the team page. */
export const TEAM_CATEGORIES: TeamCategory[] = ["executive", "communication", "editors"];

export const TEAM: TeamMember[] = [
  {
    id: "lacy",
    name: "Lacy",
    image: "https://cdn.discordapp.com/avatars/268708317306683392/820509521f2adf4a4c67d836386c7997.png",
    role: "president",
    category: "executive",
    bio: { fr: "Toujours au chômage.", en: "Unemployed as always." },
    socials: { twitch: "https://twitch.tv/imlacy_", discord: "https://discord.com/users/268708317306683392", twitter: "https://x.com/ImLacy_" },
  },
  {
    id: "miraeuw",
    name: "mïrä",
    image: "https://cdn.discordapp.com/avatars/469252200678424596/a_a3a6fbbf0c54b7c730c4543bd6a7404a.gif",
    role: "coPresident",
    category: "executive",
    bio: { fr: "Joueuse GC en pause.\nManager Valorant pour TSK.", en: "GC player on a break.\nValorant manager for TSK." },
    socials: { tiktok: "https://tiktok.com/miraeuwvlr", twitch: "https://www.twitch.tv/miraeuw", twitter: "https://x.com/miraeuwfr" },
  },
  {
    id: "dinooo",
    name: "dinooo",
    image: "https://cdn.discordapp.com/avatars/424895261891100681/f1001e4d1c233486112437a222b4e06c.png",
    role: "communityManager",
    category: "communication",
    bio: null,
    socials: { twitter: "https://x.com/beforedino" },
  },
  {
    id: "mamy-qoqo",
    name: "Mamy qoqo",
    image: "https://cdn.discordapp.com/avatars/1511333185081049109/a_e51ee4e19ed047003c078f5010a827d1.gif",
    role: "communityManager",
    category: "communication",
    bio: {
      fr: "IGL de HellySport GC, et coach en performance mentale dans l'esport.",
      en: "IGL for HellySport GC, and a mental performance coach in esport.",
    },
    socials: {
      tiktok: "https://www.tiktok.com/@qoyllorr",
      twitch: "https://www.twitch.tv/qoyllorr",
      twitter: "https://x.com/Qoyllorr",
      youtube: "https://www.youtube.com/@Qoyllorr",
      instagram: "https://www.instagram.com/le.roseau/",
    },
  },
  {
    id: "bavrex",
    name: "BAVREX",
    image: "https://static-cdn.jtvnw.net/jtv_user_pictures/71d0a37b-3a73-48b0-9596-18003087fc3b-profile_image-150x150.png",
    role: "valorantEditor",
    category: "editors",
    bio: null,
    socials: {},
  },
  {
    id: "honje",
    name: "Honje",
    image: null,
    role: "lolEditor",
    category: "editors",
    bio: null,
    socials: { discord: "https://discord.com/users/884847831632986202", twitter: "https://x.com/honje99" },
  },
];

export function getTeamByCategory(): { category: TeamCategory; members: TeamMember[] }[] {
  return TEAM_CATEGORIES.map((category) => ({ category, members: TEAM.filter((member) => member.category === category) })).filter(
    (group) => group.members.length > 0,
  );
}
