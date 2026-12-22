import { withOsthelia } from "@osthelia/auth/next";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {};

// The rewrites are read when the site is built, so the variable has to be set for `next build`.
export default withOsthelia(nextConfig, { internalUrl: process.env.OSTHELIA_ID_INTERNAL_URL });
