// src/middleware/zodErrorFormatter.ts
import type { Context, MiddlewareHandler } from "hono";
import type { CustomResponseHelpers, ValidationError } from "@/utils/response";
import { z, ZodError, type ZodTypeAny } from "zod";

// ---- Types ----
type ApiContext = Context & { api?: CustomResponseHelpers };

// Union hasil safeParse (agnostik versi Zod)
type SafeParseResult = { success: true; data: unknown } | { success: false; error: ZodError };

type InferValidated<T extends ZodTypeAny> = z.infer<T>;
type ValidatedBody<T extends ZodTypeAny> = InferValidated<T> extends { body: infer B } ? B : InferValidated<T>;
type ValidatedParams<T extends ZodTypeAny> = InferValidated<T> extends { params: infer P } ? P : undefined;
type ValidatedQuery<T extends ZodTypeAny> = InferValidated<T> extends { query: infer Q } ? Q : undefined;

type ValidatedVariables<T extends ZodTypeAny> = {
  validated: InferValidated<T>;
  validatedBody: ValidatedBody<T>;
  validatedParams: ValidatedParams<T>;
  validatedQuery: ValidatedQuery<T>;
};

type ValidatedEnv<T extends ZodTypeAny> = {
  Variables: ValidatedVariables<T>;
};

// ---- Utils ----
const toFieldPath = (path: readonly PropertyKey[]) =>
  path.map((seg) => (typeof seg === "symbol" ? seg.description ?? String(seg) : String(seg))).join(".");

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });

const respondValidation = (c: ApiContext, errors: ValidationError[]): Response => {
  if (c.api?.validationError) return c.api.validationError(errors);
  return json({ success: false, errors }, 422);
};

const respondError = (c: ApiContext, message = "An unexpected error occurred.", status = 500): Response => {
  if (c.api?.error) return c.api.error(message, status);
  return json({ success: false, message }, status);
};

// Kumpulkan input request konsisten
async function collectRequestInput(c: Context) {
  const params = c.req.param();

  // Query support multi-value
  const sp = new URL(c.req.url).searchParams;
  const query: Record<string, string | string[]> = {};
  sp.forEach((value, key) => {
    if (query[key] === undefined) query[key] = value;
    else if (Array.isArray(query[key])) (query[key] as string[]).push(value);
    else query[key] = [query[key] as string, value];
  });

  // Body
  const contentType = c.req.header("content-type") ?? "";
  let body: unknown = {};
  try {
    if (contentType.includes("application/json")) {
      body = await c.req.json();
    } else if (contentType.includes("application/x-www-form-urlencoded") || contentType.includes("multipart/form-data")) {
      body = await c.req.parseBody();
    } else {
      body = {};
    }
  } catch {
    body = {};
  }

  return { params, query, body };
}

// ---- Formatter opsional ----
export function customZodErrorFormatter(result: SafeParseResult, c: Context) {
  if (!result.success) {
    const formattedErrors: ValidationError[] = result.error.issues.map((err) => ({
      field: toFieldPath(err.path),
      message: err.message,
    }));
    return respondValidation(c as ApiContext, formattedErrors);
  }
  return undefined;
}

// ---- Helper fungsi ----
export async function validateRequest<T extends ZodTypeAny>(c: Context, schema: T): Promise<z.infer<T> | Response> {
  const rawInput = await collectRequestInput(c);

  // Hasilnya kompatibel dengan SafeParseResult lokal kita
  const result = schema.safeParse(rawInput) as SafeParseResult;

  if (!result.success) {
    const validationErrors: ValidationError[] = result.error.issues.map((issue) => ({
      field: toFieldPath(issue.path),
      message: issue.message,
    }));
    return respondValidation(c as ApiContext, validationErrors);
  }
  return result.data as z.infer<T>;
}

// ---- Middleware siap pakai ----
export function validateMiddleware<T extends ZodTypeAny>(schema: T): MiddlewareHandler<ValidatedEnv<T>> {
  return async (c, next) => {
    const parsed = await validateRequest(c, schema);
    if (parsed instanceof Response) return parsed; // finalize 422
    const record = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : undefined;
    const hasBody = record ? Object.prototype.hasOwnProperty.call(record, "body") : false;
    const bodyValue = hasBody ? record?.body : parsed;

    c.set("validated", parsed as InferValidated<T>);
    c.set("validatedBody", bodyValue as ValidatedBody<T>);
    c.set("validatedParams", record?.params as ValidatedParams<T>);
    c.set("validatedQuery", record?.query as ValidatedQuery<T>);
    return await next();
  };
}

type ValidatedSection = "body" | "params" | "query";

function pickSection(value: unknown, section: ValidatedSection) {
  if (value === undefined || value === null) {
    return section === "body" ? value : undefined;
  }
  if (typeof value !== "object") {
    return section === "body" ? value : undefined;
  }
  const record = value as Record<string, unknown>;
  if (record[section] !== undefined) return record[section];
  return section === "body" ? value : undefined;
}

export function getValidated<T = unknown>(c: Context): T;
export function getValidated<T = unknown>(c: Context, section: ValidatedSection): T;
export function getValidated<T = unknown>(c: Context, section?: ValidatedSection) {
  const value = c.get("validated");
  if (section === undefined) return value as T;
  return pickSection(value, section) as T;
}
