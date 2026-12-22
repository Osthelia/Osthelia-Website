// Packs @osthelia/auth and checks the tarball: the contract's code and types are inside,
// and nothing imports the contract package or Better Auth. Run after the build.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const packageDir = join(import.meta.dirname, "..");
const work = mkdtempSync(join(tmpdir(), "auth-pack-"));

try {
  // npm is a .cmd file on Windows, so run its script with Node.
  execFileSync(process.execPath, [process.env.npm_execpath!, "pack", "--pack-destination", work, "--silent"], { cwd: packageDir, stdio: "inherit" });
  const tarball = readdirSync(work).find((name) => name.endsWith(".tgz"));
  if (!tarball) throw new Error("npm pack produced no tarball");
  // Relative path: GNU tar reads "C:" as a remote host.
  execFileSync("tar", ["-xzf", tarball], { cwd: work });

  const dist = join(work, "package/dist");
  const files = readdirSync(dist);
  const read = (name: string) => readFileSync(join(dist, name), "utf8");
  const problems: string[] = [];

  for (const name of files) {
    const text = read(name);
    if (/@osthelia\/id-contract/.test(text)) problems.push(`${name} mentions the contract package`);
    // Its code may be bundled in (comments name the source files), but never imported, and its types never appear.
    const imports = /(?:from|import)\s*\(?\s*["']@?better-auth/;
    if (imports.test(text) || (name.endsWith(".d.ts") && /better-auth/.test(text))) problems.push(`${name} imports Better Auth`);
  }
  // A contract export must be present as code and as a declaration.
  if (!files.some((name) => name.endsWith(".js") && read(name).includes("ErrorCode"))) problems.push("the contract's code is missing");
  if (!files.some((name) => name.endsWith(".d.ts") && read(name).includes("ErrorCode"))) problems.push("the contract's types are missing");

  if (problems.length > 0) {
    console.error(problems.join("\n"));
    process.exitCode = 1;
  } else {
    console.log(`${tarball}: contract bundled, no contract or Better Auth import`);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
