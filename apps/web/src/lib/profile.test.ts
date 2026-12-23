import { describe, expect, it } from "vitest";
import { mergeSocials, toProfileInput, validateProfile } from "./profile";

const current = [
  { platform: "website", handle: "https://example.com" },
  { platform: "x", handle: "old" },
  { platform: "twitch", handle: "gone" },
];

describe("mergeSocials", () => {
  it("keeps the order and unknown links, updates, removes and appends", () => {
    const fields = { ...toProfileInput({ bio: null, socials: current }).socials, twitter: "new", twitch: "", github: "someone" };
    expect(mergeSocials(current, fields)).toEqual([
      { platform: "website", handle: "https://example.com" },
      { platform: "x", handle: "new" },
      { platform: "github", handle: "someone" },
    ]);
  });
});

describe("untouched links", () => {
  const legacy = [
    { platform: "youtube", handle: "http://youtube.com/@me" },
    { platform: "x", handle: "first" },
    { platform: "twitter", handle: "second" },
  ];
  const stored = toProfileInput({ bio: null, socials: legacy });

  it("are not checked again nor modified", () => {
    expect(validateProfile({ ...stored, bio: "Hi" }, stored).errors).toEqual({});
    expect(mergeSocials(legacy, stored.socials)).toEqual(legacy);
  });

  it("lose their duplicates once the field is cleared", () => {
    expect(mergeSocials(legacy, { ...stored.socials, twitter: "" })).toEqual([legacy[0]]);
  });
});

describe("validateProfile", () => {
  it("accepts user names and https addresses only", () => {
    const socials = toProfileInput({ bio: null, socials: [] }).socials;
    expect(validateProfile({ bio: "Hi", socials: { ...socials, twitch: "@me", youtube: "https://youtube.com/@me" } }).errors).toEqual({});
    expect(validateProfile({ bio: "a".repeat(2001), socials: { ...socials, twitter: "javascript:alert(1)" } }).errors).toEqual({
      bio: "tooLong",
      twitter: "invalidHandle",
    });
  });
});
