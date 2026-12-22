import { ErrorCode } from "@osthelia/id-contract";
import type { Context } from "hono";
import * as z from "zod";
import type { Db } from "../db/index.ts";
import { readProfiles } from "./profiles.ts";

const lookupInput = z.strictObject({ ids: z.array(z.guid().transform((id) => id.toLowerCase())).max(100) });

export const bulkProfileLookup = (db: Db) => async (c: Context) => {
  const input = lookupInput.safeParse(await c.req.json().catch(() => undefined));
  if (!input.success) return c.json({ code: ErrorCode.VALIDATION_ERROR, message: "Provide up to 100 user IDs" }, 400);
  return c.json({ users: await readProfiles(db, input.data.ids) });
};
