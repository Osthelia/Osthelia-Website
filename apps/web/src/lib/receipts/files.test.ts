import { describe, expect, it } from "vitest";
import { checkUpload, extensionFor, MAX_RECEIPT_BYTES, ORIGINAL_MIMES, PUBLIC_MIMES, sha256, sniffMime } from "./files";

const PDF = [0x25, 0x50, 0x44, 0x46, 0x2d];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff, 0xe0];

describe("sniffMime", () => {
  it("reads the type from the first bytes", () => {
    expect(sniffMime(new Uint8Array(PDF))).toBe("application/pdf");
    expect(sniffMime(new Uint8Array(PNG))).toBe("image/png");
    expect(sniffMime(new Uint8Array(JPEG))).toBe("image/jpeg");
    expect(sniffMime(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]))).toBe("image/webp");
  });

  it("rejects anything else, whatever the file claims", () => {
    expect(sniffMime(new TextEncoder().encode("<html><script>"))).toBeNull();
    expect(sniffMime(new Uint8Array())).toBeNull();
  });
});

describe("checkUpload", () => {
  const file = (bytes: number[], name = "a.pdf", type = "application/pdf") => new File([new Uint8Array(bytes)], name, { type });

  it("accepts an allowed file and keeps only its base name", async () => {
    const result = await checkUpload(file(PDF, "C:\\docs\\invoice.pdf"), ORIGINAL_MIMES);
    expect(result).toMatchObject({ ok: true, file: { mime: "application/pdf", name: "invoice.pdf" } });
  });

  it("ignores the declared type", async () => {
    expect(await checkUpload(file(PNG, "fake.pdf", "application/pdf"), ORIGINAL_MIMES)).toMatchObject({ ok: true, file: { mime: "image/png" } });
    expect(await checkUpload(file([0x3c, 0x73, 0x76, 0x67], "x.png", "image/png"), ORIGINAL_MIMES)).toEqual({ ok: false, error: "invalidFileType" });
  });

  it("only allows images as the public copy", async () => {
    expect(await checkUpload(file(PDF), PUBLIC_MIMES)).toEqual({ ok: false, error: "invalidFileType" });
  });

  it("rejects empty and oversized files", async () => {
    expect(await checkUpload(file([]), ORIGINAL_MIMES)).toEqual({ ok: false, error: "required" });
    const big = new File([new Uint8Array(MAX_RECEIPT_BYTES + 1)], "big.pdf");
    expect(await checkUpload(big, ORIGINAL_MIMES)).toEqual({ ok: false, error: "fileTooLarge" });
  });
});

describe("helpers", () => {
  it("hashes and names", async () => {
    expect(await sha256(new TextEncoder().encode("abc"))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(extensionFor("image/jpeg")).toBe("jpg");
    expect(extensionFor("text/plain")).toBe("bin");
  });
});
