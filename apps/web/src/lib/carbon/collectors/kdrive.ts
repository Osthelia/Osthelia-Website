import { HOUR_MS, startOfHour } from "../time";
import { fetchOk, type Collector } from "../types";

/** Space used on the kSuite drive. It only has a current value, counted for the running hour. */
export const kdriveCollector: Collector = {
  name: "infomaniak-kdrive",
  isConfigured: () => !!(process.env.KDRIVE_TOKEN && process.env.KDRIVE_DRIVE_ID),
  async collect(_coveredUntil, now) {
    const response = await fetchOk(`https://api.infomaniak.com/2/drive/${process.env.KDRIVE_DRIVE_ID}`, {
      headers: { Authorization: `Bearer ${process.env.KDRIVE_TOKEN}` },
    });
    const { data } = (await response.json()) as { data?: { used_size?: unknown } };
    if (typeof data?.used_size !== "number") throw new Error("kDrive answered without used_size");
    const periodStart = startOfHour(now);
    return {
      records: [{ source: "infomaniak", metric: "drive_gb_hour", resourceKey: "kdrive", label: "kDrive", periodStart, quantity: data.used_size / 1e9 }],
      coveredUntil: new Date(periodStart.getTime() + HOUR_MS),
    };
  },
};
