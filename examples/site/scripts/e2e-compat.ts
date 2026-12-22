// Runs the end-to-end tests of an older checkout (its example site and tests) against the server of this checkout.
// The older site installs @osthelia/auth the way a real site would: from the registry, or, when no version is named,
// from a package built out of the older checkout. Stays quiet and succeeds when the older checkout has no example site yet.
//
//   node examples/site/scripts/e2e-compat.ts --old <directory of the older checkout> [--package @osthelia/auth@1.2.3]
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const root = join(import.meta.dirname, "../../..");
const { values } = parseArgs({ options: { old: { type: "string" }, package: { type: "string" } } });
if (!values.old) throw new Error("Usage: node examples/site/scripts/e2e-compat.ts --old <directory of the older checkout> [--package @osthelia/auth@1.2.3]");
const old = resolve(values.old);

if (!existsSync(join(old, "examples/site/package.json"))) {
  console.log(`${old} has no example site, so there is nothing to check against yet.`);
  process.exit(0);
}

// npm is a .cmd file on Windows, so run its script with Node.
const npm = (args: string[], cwd: string) => execFileSync(process.execPath, [process.env.npm_execpath!, ...args], { cwd, stdio: "inherit" });
const work = mkdtempSync(join(tmpdir(), "osthelia-compat-"));
const site = join(work, "site");
// The server prints the emails here and the older tests read them from here.
process.env.E2E_SERVER_LOG = join(work, "server.log");
let server: ChildProcess | undefined;

try {
  // The site and its tests, on their own: nothing of the older checkout's workspace is needed to run them.
  cpSync(join(old, "examples/site"), site, {
    recursive: true,
    filter: (path) => !/[\\/](node_modules|\.next|\.e2e|test-results|playwright-report)([\\/]|$)/.test(path),
  });

  let auth = values.package;
  if (!auth) {
    // No version named: the package of the older checkout itself.
    console.log("Building @osthelia/auth from the older checkout");
    npm(["ci"], old);
    npm(["run", "build", "--workspace=packages/auth"], old);
    npm(["pack", "--pack-destination", work, "--silent"], join(old, "packages/auth"));
    const tarball = readdirSync(work).find((name) => name.endsWith(".tgz"));
    if (!tarball) throw new Error("npm pack produced no tarball");
    auth = `file:${join(work, tarball)}`;
  } else if (!/^@osthelia\/auth@\S+$/.test(auth)) {
    throw new Error("--package must look like @osthelia/auth@1.2.3");
  }
  const spec = auth.replace(/^@osthelia\/auth@/, "");

  const manifestPath = join(site, "package.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as { dependencies: Record<string, string> };
  manifest.dependencies["@osthelia/auth"] = spec;
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  console.log(`Installing the example site with @osthelia/auth ${spec}`);
  npm(["install", "--no-audit", "--no-fund", "--ignore-scripts"], site);
  npm(["exec", "--", "playwright", "install", "chromium"], site);

  // The server of this checkout, started the way the end-to-end tests start it.
  console.log("Starting the server of this checkout");
  server = spawn("node", ["examples/site/scripts/e2e-server.ts"], { cwd: root, stdio: "inherit" });
  const port = process.env.E2E_SERVER_PORT ?? "3100";
  const deadline = Date.now() + 120_000;
  while (
    !(await fetch(`http://127.0.0.1:${port}/health`).then(
      (response) => response.ok,
      () => false,
    ))
  ) {
    if (server.exitCode !== null) throw new Error("The server stopped before it was ready");
    if (Date.now() > deadline) throw new Error("The server did not become ready in time");
    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  // The tests find the running server and use it as it is.
  npm(["exec", "--", "playwright", "test"], site);
} finally {
  server?.kill("SIGTERM");
  rmSync(work, { recursive: true, force: true });
}
