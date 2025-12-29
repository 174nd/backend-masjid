import {
  DeleteObjectCommand,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  type PutObjectCommandInput,
} from "@aws-sdk/client-s3";
import { getS3Client, getS3Bucket } from "@/config/s3";
import type { Readable } from "node:stream";

type UploadBody =
  | Buffer
  | Uint8Array
  | Blob
  | string
  | Readable
  | ReadableStream<Uint8Array>;

export type AllowedContentTypes =
  | string[]
  | ((contentType: string) => boolean);

export type UploadCommonOptions = {
  bucket?: string;
  path: string;                 // wajib
  name?: string | null;         // optional; auto-generate jika kosong
  metadata?: Record<string, string>;
  noOverwrite?: boolean;        // atomic guard: If-None-Match: "*"

  // reusable validations
  maxBytes?: number;            // batas ukuran
  allowedContentTypes?: AllowedContentTypes;
};

export type UploadResult = {
  bucket: string;
  objectKey: string;
  etag?: string;
  contentType: string;
  size?: number;
};

export type StreamObjectOptions = {
  bucket?: string;
  downloadName?: string;        // optional: Content-Disposition filename
  inline?: boolean;             // default true untuk image/pdf
  cacheControl?: string;        // default "public, max-age=3600"
};

function randomId() {
  const g: any = globalThis as any;
  if (g.crypto?.randomUUID) return g.crypto.randomUUID();
  return `u_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

function sanitizePath(p: string) {
  const trimmed = (p || "").trim();
  if (!trimmed) throw new Error('"path" is required');

  const cleaned = trimmed
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .replace(/\/+$/, "")
    .replace(/\/{2,}/g, "/");

  if (!cleaned) throw new Error('"path" is invalid');
  if (cleaned.includes("..")) throw new Error('"path" is invalid');
  return cleaned;
}

function sanitizeFileName(input: string) {
  const name = (input || "").trim();
  if (!name) return "";

  const base = name.replace(/\\/g, "/").split("/").pop() || "";
  const cleaned = base
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[^a-zA-Z0-9._-]/g, "");

  return cleaned;
}

function joinKey(path: string, name: string) {
  const p = sanitizePath(path);
  const n = sanitizeFileName(name);
  if (!n) throw new Error("Invalid file name");
  return `${p}/${n}`;
}

function parseDataUri(dataUri: string): { buffer: Buffer; contentType: string } {
  const m = /^data:([^;]+);base64,(.+)$/.exec(dataUri);
  if (!m) throw new Error("Invalid data URI (expected data:<mime>;base64,<payload>)");

  const contentType = m[1];
  const b64 = m[2].replace(/\s/g, "");
  const buffer = Buffer.from(b64, "base64");
  if (!buffer.length) throw new Error("Empty base64 payload");

  return { buffer, contentType };
}

function extFromContentType(contentType: string) {
  const ct = (contentType || "").toLowerCase();
  // extend sesuai kebutuhan Anda
  if (ct === "image/jpeg") return ".jpg";
  if (ct === "image/png") return ".png";
  if (ct === "image/webp") return ".webp";
  if (ct === "image/gif") return ".gif";
  if (ct === "application/pdf") return ".pdf";
  if (ct === "application/zip") return ".zip";
  if (ct === "application/json") return ".json";
  if (ct === "text/csv") return ".csv";
  if (ct.startsWith("text/")) return ".txt";
  return "";
}

function ensureNameOrGenerate(name: string | null | undefined, contentType: string) {
  const cleaned = sanitizeFileName(name || "");
  if (cleaned) return cleaned;
  return `${randomId()}${extFromContentType(contentType)}`;
}

function isAllowedContentType(allowed: AllowedContentTypes | undefined, ct: string) {
  if (!allowed) return true;
  if (Array.isArray(allowed)) return allowed.includes(ct);
  return allowed(ct);
}

function validateSize(maxBytes: number | undefined, size: number | undefined) {
  if (typeof maxBytes === "number" && maxBytes > 0) {
    if (typeof size !== "number") {
      // untuk stream tanpa contentLength, Anda bisa pilih strict atau permissive.
      // Saya buat strict agar predictable.
      throw new Error("contentLength is required when maxBytes is set (stream upload)");
    }
    if (size > maxBytes) throw new Error(`File too large (max ${maxBytes} bytes)`);
  }
}

function bytesLength(data: Buffer | Uint8Array) {
  return Buffer.isBuffer(data) ? data.length : data.byteLength;
}

/**
 * Core uploader: dipakai oleh wrapper uploadFile/uploadDataUri/uploadBytes/uploadStream
 */
async function putObject(params: {
  bucket: string;
  key: string;
  body: UploadBody;
  contentType: string;
  contentLength?: number;
  metadata?: Record<string, string>;
  noOverwrite?: boolean;
}): Promise<{ etag?: string }> {
  const putParams: PutObjectCommandInput = {
    Bucket: params.bucket,
    Key: params.key,
    Body: params.body as any,
    ContentType: params.contentType,
    Metadata: params.metadata,
    ...(params.noOverwrite ? { IfNoneMatch: "*" } : {}),
  };

  if (typeof params.contentLength === "number") {
    putParams.ContentLength = params.contentLength;
  }

  const res = await getS3Client().send(new PutObjectCommand(putParams));
  return { etag: res.ETag || undefined };
}

/**
 * Upload dari multipart/form-data File (Hono parseBody menghasilkan File Web API).
 * Paling aman untuk file besar: gunakan stream.
 */
export async function uploadFile(opts: UploadCommonOptions & { file: File; contentType?: string }) {
  const bucket = opts.bucket || getS3Bucket();
  const contentType = opts.contentType || opts.file.type || "application/octet-stream";
  const size = opts.file.size;

  if (!isAllowedContentType(opts.allowedContentTypes, contentType)) {
    throw new Error(`Content-Type not allowed: ${contentType}`);
  }
  validateSize(opts.maxBytes, size);

  const finalName = ensureNameOrGenerate(opts.name ?? opts.file.name, contentType);
  const objectKey = joinKey(opts.path, finalName);

  const metadata: Record<string, string> = {
    ...(opts.metadata || {}),
    originalName: opts.file.name,
    uploadedAt: new Date().toISOString(),
  };

  const { etag } = await putObject({
    bucket,
    key: objectKey,
    body: opts.file.stream(),     // Web ReadableStream
    contentType,
    contentLength: size,          // penting untuk stream
    metadata,
    noOverwrite: opts.noOverwrite,
  });

  return { bucket, objectKey, etag, contentType, size } satisfies UploadResult;
}

/**
 * Upload dari JSON data URI (data:<mime>;base64,...)
 * Cocok untuk payload kecil.
 */
export async function uploadDataUri(opts: UploadCommonOptions & { dataUri: string }) {
  const bucket = opts.bucket || getS3Bucket();
  const parsed = parseDataUri(opts.dataUri);
  const contentType = parsed.contentType;
  const size = parsed.buffer.length;

  if (!isAllowedContentType(opts.allowedContentTypes, contentType)) {
    throw new Error(`Content-Type not allowed: ${contentType}`);
  }
  validateSize(opts.maxBytes, size);

  const finalName = ensureNameOrGenerate(opts.name, contentType);
  const objectKey = joinKey(opts.path, finalName);

  const metadata: Record<string, string> = {
    ...(opts.metadata || {}),
    uploadedAt: new Date().toISOString(),
  };

  const { etag } = await putObject({
    bucket,
    key: objectKey,
    body: parsed.buffer,
    contentType,
    contentLength: size,
    metadata,
    noOverwrite: opts.noOverwrite,
  });

  return { bucket, objectKey, etag, contentType, size } satisfies UploadResult;
}

/**
 * Upload dari Buffer/Uint8Array (misalnya hasil transform/resizing).
 */
export async function uploadBytes(
  opts: UploadCommonOptions & {
    data: Buffer | Uint8Array;
    contentType?: string;
    originalName?: string;
  }
) {
  const bucket = opts.bucket || getS3Bucket();
  const contentType = opts.contentType || "application/octet-stream";
  const size = bytesLength(opts.data);

  if (!isAllowedContentType(opts.allowedContentTypes, contentType)) {
    throw new Error(`Content-Type not allowed: ${contentType}`);
  }
  validateSize(opts.maxBytes, size);

  const finalName = ensureNameOrGenerate(opts.name ?? opts.originalName, contentType);
  const objectKey = joinKey(opts.path, finalName);

  const metadata: Record<string, string> = {
    ...(opts.metadata || {}),
    ...(opts.originalName ? { originalName: opts.originalName } : {}),
    uploadedAt: new Date().toISOString(),
  };

  const { etag } = await putObject({
    bucket,
    key: objectKey,
    body: opts.data,
    contentType,
    contentLength: size,
    metadata,
    noOverwrite: opts.noOverwrite,
  });

  return { bucket, objectKey, etag, contentType, size } satisfies UploadResult;
}

/**
 * Upload dari stream (Node Readable atau Web ReadableStream).
 * Disarankan untuk selalu mengisi contentLength jika memakai maxBytes atau untuk stabilitas proxy/MinIO.
 */
export async function uploadStream(
  opts: UploadCommonOptions & {
    stream: Readable | ReadableStream<Uint8Array>;
    contentType: string;
    contentLength?: number;
    originalName?: string;
  }
) {
  const bucket = opts.bucket || getS3Bucket();
  const contentType = opts.contentType;

  if (!isAllowedContentType(opts.allowedContentTypes, contentType)) {
    throw new Error(`Content-Type not allowed: ${contentType}`);
  }
  validateSize(opts.maxBytes, opts.contentLength);

  const finalName = ensureNameOrGenerate(opts.name ?? opts.originalName, contentType);
  const objectKey = joinKey(opts.path, finalName);

  const metadata: Record<string, string> = {
    ...(opts.metadata || {}),
    ...(opts.originalName ? { originalName: opts.originalName } : {}),
    uploadedAt: new Date().toISOString(),
  };

  const { etag } = await putObject({
    bucket,
    key: objectKey,
    body: opts.stream as any,
    contentType,
    contentLength: opts.contentLength,
    metadata,
    noOverwrite: opts.noOverwrite,
  });

  return {
    bucket,
    objectKey,
    etag,
    contentType,
    size: opts.contentLength,
  } satisfies UploadResult;
}

/**
 * Cek object exist (opsional, biasanya untuk UI/logic).
 * Untuk "no overwrite" yang race-safe, gunakan noOverwrite saat upload (If-None-Match:*).
 */
export async function headObject(params: { key: string; bucket?: string }) {
  const bucket = params.bucket || getS3Bucket();
  return getS3Client().send(
    new HeadObjectCommand({
      Bucket: bucket,
      Key: params.key,
    })
  );
}

export async function deleteObject(params: { key: string; bucket?: string }) {
  const bucket = params.bucket || getS3Bucket();
  await getS3Client().send(
    new DeleteObjectCommand({
      Bucket: bucket,
      Key: params.key,
    })
  );
}

/**
 * Ambil stream object dari S3/MinIO (untuk proxy streaming).
 */
export async function getObjectStream(params: { key: string; bucket?: string }) {
  const bucket = params.bucket || getS3Bucket();
  const res = await getS3Client().send(
    new GetObjectCommand({
      Bucket: bucket,
      Key: params.key,
    })
  );

  if (!res.Body) {
    const err: any = new Error("Object body is empty");
    err.status = 404;
    throw err;
  }

  return {
    body: res.Body as any,
    contentType: res.ContentType || "application/octet-stream",
    contentLength: typeof res.ContentLength === "number" ? res.ContentLength : undefined,
    etag: res.ETag || undefined,
    lastModified: res.LastModified,
  };
}

/**
 * Helper untuk membuat Response streaming (langsung cocok untuk Hono: return new Response(...))
 */
export async function streamObjectResponse(
  key: string,
  opts: StreamObjectOptions = {}
): Promise<Response> {
  const { body, contentType, contentLength } = await getObjectStream({
    key,
    bucket: opts.bucket,
  });

  const headers = new Headers();
  headers.set("Content-Type", contentType);
  if (typeof contentLength === "number") headers.set("Content-Length", String(contentLength));

  headers.set("Cache-Control", opts.cacheControl || "public, max-age=3600");

  const filename = opts.downloadName || key.split("/").pop() || "file";
  const inline = opts.inline ?? true;
  headers.set("Content-Disposition", `${inline ? "inline" : "attachment"}; filename="${filename}"`);

  return new Response(body as any, { status: 200, headers });
}
