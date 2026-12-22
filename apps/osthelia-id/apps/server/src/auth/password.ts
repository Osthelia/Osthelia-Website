import bcrypt from "bcryptjs";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { and, eq } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { account } from "../db/schema/index.ts";

const isBcrypt = (hash: string) => /^\$2[aby]\$/.test(hash);

/**
 * Better Auth's password check, plus the bcrypt hashes imported from GC-Stats. A bcrypt hash that matches is
 * replaced with Better Auth's own hash right away. That happens on every password check (sign-in before the
 * second factor, password change, …), since the password is known to be right at that point.
 */
export const createPasswordVerify =
  (db: Db) =>
  async ({ hash, password }: { hash: string; password: string }) => {
    if (!isBcrypt(hash)) return verifyPassword({ hash, password });
    if (!(await bcrypt.compare(password, hash))) return false;
    // bcrypt hashes are salted, so the old hash identifies the one credential row.
    await db
      .update(account)
      .set({ password: await hashPassword(password), updatedAt: new Date() })
      .where(and(eq(account.providerId, "credential"), eq(account.password, hash)));
    return true;
  };
