// Only read by the Better Auth CLI, which writes src/db/schema/auth.ts from these options.
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { schemaOptions } from "./src/auth/options.ts";

export const auth = betterAuth({ ...schemaOptions(), baseURL: "http://localhost", database: drizzleAdapter({}, { provider: "pg" }) });
