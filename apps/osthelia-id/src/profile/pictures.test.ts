import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";
import { encodePicture, largePicture, moderatePicture, pictureService } from "./pictures.ts";

const image = (width = 800, height = 600) =>
  sharp({ create: { width, height, channels: 3, background: "#336699" } })
    .png()
    .toBuffer();
const answer = (flagged: boolean) => vi.fn(async (..._: unknown[]) => Response.json({ results: [{ flagged }] }));
const config = {
  openaiApiKey: "test",
  endpoint: "http://127.0.0.1:1",
  bucket: "test",
  accessKeyId: "test",
  secretAccessKey: "test",
  publicUrl: "https://cdn.test",
};

afterEach(() => vi.unstubAllGlobals());

describe("pictures", () => {
  it("makes a square WebP", async () => {
    const { format, width, height } = await sharp(await encodePicture(await image())).metadata();
    expect([format, width, height]).toEqual(["webp", 512, 512]);
  });

  it("refuses what is not a picture, or too small", async () => {
    await expect(encodePicture(Buffer.from("<svg/>"))).rejects.toMatchObject({ body: { code: "INVALID_PICTURE" } });
    await expect(encodePicture(await image(50, 50))).rejects.toMatchObject({ body: { code: "INVALID_PICTURE" } });
  });

  it("sends the text written in the picture to the moderation", async () => {
    const fetch = answer(false);
    vi.stubGlobal("fetch", fetch);
    await moderatePicture("key", await image(), "some words");
    const body = JSON.parse((fetch.mock.calls[0]![1] as RequestInit).body as string);
    expect(body.input.map((part: { type: string }) => part.type)).toEqual(["image_url", "text"]);
  });

  it("asks providers for a large still picture", () => {
    expect(largePicture("https://cdn.discordapp.com/avatars/1/a_hash.gif")).toBe("https://cdn.discordapp.com/avatars/1/a_hash.png?size=512");
    expect(largePicture("https://pbs.twimg.com/profile_images/1/me_normal.jpg")).toBe("https://pbs.twimg.com/profile_images/1/me_400x400.jpg");
  });

  it("only imports from the providers' hosts", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await expect(pictureService(config).importFrom("user", "https://example.test/a.png")).rejects.toMatchObject({ body: { code: "INVALID_PICTURE" } });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("does not store a flagged picture", async () => {
    vi.stubGlobal("fetch", answer(true));
    const service = pictureService(config, async () => "");
    await expect(service.publish(await image())).rejects.toMatchObject({ body: { code: "PICTURE_REFUSED" } });
  });

  it("does not publish a picture that could not be checked", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const service = pictureService(config, async () => {
      throw new Error("no OCR");
    });
    await expect(service.publish(await image())).rejects.toMatchObject({ body: { code: "PICTURE_UNAVAILABLE" } });
  });

  it("answers a precise error when the provider's picture can't be fetched", async () => {
    const source = "https://cdn.discordapp.com/avatars/1/gone.png";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 404 })),
    );
    await expect(pictureService(config).importFrom("user", source)).rejects.toMatchObject({ body: { code: "INVALID_PICTURE" } });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Promise.reject(new TypeError("fetch failed"))),
    );
    await expect(pictureService(config).importFrom("user", source)).rejects.toMatchObject({ body: { code: "PICTURE_UNAVAILABLE" } });
  });
});
