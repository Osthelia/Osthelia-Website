import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { hashPolicy, noncePolicy } from "./script-policy";

const hash = (code: string) => `'sha256-${createHash("sha256").update(code).digest("base64")}'`;

describe("policy of a prerendered page", () => {
  it("allows the site's script files and the inline scripts of the page, nothing else inline", () => {
    const policy = hashPolicy('<script src="/_next/a.js" async=""></script><script>one()</script><script id="x">two(\n"é")</script>');
    expect(policy).toContain(`script-src 'self' ${hash("one()")} ${hash('two(\n"é")')};`);
    expect(policy).not.toContain("unsafe-");
  });

  it("reads end tags the way browsers do", () => {
    const policy = hashPolicy("<script>one()</script ><script>two()</SCRIPT\n bar><script>three()</script>");
    expect(policy).toContain(`script-src 'self' ${hash("one()")} ${hash("two()")} ${hash("three()")};`);
  });

  it("lets forms send to this site only", () => {
    for (const policy of [hashPolicy(""), noncePolicy("abc")]) expect(policy).toContain("form-action 'self'");
  });

  it("allows the asset host when the page loads its scripts from one", () => {
    expect(hashPolicy('<script src="https://assets.example/_next/a.js"></script>')).toContain("script-src 'self' https://assets.example;");
  });
});
