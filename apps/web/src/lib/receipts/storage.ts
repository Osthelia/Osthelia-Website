import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { reportError } from "@/lib/monitoring/report-error";

/** "private" holds the full receipts, "public" the anonymized copies. */
export type Visibility = "private" | "public";

const API = "https://api.infomaniak.com";

function kdriveConfig() {
  const { KDRIVE_TOKEN: token, KDRIVE_DRIVE_ID: drive, KDRIVE_PRIVATE_DIR_ID: privateDir, KDRIVE_PUBLIC_DIR_ID: publicDir } = process.env;
  if (!token || !drive || !privateDir || !publicDir) return null;
  return { token, drive, directories: { private: privateDir, public: publicDir } };
}

/** Local folder used in development when kDrive is not configured. */
const LOCAL_ROOT = path.join(process.cwd(), ".data", "receipts");

export function isStorageAvailable(): boolean {
  return kdriveConfig() !== null || process.env.NODE_ENV !== "production";
}

function localPath(visibility: Visibility, id: string) {
  // Ids are generated here, but a stored value is never trusted as a path.
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Invalid receipt id");
  return path.join(LOCAL_ROOT, visibility, id);
}

async function kdriveFetch(config: KDriveConfig, url: string, init: RequestInit = {}) {
  const response = await fetch(`${API}${url}`, { ...init, headers: { ...init.headers, Authorization: `Bearer ${config.token}` }, cache: "no-store" });
  if (!response.ok) {
    // The API explains the refusal in its JSON body (bad token, missing scope, unknown folder).
    const detail = (await response.text().catch(() => "")).slice(0, 300);
    throw new Error(`kDrive ${init.method ?? "GET"} ${url.split("?")[0]} failed with ${response.status}: ${detail}`);
  }
  return response;
}

type KDriveConfig = NonNullable<ReturnType<typeof kdriveConfig>>;

type DriveFile = { id: number; name: string; type: string };

/** Looks a subfolder up by name (case insensitive), following the pages of the listing. */
async function findFolder(config: KDriveConfig, parentId: string, name: string): Promise<string | null> {
  let cursor: string | undefined;
  do {
    const query = new URLSearchParams({ limit: "200", ...(cursor ? { cursor } : {}) });
    const response = await kdriveFetch(config, `/3/drive/${config.drive}/files/${parentId}/files?${query}`);
    const json = (await response.json()) as { data?: DriveFile[]; cursor?: string; has_more?: boolean };
    const match = json.data?.find((file) => file.type === "dir" && file.name.toLowerCase() === name.toLowerCase());
    if (match) return String(match.id);
    cursor = json.has_more ? json.cursor : undefined;
  } while (cursor);
  return null;
}

async function createFolder(config: KDriveConfig, parentId: string, name: string): Promise<string> {
  const response = await kdriveFetch(config, `/3/drive/${config.drive}/files/${parentId}/directory`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
  const json = (await response.json()) as { data?: { id?: number | string } };
  if (json.data?.id === undefined) throw new Error("kDrive folder creation returned no id");
  return String(json.data.id);
}

// Folder ids by visibility and name. The promise is shared, so two uploads for a new provider create the folder once.
const folderCache = new Map<string, Promise<string>>();

function resolveFolder(config: KDriveConfig, visibility: Visibility, name: string): Promise<string> {
  const key = `${visibility}/${name.toLowerCase()}`;
  let folder = folderCache.get(key);
  if (!folder) {
    const parent = config.directories[visibility];
    folder = findFolder(config, parent, name).then((id) => id ?? createFolder(config, parent, name));
    // A failure is not kept, the next upload tries again.
    folder.catch(() => folderCache.delete(key));
    folderCache.set(key, folder);
  }
  return folder;
}

/** Stores a file in the given subfolder (created when missing) and returns the id to keep in the database. */
export async function storeReceiptFile(visibility: Visibility, folder: string, fileName: string, mime: string, bytes: Uint8Array): Promise<string> {
  const config = kdriveConfig();
  if (!config) {
    if (process.env.NODE_ENV === "production") throw new Error("Receipt storage is not configured");
    const id = randomUUID();
    await mkdir(path.dirname(localPath(visibility, id)), { recursive: true });
    await writeFile(localPath(visibility, id), bytes);
    return id;
  }
  const query = new URLSearchParams({
    directory_id: await resolveFolder(config, visibility, folder),
    file_name: fileName,
    total_size: String(bytes.byteLength),
    conflict: "rename",
  });
  const response = await kdriveFetch(config, `/3/drive/${config.drive}/upload?${query}`, {
    method: "POST",
    headers: { "Content-Type": mime },
    body: bytes as BodyInit,
  });
  const json = (await response.json()) as { data?: { id?: number | string; file?: { id?: number | string } } };
  const id = json.data?.file?.id ?? json.data?.id;
  if (id === undefined) throw new Error("kDrive upload returned no file id");
  return String(id);
}

export async function readReceiptFile(visibility: Visibility, id: string): Promise<Uint8Array | null> {
  const config = kdriveConfig();
  try {
    if (!config) return new Uint8Array(await readFile(localPath(visibility, id)));
    const response = await kdriveFetch(config, `/2/drive/${config.drive}/files/${encodeURIComponent(id)}/download`);
    return new Uint8Array(await response.arrayBuffer());
  } catch (error) {
    reportError("[receipts] could not read a file", error);
    return null;
  }
}

/** Best effort: a file that cannot be removed is logged, never blocks the caller. */
export async function deleteReceiptFile(visibility: Visibility, id: string | null | undefined): Promise<void> {
  if (!id) return;
  const config = kdriveConfig();
  try {
    if (!config) await rm(localPath(visibility, id), { force: true });
    else await kdriveFetch(config, `/2/drive/${config.drive}/files/${encodeURIComponent(id)}`, { method: "DELETE" });
  } catch (error) {
    reportError("[receipts] could not delete a file", error);
  }
}
