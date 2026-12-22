import { pgSequence } from "drizzle-orm/pg-core";

/** Numbers new organizations. An import that keeps existing IDs has to move it past the highest one. */
export const organizationIdSequence = pgSequence("organization_id_seq");
