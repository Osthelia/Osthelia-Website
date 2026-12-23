import { validateCarbonMilestone } from "@/lib/dashboard/validation";
import { toVisitHash } from "./count-visits";
import { carbonTitle } from "./title";
import { groupDays } from "./periods";
import { parseVisits } from "./visits";
import { describe, expect, it, vi } from "vitest";
import { computeRecords, counterDelta, storageCollector } from "./collectors/openstack";
import { exoscaleAuthorization, exoscaleCollector, instanceHours } from "./collectors/exoscale";
import { HttpError, readErrorCode, toErrorCode } from "./errors";
import { parseLlmUsage } from "./llm";
import { buildReport, invoicedUsage, spreadInvoice, type Factor } from "./report";
import { actionStatus, summarize } from "./summary";
import { completeSlots, HOUR_MS, previousMonth } from "./time";

describe("completeSlots", () => {
  it("returns only finished hours, oldest first, up to the limit", () => {
    const slots = completeSlots(new Date("2026-12-19T08:00:00Z"), new Date("2026-12-19T11:30:00Z"), HOUR_MS, 10);
    expect(slots.map((slot) => slot.toISOString().slice(11, 16))).toEqual(["08:00", "09:00", "10:00"]);
    expect(completeSlots(new Date("2026-12-19T08:00:00Z"), new Date("2026-12-19T11:30:00Z"), HOUR_MS, 2)).toHaveLength(2);
  });
});

describe("buildReport", () => {
  const factors: Factor[] = [
    { source: null, metric: "vcpu_hour", grams: 1, validFrom: "2020-01-01" },
    { source: "infomaniak", metric: "vcpu_hour", grams: 2, validFrom: "2026-12-10" },
  ];

  it("applies the factor in force that day, the one of the source first", () => {
    const { rows } = buildReport(
      [
        { day: "2026-12-09", source: "infomaniak", metric: "vcpu_hour", quantity: 10 },
        { day: "2026-12-10", source: "infomaniak", metric: "vcpu_hour", quantity: 10 },
      ],
      factors,
    );
    expect(rows).toEqual([{ month: "2026-12", source: "infomaniak", grams: 30, providerGrams: 0 }]);
  });

  it("keeps provider figures as they are and lists what has no factor", () => {
    const { rows, missing } = buildReport(
      [
        { day: "2026-12-09", source: "exoscale", metric: "co2_g", quantity: 500 },
        { day: "2026-12-09", source: "ovh", metric: "storage_gb_hour", quantity: 10 },
      ],
      factors,
    );
    expect(rows).toEqual([{ month: "2026-12", source: "exoscale", grams: 500, providerGrams: 500 }]);
    expect(missing).toEqual([{ source: "ovh", metric: "storage_gb_hour" }]);
  });
});

describe("computeRecords", () => {
  it("counts an instance for the time it ran", () => {
    const records = computeRecords([{ instance_id: "a", name: "node", vcpus: 4, memory_mb: 8192, local_gb: 0, hours: 0.25 }], new Date("2026-12-19T10:00:00Z"));
    expect(records.map(({ metric, quantity }) => [metric, quantity])).toEqual([
      ["instance_hour", 0.25],
      ["vcpu_hour", 1],
      ["ram_gb_hour", 2],
    ]);
  });
});

