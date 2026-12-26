import type { Profile } from "@osthelia/id-contract";
import { describe, expect, it } from "vitest";
import { groupTeam, pronounGender, socialLink } from "./team";

const profile = (id: string, name: string) => ({ id, name }) as Profile;

describe("groupTeam", () => {
  it("lists each person in their category, leaving out missing accounts", () => {
    const groups = groupTeam(
      [
        { userId: "a", category: "executive", roles: ["developer", "president"] },
        { userId: "b", category: "esport", roles: ["lolEditor", "leadCommunication"] },
        { userId: "gone", category: "tech", roles: ["developer"] },
      ],
      [profile("a", "Alex"), profile("b", "Billie")],
    );
    expect(groups.map((group) => group.category)).toEqual(["executive", "esport"]);
    expect(groups[0]!.members[0]!.roles).toEqual(["president", "developer"]);
  });
});

describe("pronounGender", () => {
  it("only genders she/her and he/him", () => {
    expect(["She/her", "he/him", "They/them", "xe/xem", null].map(pronounGender)).toEqual(["female", "male", "other", "other", "other"]);
  });
});

describe("socialLink", () => {
  it("builds an address from a user name", () => {
    expect(socialLink({ platform: "twitch", handle: "@someone" }).href).toBe("https://www.twitch.tv/someone");
    expect(socialLink({ platform: "discord", handle: "268708317306683392" }).href).toBe("https://discord.com/users/268708317306683392");
  });

  it("never links an unsafe or unknown value", () => {
    expect(socialLink({ platform: "website", handle: "javascript:alert(1)" }).href).toBeNull();
    expect(socialLink({ platform: "twitter", handle: "a/../b" }).href).toBeNull();
    expect(socialLink({ platform: "discord", handle: "someone" }).href).toBeNull();
  });
});
