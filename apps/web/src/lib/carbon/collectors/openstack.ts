import { completeSlots, HOUR_MS, startOfHour } from "../time";
import { fetchOk, type Collector, type Counter, type UsageRecord } from "../types";

/** Infomaniak Public Cloud, through the standard OpenStack APIs with an application credential. */

// History read on the first run, then the most read by one run so it ends in time.
const FIRST_RUN_HOURS = 24 * 7;
const MAX_HOURS_PER_RUN = 72;

const isConfigured = () => !!(process.env.OS_AUTH_URL && process.env.OS_APPLICATION_CREDENTIAL_ID && process.env.OS_APPLICATION_CREDENTIAL_SECRET);

type CatalogEntry = { type: string; endpoints: { interface: string; region: string; url: string }[] };

async function connect() {
  const response = await fetchOk(`${process.env.OS_AUTH_URL!.replace(/\/$/, "")}/auth/tokens`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      auth: {
        identity: {
          methods: ["application_credential"],
          application_credential: { id: process.env.OS_APPLICATION_CREDENTIAL_ID, secret: process.env.OS_APPLICATION_CREDENTIAL_SECRET },
        },
      },
    }),
  });
  const token = response.headers.get("x-subject-token");
  const { token: body } = (await response.json()) as { token: { project: { id: string }; catalog: CatalogEntry[] } };
  if (!token) throw new Error("OpenStack returned no token");

  const endpoint = (...types: string[]) => {
    const region = process.env.OS_REGION_NAME;
    const found = body.catalog
      .filter((entry) => types.includes(entry.type))
      .flatMap((entry) => entry.endpoints)
      .find((e) => e.interface === "public" && (!region || e.region === region));
    if (!found) throw new Error(`OpenStack catalog has no ${types[0]} endpoint`);
    return found.url.replace(/\/$/, "");
  };
  return { projectId: body.project.id, endpoint, headers: { "X-Auth-Token": token } };
}

export type ServerUsage = { instance_id: string; name: string; vcpus: number; memory_mb: number; local_gb: number; hours: number };

/** `hours` is the time the instance existed inside the hour asked, so a short-lived node counts for what it ran. */
export function computeRecords(servers: ServerUsage[], periodStart: Date): UsageRecord[] {
  return servers.flatMap((server) => {
    const base = { source: "infomaniak" as const, resourceKey: server.instance_id, label: server.name, periodStart };
    return [
      { ...base, metric: "instance_hour" as const, quantity: server.hours },
      { ...base, metric: "vcpu_hour" as const, quantity: server.vcpus * server.hours },
      { ...base, metric: "ram_gb_hour" as const, quantity: (server.memory_mb / 1024) * server.hours },
      { ...base, metric: "storage_gb_hour" as const, quantity: server.local_gb * server.hours },
    ].filter((record) => record.quantity > 0);
  });
}

export const computeCollector: Collector = {
  name: "infomaniak-compute",
  isConfigured,
  async collect(coveredUntil, now) {
    const from = coveredUntil ?? new Date(startOfHour(now).getTime() - FIRST_RUN_HOURS * HOUR_MS);
    const hours = completeSlots(from, now, HOUR_MS, MAX_HOURS_PER_RUN);
    if (hours.length === 0) return { records: [], coveredUntil: from };

    const { projectId, endpoint, headers } = await connect();
    const base = `${endpoint("compute")}/os-simple-tenant-usage/${projectId}`;
    const records: UsageRecord[] = [];
    for (const hour of hours) {
      const end = new Date(hour.getTime() + HOUR_MS);
      // Nova takes UTC times without a zone suffix.
      const query = new URLSearchParams({ start: hour.toISOString().slice(0, 19), end: end.toISOString().slice(0, 19), detailed: "1" });
      const response = await fetchOk(`${base}?${query}`, { headers });
      const { tenant_usage } = (await response.json()) as { tenant_usage: { server_usages?: ServerUsage[] } };
      records.push(...computeRecords(tenant_usage.server_usages ?? [], hour));
    }
    return { records, coveredUntil: new Date(hours.at(-1)!.getTime() + HOUR_MS) };
  },
};

type Volume = { id: string; name: string | null; size: number };

type SwiftAccount = { metrics: Record<string, string> };

