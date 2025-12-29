// files.ts
import { mkdir, access, stat, writeFile, unlink } from "fs/promises";
import { constants as FS_CONSTANTS } from "fs";
import * as path from "path";
import mime from "mime";

/** =========================
 *  Base path
 *  ========================= */
const DEFAULT_BASE_PATH = "./files";
export function getBasePath(): string {
  const raw = process.env.FILES_BASE_PATH || DEFAULT_BASE_PATH;
  return path.resolve(raw);
}

/** =========================
 *  Helpers sanitasi path
 *  ========================= */
function replaceAll(str: string, find: string, repl: string) {
  return str.split(find).join(repl);
}

function sanitizeSegment(seg: string): string {
  let s = replaceAll(seg, "\\", "/");
  s = s.replace(/[^\w.-]+/g, ""); // hanya huruf/angka/_ . -
  s = s.replace(/^\/+|\/+$/g, ""); // trim slash
  if (s === "." || s === "..") return "";
  return s;
}

function sanitizeFolder(folder?: string): string[] {
  if (!folder) return [];
  const cleaned = replaceAll(folder, "\\", "/")
    .replace(/\/{2,}/g, "/")
    .replace(/^\/+|\/+$/g, "");
  return cleaned.split("/").map(sanitizeSegment).filter(Boolean);
}

/** =========================
 *  Ensure direktori
 *  ========================= */
export async function ensureDirExists(dir?: string): Promise<string> {
  const target = path.resolve(dir ?? getBasePath());
  try {
    await access(target, FS_CONSTANTS.F_OK);
    return target;
  } catch {
    await mkdir(target, { recursive: true });
    return target;
  }
}

export async function ensureSubdirExists(folder: string): Promise<string> {
  const base = getBasePath();
  const segs = sanitizeFolder(folder);
  const full = path.resolve(base, ...segs);
  await mkdir(full, { recursive: true });
  return full;
}

function resolveDirNoCreate(folder?: string): string {
  const base = getBasePath();
  const segs = sanitizeFolder(folder);
  return path.resolve(base, ...segs);
}

/** =========================
 *  Cek keberadaan file
 *  ========================= */
export async function fileExists(fileName: string, folder?: string): Promise<{ exists: boolean; absPath: string; relPath: string }> {
  if (!fileName || typeof fileName !== "string") {
    throw new Error("fileExists: 'fileName' harus string non-kosong");
  }
  if (fileName.includes("/") || fileName.includes("\\")) {
    throw new Error("fileExists: 'fileName' tidak boleh mengandung path separator");
  }

  const dir = resolveDirNoCreate(folder);
  const absPath = path.join(dir, fileName);
  const relPath = path.relative(getBasePath(), absPath).split(path.sep).join("/");

  try {
    await access(absPath, FS_CONSTANTS.F_OK);
    const st = await stat(absPath);
    return { exists: st.isFile(), absPath, relPath };
  } catch {
    return { exists: false, absPath, relPath };
  }
}

/** =========================
 *  Upload base64 (WAJIB ada MIME)
 *  ========================= */
export type UploadedFileInfo = {
  absPath: string;
  relPath: string;
  filename: string;
  size: number;
  type: string; // MIME
};

const DATA_URL_RX = /^data:([-\w.+/]+);base64,([A-Za-z0-9+/=]+)\s*$/;

