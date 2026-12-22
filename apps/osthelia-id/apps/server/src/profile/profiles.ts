import type { OrganizationRole, Profile, SocialProvider } from "@osthelia/id-contract";
import { type SQL, inArray } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { account, member, user, userSocial } from "../db/schema/index.ts";
import { queueUserEvent } from "../webhooks/queue.ts";

export const socialProviderIds = ["discord", "twitch", "twitter"] as const satisfies readonly SocialProvider[];

export function profileQuery(db: Pick<Db, "query">, where: SQL) {
  return db.query.user.findMany({
    where,
    // `username` is lowercased for lookups; profiles show the username as the user typed it.
    columns: { id: true, email: true, emailVerified: true, name: true, displayUsername: true, image: true, pronouns: true, bio: true },
    with: {
      socials: {
        columns: { platform: true, handle: true },
        orderBy: [userSocial.position, userSocial.id],
      },
      accounts: {
        columns: { providerId: true, accountId: true, providerUsername: true },
        where: inArray(account.providerId, socialProviderIds),
        orderBy: [account.providerId, account.accountId],
      },
      members: {
        columns: { organizationId: true, role: true },
        where: inArray(member.role, ["owner", "member"]),
        orderBy: [member.organizationId],
        with: { organization: { columns: { slug: true } } },
      },
    },
  });
}

export function toProfile({ emailVerified, displayUsername, image, accounts, members, ...fields }: Awaited<ReturnType<typeof profileQuery>>[number]): Profile {
  return {
    ...fields,
    email_verified: emailVerified,
    username: displayUsername,
    picture: image,
    linked_accounts: accounts.map(({ providerId, accountId, providerUsername }) => ({
      provider: providerId as SocialProvider,
      id: accountId,
      username: providerUsername,
    })),
    organizations: members.map(({ organizationId, organization, role }) => ({
      id: organizationId,
      slug: organization.slug,
      role: role as OrganizationRole,
    })),
  };
}

export async function readProfiles(db: Pick<Db, "query">, ids: string[]): Promise<Profile[]> {
  if (ids.length === 0) return [];
  const users = await profileQuery(db, inArray(user.id, ids));
  const profiles = new Map(users.map((record) => [record.id, toProfile(record)]));
  return [...new Set(ids)].flatMap((id) => profiles.get(id) ?? []);
}

export async function queueProfileUpdate(db: Pick<Db, "query" | "select" | "insert">, id: string) {
  const [profile] = await readProfiles(db, [id]);
  if (profile) await queueUserEvent(db, { type: "user.updated", data: { user: profile } });
}