/** Read from the metering service: asking Swift itself needs a role that can also delete the files. */
async function objectStorageBytes(endpoint: string, headers: Record<string, string>, now: Date): Promise<number> {
  const base = `${endpoint.replace(/\/v1$/, "")}/v1`;
  const accounts = (await (await fetchOk(`${base}/resource/swift_account`, { headers })).json()) as SwiftAccount[];
  const start = new Date(now.getTime() - 24 * HOUR_MS).toISOString();
  let bytes = 0;
  for (const { metrics } of accounts) {
    const response = await fetchOk(`${base}/metric/${metrics["storage.objects.size"]}/measures?${new URLSearchParams({ start })}`, { headers });
    // [time, granularity, value], oldest first for each granularity.
    const measures = (await response.json()) as [string, number, number][];
    const latest = [...measures].sort((a, b) => Date.parse(a[0]) - Date.parse(b[0])).at(-1);
    // No recent measure is a metering fault, not an empty account.
    if (!latest) throw new Error("Object Storage has no measure for the last day");
    bytes += latest[2];
  }
  return bytes;
}

/** Volumes and objects only have a current size, each run counts it for the running hour and a missed hour is lost. */
export const storageCollector: Collector = {
  name: "infomaniak-storage",
  isConfigured,
  async collect(_coveredUntil, now) {
    const { endpoint, headers } = await connect();
    const periodStart = startOfHour(now);
    const record = (resourceKey: string, label: string, gigabytes: number): UsageRecord => ({
      source: "infomaniak",
      metric: "storage_gb_hour",
      resourceKey,
      label,
      periodStart,
      quantity: gigabytes,
    });

    const records: UsageRecord[] = [];
    let next: string | undefined = `${endpoint("volumev3", "block-storage")}/volumes/detail`;
    while (next) {
      const page = (await (await fetchOk(next, { headers })).json()) as { volumes: Volume[]; volumes_links?: { rel: string; href: string }[] };
      records.push(...page.volumes.map((volume) => record(volume.id, volume.name || volume.id, volume.size)));
      next = page.volumes_links?.find((link) => link.rel === "next")?.href;
    }

    records.push(record("object-storage", "Object Storage", (await objectStorageBytes(endpoint("metric"), headers, now)) / 1e9));

    return { records, coveredUntil: new Date(periodStart.getTime() + HOUR_MS) };
  },
};

type LoadBalancer = { id: string; name: string | null };

/** What a counter gained since the last reading. A counter that went down has restarted from zero. */
export function counterDelta(previous: number | undefined, current: number): number {
  if (previous === undefined) return 0;
  return current >= previous ? current - previous : current;
}

/** Hours of each load balancer and the traffic that went through it. */
export const loadBalancerCollector: Collector = {
  name: "infomaniak-lb",
  isConfigured,
  async collect(_coveredUntil, now, counters) {
    const { endpoint, headers } = await connect();
    const periodStart = startOfHour(now);
    const base = `${endpoint("load-balancer").replace(/\/v2(\.0)?$/, "")}/v2/lbaas/loadbalancers`;
    const { loadbalancers } = (await (await fetchOk(base, { headers })).json()) as { loadbalancers: LoadBalancer[] };

    const records: UsageRecord[] = [];
    const next: Counter[] = [];
    for (const { id, name } of loadbalancers) {
      const record = { source: "infomaniak" as const, resourceKey: id, label: name || id, periodStart };
      records.push({ ...record, metric: "load_balancer_hour", quantity: 1 });
      const { stats } = (await (await fetchOk(`${base}/${id}/stats`, { headers })).json()) as { stats: { bytes_in: number; bytes_out: number } };
      const bytes = stats.bytes_in + stats.bytes_out;
      if (!Number.isFinite(bytes)) throw new Error("Load balancer statistics have no byte count");
      const counter = `lb:${id}`;
      const previous = counters.get(counter);
      const gained = counterDelta(previous, bytes);
      if (gained > 0) records.push({ ...record, metric: "network_gb", quantity: gained / 1e9, accumulate: true });
      next.push({ name: counter, value: bytes, previous });
    }
    return { records, coveredUntil: new Date(periodStart.getTime() + HOUR_MS), counters: next };
  },
};
