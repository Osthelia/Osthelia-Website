import { BlockList, isIP } from "node:net";

/** The host a request was sent to, read the way Better Auth reads it. */
export function requestHost(request: Request) {
  return request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? new URL(request.url).host;
}

/** Whether a hostname is this machine: `localhost`, a `*.localhost` name or a loopback address. */
export function isLoopbackHost(hostname: string) {
  const host = hostname.toLowerCase().replace(/^\[(.*)\]$/, "$1");
  return host === "localhost" || host.endsWith(".localhost") || host === "::1" || /^127(\.\d{1,3}){3}$/.test(host);
}

/** Whether a URL may carry tokens or personal data: https, or http to this machine for local development. */
export function isSecureUrl(url: URL) {
  return url.protocol === "https:" || (url.protocol === "http:" && isLoopbackHost(url.hostname));
}

/** Parses IP addresses and CIDR ranges such as `10.0.0.0/8` or `::1`. Throws on anything else. */
export function proxyList(entries: string[]) {
  const list = new BlockList();
  for (const entry of entries) {
    const [address = "", prefix, ...rest] = entry.split("/");
    const version = isIP(address);
    const maxBits = version === 6 ? 128 : 32;
    const bits = prefix === undefined ? maxBits : Number(prefix);
    if (!version || rest.length > 0 || (prefix !== undefined && !/^\d{1,3}$/.test(prefix)) || bits > maxBits) {
      throw new Error(`Not an IP address or CIDR range: ${entry}`);
    }
    list.addSubnet(address, bits, version === 6 ? "ipv6" : "ipv4");
  }
  return list;
}

/** Whether an address (as Node reports a socket's peer) is in the list. */
export function isListed(list: BlockList, address: string | undefined) {
  const version = address ? isIP(address) : 0;
  return version !== 0 && list.check(address!, version === 6 ? "ipv6" : "ipv4");
}

/**
 * The client in an `X-Forwarded-For` chain that trusted proxies sent: the last address that isn't one of them, or the
 * first one when all of them are (a client inside the cluster). Undefined when the chain names no valid address.
 */
export function forwardedClient(list: BlockList, header: string | null) {
  const chain = (header ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  for (const address of chain.toReversed()) {
    if (!isListed(list, address)) return isIP(address) ? address : undefined;
  }
  return chain[0];
}
