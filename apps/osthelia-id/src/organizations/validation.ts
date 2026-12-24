import * as z from "zod";

const text = (maximum: number) =>
  z
    .string()
    .trim()
    .max(maximum)
    .refine((value) => !value.includes("\0"));
const logo = z
  .string()
  .max(2048)
  .refine((value) => {
    try {
      return new URL(value).protocol === "https:";
    } catch {
      return false;
    }
  }, "The logo must be an https link");
const socials = z.array(z.strictObject({ platform: text(32).min(1), handle: text(256).min(1) })).max(20);

export const fields = {
  name: text(255).min(1),
  slug: z
    .string()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters, numbers and hyphens")
    .max(64),
  logo: logo.nullable(),
  logo_light: logo.nullable(),
  socials,
};

export const createInput = z.strictObject({
  name: fields.name,
  slug: fields.slug,
  // Without an owner the organization waits to be claimed.
  owner_user_id: z
    .guid()
    .transform((id) => id.toLowerCase())
    .optional(),
  logo: logo.optional(),
  logo_light: logo.optional(),
  socials: socials.optional(),
});

export const updateInput = z
  .strictObject(fields)
  .partial()
  .refine((body) => Object.keys(body).length > 0, "Provide at least one field");

export const userId = z.guid().transform((id) => id.toLowerCase());
export const roleName = text(64).min(1);
export const roleNameInput = z.strictObject({ name: roleName });
export const roleIdsInput = z.strictObject({ role_ids: z.array(z.string().min(1).max(64)).max(50) });
export const claimInput = z.strictObject({
  proof_url: z.url({ protocol: /^https$/ }).max(2048),
  message: text(1000).optional(),
});
