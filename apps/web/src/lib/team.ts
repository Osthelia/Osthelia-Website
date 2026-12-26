import type { Profile, SocialLink } from "@osthelia/id-contract";
import type { TeamMemberRow } from "@osthelia/db";
import { TEAM_CATEGORIES, TEAM_ROLES, type TeamRoleValue } from "@osthelia/db/options";

export type TeamMember = { profile: Profile; roles: TeamRoleValue[]; category: TeamMemberRow["category"] };

export const sortRoles = (roles: readonly TeamRoleValue[]) => TEAM_ROLES.filter((role) => roles.includes(role));

/** Picks the `{gender, select, ...}` form of a role label. Any other pronouns get the inclusive one. */
export function pronounGender(pronouns: string | null | undefined): "female" | "male" | "other" {
  const value = pronouns?.trim().toLowerCase();
  if (value === "she/her") return "female";
  return value === "he/him" ? "male" : "other";
}

const rank = (member: TeamMember) => TEAM_ROLES.indexOf(member.roles[0]!);

/** Groups by the category of each member, most senior first. Members without an account are left out. */
export function groupTeam(rows: Pick<TeamMemberRow, "userId" | "category" | "roles">[], profiles: Profile[]) {
  const byId = new Map(profiles.map((profile) => [profile.id, profile]));
  const members = rows
    .flatMap((row) => {
      const profile = byId.get(row.userId);
      const roles = sortRoles(row.roles);
      return profile && roles.length ? [{ profile, roles, category: row.category }] : [];
    })
    .sort((a, b) => rank(a) - rank(b) || a.profile.name.localeCompare(b.profile.name));
  return TEAM_CATEGORIES.map((category) => ({ category, members: members.filter((member) => member.category === category) })).filter(
    (group) => group.members.length > 0,
  );
}

const PLATFORMS: Record<string, { label: string; url?: (handle: string) => string }> = {
  twitter: { label: "X", url: (handle) => `https://x.com/${handle}` },
  x: { label: "X", url: (handle) => `https://x.com/${handle}` },
  twitch: { label: "Twitch", url: (handle) => `https://www.twitch.tv/${handle}` },
  youtube: { label: "YouTube", url: (handle) => `https://www.youtube.com/@${handle}` },
  instagram: { label: "Instagram", url: (handle) => `https://www.instagram.com/${handle}` },
  tiktok: { label: "TikTok", url: (handle) => `https://www.tiktok.com/@${handle}` },
  bluesky: { label: "Bluesky", url: (handle) => `https://bsky.app/profile/${handle}` },
  github: { label: "GitHub", url: (handle) => `https://github.com/${handle}` },
  discord: { label: "Discord" },
};

/** Platforms offered on the profile page. */
export const PROFILE_PLATFORMS = ["twitter", "twitch", "discord", "youtube", "instagram", "tiktok", "bluesky", "github"] as const;
export type ProfilePlatform = (typeof PROFILE_PLATFORMS)[number];

export const platformLabel = (platform: ProfilePlatform) => PLATFORMS[platform]!.label;

/** A handle is a user name or a full address. Without a safe address, `href` is null and it is shown as text. */
export function socialLink({ platform, handle }: SocialLink): { label: string; href: string | null; handle: string } {
  const known = PLATFORMS[platform.toLowerCase()];
  const label = known?.label ?? platform;
  const value = handle.trim();
  if (/^https?:\/\//i.test(value)) return { label, handle: value, href: URL.canParse(value) ? value : null };
  // Discord only has a profile address for the numeric ID.
  if (label === "Discord") return { label, handle: value, href: /^\d{17,20}$/.test(value) ? `https://discord.com/users/${value}` : null };
  const name = value.replace(/^@/, "");
  return { label, handle: value, href: known?.url && /^[\w.-]+$/.test(name) ? known.url(name) : null };
}
