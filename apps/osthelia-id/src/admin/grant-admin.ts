import { eq } from "drizzle-orm";
import { hasEnrolledFactor } from "../auth/two-factor.ts";
import type { Db } from "../db/index.ts";
import { accountActivity, ostheliaAdmin, user } from "../db/schema/index.ts";

/**
 * Makes the user an Osthelia admin, for the first admin: later ones are added in the dashboard. Logged without an
 * acting user. Returns false when the user already was one.
 */
export async function grantOstheliaAdmin(db: Db, userId: string) {
  return db.transaction(async (tx) => {
    const [found] = await tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("update");
    if (!found) throw new Error(`No user with the ID ${userId}`);
    if (!(await hasEnrolledFactor(tx, userId))) throw new Error(`User ${userId} needs 2FA or a passkey to become an admin`);
    const added = await tx.insert(ostheliaAdmin).values({ userId }).onConflictDoNothing().returning({ id: ostheliaAdmin.userId });
    if (added.length === 0) return false;
    await tx.insert(accountActivity).values({ type: "admin.admin.added", userId, actorUserId: null });
    return true;
  });
}