describe("storageCollector", () => {
  it("adds the volumes and the latest metered object size", async () => {
    vi.stubEnv("OS_AUTH_URL", "https://cloud.test/v3");
    vi.stubEnv("OS_REGION_NAME", "");
    const catalog = ["volumev3", "metric"].map((type) => ({ type, endpoints: [{ interface: "public", region: "r", url: `https://cloud.test/${type}` }] }));
    const answers = [
      Response.json({ token: { project: { id: "p" }, catalog } }, { headers: { "x-subject-token": "t" } }),
      Response.json({ volumes: [{ id: "v1", name: "data", size: 20 }] }),
      Response.json([{ metrics: { "storage.objects.size": "m1" } }]),
      Response.json([
        ["2026-12-23T00:10:00+00:00", 300, 3e9],
        ["2026-12-22T23:00:00+00:00", 3600, 1e9],
      ]),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => answers.shift()!),
    );
    const { records } = await storageCollector.collect(null, new Date("2026-12-23T00:40:00Z"), new Map());
    expect(records.map((record) => [record.resourceKey, record.quantity])).toEqual([
      ["v1", 20],
      ["object-storage", 3],
    ]);
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
});

describe("exoscaleAuthorization", () => {
  it("signs the query arguments and names them", () => {
    const header = exoscaleAuthorization("EXOkey", "secret", "/v2/report", [["from", "2026-12-01"]], 1599140767);
    expect(header).toMatch(/^EXO2-HMAC-SHA256 credential=EXOkey,signed-query-args=from,expires=1599140767,signature=[A-Za-z0-9+/]{43}=$/);
  });
});

describe("exoscaleCollector", () => {
  it("skips a day that has no report yet", async () => {
    vi.stubEnv("EXOSCALE_API_KEY", "EXOkey");
    vi.stubEnv("EXOSCALE_API_SECRET", "secret");
    const report = { impact: { GWP: { unit: "kg CO2 eq", value: 0.5 } } };
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(Response.json(report))
        .mockImplementation(async () => new Response(null, { status: 204 })),
    );
    const { records } = await exoscaleCollector.collect(new Date("2026-12-20T00:00:00Z"), new Date("2026-12-23T01:00:00Z"), new Map());
    expect(records.map((record) => [record.periodStart.toISOString().slice(0, 10), record.quantity])).toEqual([["2026-12-20", 500]]);
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
});

describe("instanceHours", () => {
  it("adds up instance leaves only", () => {
    const leaf = (value: number) => ({ usage: { unit: "hours", value } });
    const zones = { "ch-dk-2": { resources: { compute: { instance: { cpu: { mega: leaf(200) }, standard: { medium: leaf(720) } } }, other: leaf(5) } } };
    expect(instanceHours(zones)).toBe(920);
  });
});

describe("parseLlmUsage", () => {
  const now = new Date("2026-12-19T10:42:00Z");

  it("turns a call into hourly records", () => {
    const result = parseLlmUsage({ provider: "anthropic", service: "bot", model: "claude", inputTokens: 100, outputTokens: 0 }, now);
    expect(result).toEqual({
      ok: true,
      records: [
        {
          source: "anthropic",
          metric: "llm_input_token",
          resourceKey: "bot/claude",
          label: "bot/claude",
          periodStart: new Date("2026-12-19T10:00:00Z"),
          quantity: 100,
        },
      ],
    });
  });

  it("accepts a model id with a slash, not a service", () => {
    const call = { provider: "infomaniak", service: "bot", model: "Qwen/Qwen3", inputTokens: 1, outputTokens: 0 };
    expect(parseLlmUsage(call, now).ok).toBe(true);
    expect(parseLlmUsage({ ...call, service: "a/b" }, now).ok).toBe(false);
  });

  it("names every invalid field", () => {
    const result = parseLlmUsage({ provider: "other", service: "", model: "m", inputTokens: -1 }, now);
    expect(result.ok ? [] : Object.keys(result.errors)).toEqual(["provider", "service", "inputTokens", "outputTokens"]);
  });
});

describe("spreadInvoice", () => {
  it("shares the figure between the days of the period", () => {
    const days = spreadInvoice({ source: "infomaniak", periodFrom: "2026-12-31", periodTo: "2027-01-01", kilograms: 2 });
    expect(days.map(({ day, quantity }) => [day, quantity])).toEqual([
      ["2026-12-31", 1000],
      ["2027-01-01", 1000],
    ]);
  });
});

describe("summarize", () => {
  const factors: Factor[] = [{ source: null, metric: "vcpu_hour", grams: 1000, validFrom: "2020-01-01" }];
  const usage = [
    { day: "2026-01-10", source: "infomaniak" as const, metric: "vcpu_hour" as const, quantity: 4 },
    { day: "2026-01-10", source: "infomaniak" as const, metric: "instance_hour" as const, quantity: 2 },
    { day: "2026-01-10", source: "exoscale" as const, metric: "co2_g" as const, quantity: 1000 },
  ];

  it("deducts offsets from their provider only, without going below zero", () => {
    const summary = summarize(usage, factors, [{ source: "infomaniak", percent: 200, validFrom: "2026-01-01", validTo: null }], "2026-01-15");
    expect(summary.months[0]!.providers).toMatchObject([
      { source: "infomaniak", gross: 4, compensated: 8, net: 0, instanceHours: 2, vcpuHours: 4, compute: 4 },
      { source: "exoscale", gross: 1, compensated: 0, net: 1, reported: 1 },
    ]);
    expect([summary.yearKilograms, summary.yearNetKilograms]).toEqual([5, 1]);
  });

  it("ignores an offset outside its period", () => {
    const summary = summarize(usage, factors, [{ source: "infomaniak", percent: 100, validFrom: "2025-01-01", validTo: "2025-12-31" }], "2026-01-15");
    expect(summary.yearNetKilograms).toBe(5);
  });
});

describe("counterDelta", () => {
  it("counts what was added, from zero again after a restart", () => {
    expect([counterDelta(undefined, 50), counterDelta(50, 80), counterDelta(80, 10)]).toEqual([0, 30, 10]);
  });
});

describe("invoicedUsage", () => {
  it("leaves out the days still to come", () => {
    const days = invoicedUsage([{ source: "infomaniak", periodFrom: "2026-12-18", periodTo: "2026-12-21", kilograms: 4 }], "2026-12-19");
    expect(days.map(({ day }) => day)).toEqual(["2026-12-18", "2026-12-19"]);
  });
});

describe("actionStatus", () => {
  it("places the period around today, both ends included", () => {
    const status = (validFrom: string, validTo: string | null) => actionStatus({ validFrom, validTo }, "2026-12-19");
    expect([status("2026-12-20", null), status("2025-01-01", "2026-12-18"), status("2025-01-01", "2026-12-19")]).toEqual(["upcoming", "ended", "active"]);
  });
});

describe("previousMonth", () => {
  it("crosses the year", () => {
    expect([previousMonth("2026-01"), previousMonth("2026-12")]).toEqual(["2025-12", "2026-11"]);
  });
});

describe("collector error codes", () => {
  it("keeps the status and hides older raw messages", () => {
    expect(readErrorCode(toErrorCode(new HttpError("GET x answered 401", 401)))).toEqual({ key: "http", status: "401" });
    expect(readErrorCode("GET x answered 401").key).toBe("unknown");
  });
});

describe("parseVisits", () => {
  const now = new Date("2026-03-10T12:00:00Z");

  it("accepts a daily total", () => {
    expect(parseVisits({ service: "gc-stats", day: "2026-03-09", visits: 12, bots: 3 }, now)).toEqual({
      ok: true,
      record: { service: "gc-stats", day: "2026-03-09", visits: 12, bots: 3 },
    });
  });

  it("names every invalid value", () => {
    const result = parseVisits({ service: "", day: "2026-02-30", visits: -1, bots: 1.5 }, now);
    expect(result.ok ? [] : Object.keys(result.errors)).toEqual(["service", "day", "visits", "bots"]);
  });
});

describe("groupDays", () => {
  const point = (day: string, gross: number) => ({ day, source: "ovh" as const, gross, net: gross });
  const days = [point("2026-01-04", 1), point("2026-01-05", 2), point("2026-01-11", 4), point("2026-02-01", 8)];

  it("sums weeks starting on Monday", () => {
    const weeks = groupDays(days, { from: "2026-01-01", to: "2026-01-31", step: "week" });
    expect(weeks.map((w) => [w.key, w.gross])).toEqual([
      ["2025-12-29", 1],
      ["2026-01-05", 6],
    ]);
  });

  it("only counts the selected days of a month", () => {
    const months = groupDays(days, { from: "2026-01-05", to: "2026-02-01", step: "month" });
    expect(months.map((m) => [m.key, m.gross, m.sources.ovh?.gross])).toEqual([
      ["2026-01", 6, 6],
      ["2026-02", 8, 8],
    ]);
  });
});

describe("toVisitHash", () => {
  const request = (agent: string, forwarded = "203.0.113.7") => new Headers({ "user-agent": agent, "x-forwarded-for": forwarded });
  const browser = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0";

  it("tells bots from people", () => {
    expect(toVisitHash(request(browser), "2026-03-09", "key").bot).toBe(false);
    expect(toVisitHash(request("Mozilla/5.0 (compatible; Googlebot/2.1)"), "2026-03-09", "key").bot).toBe(true);
    expect(toVisitHash(request(""), "2026-03-09", "key").bot).toBe(true);
  });

  it("changes every day and ignores forged addresses", () => {
    const hash = (day: string, forwarded?: string) => toVisitHash(request(browser, forwarded), day, "key").hash;
    expect(hash("2026-03-09", "1.2.3.4, 203.0.113.7")).toBe(hash("2026-03-09"));
    expect(hash("2026-03-10")).not.toBe(hash("2026-03-09"));
  });
});

describe("title translations", () => {
  const input = { day: "2026-03-09", titleFr: "Lancement", titleEn: "Launch", translations: { es: " Lanzamiento ", de: "" } };

  it("keeps the filled languages only", () => {
    const result = validateCarbonMilestone(input);
    expect(result.ok && result.value.titleTranslations).toEqual({ es: "Lanzamiento" });
  });

  it("refuses a title too long or an unknown language", () => {
    const long = validateCarbonMilestone({ ...input, translations: { es: "a".repeat(201) } });
    expect(long.ok ? {} : long.errors).toEqual({ title_es: "tooLong" });
    const unknown = validateCarbonMilestone({ ...input, translations: { xx: "Launch" } });
    expect(unknown.ok ? {} : unknown.errors).toEqual({ translations: "invalidChoice" });
  });

  it("falls back to English", () => {
    const row = { titleFr: "Lancement", titleEn: "Launch", titleTranslations: { es: "Lanzamiento" } };
    expect(["fr", "es", "de"].map((locale) => carbonTitle(row, locale))).toEqual(["Lancement", "Lanzamiento", "Launch"]);
  });
});