function makeFilename(ext?: string, prefix = "file"): string {
  const ts = Date.now();
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${ts}-${rand}${ext ?? ""}`;
}

/**
 * Upload dari data URL base64 (WAJIB mengandung MIME).
 * - dataUrl: "data:<mime>;base64,<data>"
 * - folder: subfolder relatif terhadap base path (opsional)
 * - allowedMime: whitelist MIME (opsional)
 * - maxSizeBytes: batas ukuran byte setelah decode (opsional)
 */
export async function uploadBase64DataUrl(
  dataUrl: string,
  folder?: string,
  allowedMime?: string[],
  maxSizeBytes?: number
): Promise<UploadedFileInfo> {
  if (!dataUrl || typeof dataUrl !== "string") {
    throw new Error("uploadBase64DataUrl: input harus string non-kosong");
  }

  const m = DATA_URL_RX.exec(dataUrl.trim());
  if (!m) {
    throw new Error("uploadBase64DataUrl: format tidak valid. Harus 'data:<mime>;base64,<data>'");
  }

  const mimeType = m[1];
  const b64 = m[2];

  if (allowedMime && allowedMime.length > 0 && !allowedMime.includes(mimeType)) {
    throw new Error(`Tipe file tidak diizinkan: ${mimeType}`);
  }

  let buf: Buffer;
  try {
    buf = Buffer.from(b64, "base64");
  } catch {
    throw new Error("uploadBase64DataUrl: gagal decode base64");
  }
  if (!buf.length) {
    throw new Error("uploadBase64DataUrl: hasil decode kosong");
  }
  if (typeof maxSizeBytes === "number" && buf.length > maxSizeBytes) {
    throw new Error(`Ukuran file melebihi batas: ${buf.length} > ${maxSizeBytes} bytes`);
  }

  const extFromMime = mime.getExtension(mimeType);
  const ext = extFromMime ? `.${extFromMime}` : undefined;

  const targetDir = folder ? await ensureSubdirExists(folder) : await ensureDirExists();

  const prefix = mimeType.startsWith("image/") ? "image" : "file";
  const filename = makeFilename(ext, prefix);
  const absPath = path.join(targetDir, filename);

  await writeFile(absPath, buf);

  const relPath = path.relative(getBasePath(), absPath).split(path.sep).join("/");

  return {
    absPath,
    relPath,
    filename,
    size: buf.length,
    type: mimeType,
  };
}
// --- helper privat untuk normalisasi & validasi relPath ---
function normalizeRelPath(relPath: string): string {
  // ubah backslash → slash, hilangkan duplikat slash, trim leading/trailing slash
  const s = relPath
    .replace(/\\+/g, "/")
    .replace(/\/{2,}/g, "/")
    .replace(/^\/+|\/+$/g, "");
  if (!s) throw new Error("deleteByRelPath: 'relPath' kosong");
  if (s.includes("..")) throw new Error("deleteByRelPath: traversal '..' terdeteksi");
  return s;
}

/**
 * Hapus file berdasarkan NAMA FILE di folder opsional.
 * - fileName: nama file saja (tanpa path). Akan ditolak jika mengandung '/' atau '\'.
 * - folder: subfolder opsional relatif ke base path.
 * Return: { deleted, absPath, relPath, reason? }
 */
export async function deleteFile(
  fileName: string,
  folder?: string
): Promise<{ deleted: boolean; absPath: string; relPath: string; reason?: string }> {
  if (!fileName || typeof fileName !== "string") {
    throw new Error("deleteFile: 'fileName' harus string non-kosong");
  }
  if (fileName.includes("/") || fileName.includes("\\")) {
    throw new Error("deleteFile: 'fileName' tidak boleh mengandung path separator");
  }

  const dir = resolveDirNoCreate(folder);
  const absPath = path.join(dir, fileName);
  const base = getBasePath();
  const relPath = path.relative(base, absPath).split(path.sep).join("/");

  // Pastikan masih di bawah base
  const absBase = path.resolve(base);
  const absResolved = path.resolve(absPath);
  if (!absResolved.startsWith(absBase + path.sep) && absResolved !== absBase) {
    throw new Error("deleteFile: path di luar base path");
  }

  try {
    await unlink(absPath);
    return { deleted: true, absPath, relPath };
  } catch (e: any) {
    // jika tidak ada, anggap tidak terhapus tapi tidak fatal
    return { deleted: false, absPath, relPath, reason: e?.message ?? "unlink failed" };
  }
}

/**
 * Hapus file berdasarkan RELATIVE PATH (mis. hasil `uploadBase64DataUrl` → `relPath`).
 * - relPath: path relatif terhadap base (contoh: "users/u_1/avatars/image-xxx.png")
 * Return: { deleted, absPath, relPath, reason? }
 */
export async function deleteByRelPath(relPath: string): Promise<{ deleted: boolean; absPath: string; relPath: string; reason?: string }> {
  const base = getBasePath();
  const safeRel = normalizeRelPath(relPath);
  const absPath = path.resolve(base, safeRel);

  // Pastikan masih di bawah base
  const absBase = path.resolve(base);
  if (!absPath.startsWith(absBase + path.sep) && absPath !== absBase) {
    throw new Error("deleteByRelPath: path di luar base path");
  }

  try {
    await unlink(absPath);
    return { deleted: true, absPath, relPath: safeRel };
  } catch (e: any) {
    return { deleted: false, absPath, relPath: safeRel, reason: e?.message ?? "unlink failed" };
  }
}