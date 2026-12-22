import { afterEach, describe, expect, it, vi } from "vitest";
import { call, lines } from "./api.ts";

afterEach(() => vi.unstubAllGlobals());

describe("call", () => {
  it("sends JSON with the session cookie and returns the data", async () => {
    const fetch = vi.fn(async () => Response.json({ ok: 1 }));
    vi.stubGlobal("fetch", fetch);

    expect(await call("/admin/groups/create", { body: { slug: "a" } })).toEqual({ data: { ok: 1 } });
    expect(fetch).toHaveBeenCalledWith("/o-id/admin/groups/create", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: '{"slug":"a"}',
    });
  });

  it("puts the query in the URL and leaves out empty values", async () => {
    const fetch = vi.fn(async () => Response.json([]));
    vi.stubGlobal("fetch", fetch);

    await call("/admin/users", { method: "GET", query: { query: "a b", limit: 50, user_id: "" } });

    expect(fetch).toHaveBeenCalledWith("/o-id/admin/users?query=a+b&limit=50", expect.objectContaining({ method: "GET", body: undefined }));
  });

  it("returns the server's message and code on a failure", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ code: "NOT_ADMIN", message: "Osthelia admin required" }, { status: 403 }));

    expect(await call("/admin/admins", { method: "GET" })).toEqual({ error: "Osthelia admin required", code: "NOT_ADMIN" });
  });

  it("does not throw when the server cannot be reached", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("network");
    });

    expect(await call("/admin/admins", { method: "GET" })).toEqual({ error: expect.stringContaining("Could not reach") });
  });
});

describe("text fields", () => {
  it("splits lines and drops empty ones", () => {
    expect(lines(" a \n\n b\n")).toEqual(["a", "b"]);
  });
});
