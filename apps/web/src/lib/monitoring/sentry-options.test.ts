import { describe, expect, it } from "vitest";
import { sentryOptions } from "./sentry-options";

describe("sentryOptions", () => {
  it("keeps the DSN and drops an empty environment", () => {
    const options = sentryOptions({ dsn: "https://key@errors.example/1", environment: "" });
    expect(options.dsn).toBe("https://key@errors.example/1");
    expect(options.environment).toBeUndefined();
  });

  it("collects no personal data", () => {
    const { dataCollection } = sentryOptions({ dsn: "https://key@errors.example/1" });
    expect(dataCollection.userInfo).toBe(false);
    expect(dataCollection.cookies).toBe(false);
    expect(dataCollection.httpBodies).toEqual([]);
  });
});
