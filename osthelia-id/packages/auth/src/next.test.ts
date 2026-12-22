import { describe, expect, it } from "vitest";
import { withOsthelia } from "./next.ts";

const idRewrite = { source: "/o-id/:path*", destination: "http://osthelia-id:3000/o-id/:path*" };
const options = { internalUrl: "http://osthelia-id:3000" };

describe("withOsthelia", () => {
  it("adds the /o-id rewrite and keeps other config", async () => {
    const base = { reactStrictMode: true, rewrites: undefined };
    const config = withOsthelia(base, options);
    expect(config.reactStrictMode).toBe(true);
    expect(await config.rewrites()).toEqual({ beforeFiles: [idRewrite], afterFiles: [] });
  });

  it("keeps rewrites returned as an array", async () => {
    const own = { source: "/a", destination: "/b" };
    const config = withOsthelia({ rewrites: async () => [own] }, options);
    expect(await config.rewrites()).toEqual({ beforeFiles: [idRewrite], afterFiles: [own] });
  });

  it("merges into rewrites returned in groups", async () => {
    const before = { source: "/x", destination: "/y" };
    const after = { source: "/a", destination: "/b" };
    const config = withOsthelia({ rewrites: () => ({ beforeFiles: [before], fallback: [after] }) }, options);
    expect(await config.rewrites()).toEqual({ beforeFiles: [idRewrite, before], fallback: [after] });
  });

  it("ignores a trailing slash on internalUrl", async () => {
    const config = withOsthelia({}, { internalUrl: "http://osthelia-id:3000/" });
    expect(await config.rewrites()).toEqual({ beforeFiles: [idRewrite], afterFiles: [] });
  });

  it("requires internalUrl", () => {
    expect(() => withOsthelia({}, { internalUrl: undefined })).toThrow(/internalUrl/);
  });
});
