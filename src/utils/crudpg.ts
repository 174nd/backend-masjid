// src/lib/crud-pg.ts
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  like,
  lt,
  lte,
  max,
  min,
  or,
  sql,
  getTableName,
  getTableColumns,
} from "drizzle-orm";
import type { AnyPgTable, AnyPgColumn } from "drizzle-orm/pg-core";
import { alias as aliasTable } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { db } from "@/config/database";

export type PaginationResult<T> = {
  data: T[];
  pagination: {
    page: number;
    limit: number;
    totalItems: number;
    totalPages: number;
  };
};

type OrderInput = string | Array<string>;
type SortOrder = "asc" | "desc";

/** =========================
 * Utils
 * ========================= */
function getColumnSafe<T extends AnyPgTable>(table: T, key: string): AnyPgColumn | undefined {
  const cols = getTableColumns(table) as Record<string, AnyPgColumn>;
  return cols[key];
}

/** Column registry untuk base & relasi.
 *  Key yang diterima:
 *   - "name" (base)
 *   - "roles.name" (relasi)
 *   - "roles__name" (relasi)
 */
type ColumnRegistry = Record<string, AnyPgColumn>;

/** q: OR(ilike(col, %q%)) pada daftar searchable (boleh kolom relasi) */
function buildSearchExpr(q: string | undefined, searchableKeys: string[], reg: ColumnRegistry) {
  if (!q || !q.trim() || !searchableKeys?.length) return undefined;
  const cols = searchableKeys.map((k) => reg[k]).filter(Boolean) as AnyPgColumn[];
  if (!cols.length) return undefined;
  const parts = cols.map((c) => ilike(c as any, `%${q}%`));
  return parts.slice(1).reduce((acc, cur) => sql`${acc} OR ${cur}`, parts[0] as any);
}

/** Filters fleksibel (base & relasi) */
function buildFilterConds(filters: Record<string, any>, reg: ColumnRegistry) {
  const conds: any[] = [];
  for (const [rawKey, val] of Object.entries(filters ?? {})) {
    if (rawKey.toLowerCase() === "or") {
      const groups = Array.isArray(val) ? val : val && typeof val === "object" ? Object.values(val as Record<string, any>) : [];

      const orConds = groups
        .map((group) => {
          if (!group || typeof group !== "object") return null;
          const subConds = buildFilterConds(group as Record<string, any>, reg);
          if (!subConds.length) return null;
          if (subConds.length === 1) return subConds[0];
          return and(...subConds);
        })
        .filter(Boolean) as SQL[];

      if (!orConds.length) continue;
      if (orConds.length === 1) conds.push(orConds[0]);
      else conds.push(or(...orConds));
      continue;
    }

    if (val === undefined) continue;

    // normalisasi kunci: support role__name -> role.name
    const key = rawKey.includes("__") ? rawKey.replace("__", ".") : rawKey;
    const col = reg[key];
    if (!col) throw new Error(`Filter field "${rawKey}" tidak dikenal`);

    if (Array.isArray(val)) {
      if (!val.length) continue;
      conds.push(inArray(col as any, val as any[]));
      continue;
    }
    if (val && typeof val === "object" && !(val instanceof Date)) {
      let used = false;

      if ("isNull" in val) {
        conds.push(val.isNull ? isNull(col as any) : isNotNull(col as any));
        used = true;
      }
      if ("eq" in val) {
        conds.push(eq(col as any, val.eq));
        used = true;
      }
      if ("like" in val) {
        conds.push(like(col as any, String(val.like)));
        used = true;
      }
      if ("ilike" in val) {
        conds.push(ilike(col as any, String(val.ilike)));
        used = true;
      }
      if ("in" in val) {
        conds.push(inArray(col as any, val.in));
        used = true;
      }
      if ("gt" in val) {
        conds.push(gt(col as any, val.gt));
        used = true;
      }
      if ("gte" in val) {
        conds.push(gte(col as any, val.gte));
        used = true;
      }
      if ("lt" in val) {
        conds.push(lt(col as any, val.lt));
        used = true;
      }
      if ("lte" in val) {
        conds.push(lte(col as any, val.lte));
        used = true;
      }

      if (!used) throw new Error(`Operator filter pada "${rawKey}" tidak didukung`);
      continue;
    }


    // primitif
    if (typeof val === "string") conds.push(ilike(col as any, `%${val}%`));
    else conds.push(eq(col as any, val));
  }
  return conds;
}

/** Parser URLSearchParams → filters (mendukung bentuk nested & dotted)
 *  Contoh yang didukung:
 *   - filter[status]=active
 *   - filter[role.name.ilike]=admin
 *   - filter[role__name.ilike]=admin
 *   - filter[role][name.ilike]=admin
 *   - filter[role][name][ilike]=admin
 */
export function parseFiltersFromQuery(qs: URLSearchParams) {
  const result: Record<string, any> = {};

  const merge = (key: string, patch: Record<string, any>) => {
    const prev = result[key];
    if (prev && typeof prev === "object" && !Array.isArray(prev)) {
      result[key] = { ...prev, ...patch };
    } else {
      result[key] = patch;
    }
  };

  qs.forEach((v, k) => {
    if (!k.startsWith("filter[")) return;

    const inside = k.slice(7, -1);
    const normalized = inside.replace(/\]\[/g, ".").replace(/\]/g, "").replace(/\[/g, ".");
    const parts = normalized.split(".");

    const ops = new Set(["eq", "like", "ilike", "in", "gt", "gte", "lt", "lte", "isnull", "notnull"]);
    let op: string | null = null;
    let keyPath = parts.slice();

    if (parts.length >= 2 && ops.has(parts[parts.length - 1].toLowerCase())) {
      op = parts.pop()!.toLowerCase();
      keyPath = parts;
    }

    const key = keyPath.join(".");

    if (!op) {
      result[key] = v;
      return;
    }

    switch (op) {
      case "eq":
        merge(key, { eq: v });
        break;
      case "like":
        merge(key, { like: v });
        break;
      case "ilike":
        merge(key, { ilike: v });
        break;
      case "in":
        merge(key, {
          in: v.split(",").map((s) => s.trim()).filter(Boolean),
        });
        break;
      case "gt":
        merge(key, { gt: v });
        break;
      case "gte":
        merge(key, { gte: v });
        break;
      case "lt":
        merge(key, { lt: v });
        break;
      case "lte":
        merge(key, { lte: v });
        break;
      case "isnull":
        merge(key, { isNull: v === "true" || v === "1" });
        break;
      case "notnull":
        merge(key, { isNull: false });
        break;
    }
  });

  return result;
}


type CrudRequestSource = {
  req: {
    url: string;
    query(name: string): string | undefined;
    queries?(name: string): string[] | undefined;
  };
};

const parsePositiveNumber = (value: string | undefined) => {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
};

export function parseCrudRequest(c: CrudRequestSource) {
  const url = new URL(c.req.url);
  const filters = parseFiltersFromQuery(url.searchParams);

  const page = parsePositiveNumber(c.req.query("page"));
  const limit = parsePositiveNumber(c.req.query("limit"));

  const q = c.req.query("q") ?? undefined;
  const sortBy = c.req.query("sortBy") ?? undefined;

  const sortOrderParam = (c.req.query("sortOrder") ?? "").toLowerCase();
  const sortOrder = sortOrderParam === "desc" ? "desc" : sortOrderParam === "asc" ? "asc" : undefined;

  const orderQueries = c.req.queries?.("order");
  let order: OrderInput | undefined;
  if (orderQueries && orderQueries.length) order = orderQueries;
  else {
    const orderParam = c.req.query("order");
    if (orderParam) order = orderParam;
  }

  const relationsQueries = c.req.queries?.("relations");
  let relationsRaw: string | undefined;
  if (relationsQueries && relationsQueries.length) relationsRaw = relationsQueries.join(",");
  else relationsRaw = c.req.query("relations") ?? c.req.query("with");

  const relations = relationsRaw
    ? relationsRaw
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean)
    : undefined;

  return {
    filters,
    page,
    limit,
    q,
    sortBy,
    sortOrder,
    order,
    relations,
  } as {
    filters: Record<string, any>;
    page?: number;
    limit?: number;
    q?: string;
    sortBy?: string;
    sortOrder?: SortOrder;
    order?: OrderInput;
    relations?: string[];
  };
}

export type CrudGetDataOptions = {
  filters: Record<string, any>;
  page?: number;
  limit?: number;
  q?: string;
  sortBy?: string;
  sortOrder?: SortOrder;
  order?: OrderInput;
  relations?: string[];
};

export function createGetDataOptionsFromRequest(req: CrudRequestSource["req"]): CrudGetDataOptions {
  return parseCrudRequest({ req });
}

/** =========================
 * READ + Relasi + Nested
 * ========================= */
export type RelationCfg = {
  table: AnyPgTable;
  alias?: string;
  on?: [AnyPgColumn, AnyPgColumn] | Array<[AnyPgColumn, AnyPgColumn]>;
  select?: Record<string, AnyPgColumn>;
  onRaw?: SQL | (() => SQL);

  // nesting
  cardinality?: "one" | "many"; // default "one"
  as?: string; // nama property nested di output (default alias / nama tabel)
  childPk?: AnyPgColumn; // untuk dedupe di "many"
  parent?: string; // alias/as parent relation untuk nesting
};

export function createPgRead<TTable extends AnyPgTable, TId = string | number>(
  table: TTable,
  relations: RelationCfg[] = [],
  options?: {
    pk?: keyof TTable["$inferSelect"];
    searchable?: string[]; // dukung base/relasi: ["username", "role.name"]
    defaultOrder?: OrderInput;
    nest?: boolean; // nested output
    select?: Array<Extract<keyof TTable["$inferSelect"], string>>;
    exclude?: Array<Extract<keyof TTable["$inferSelect"], string>>;
  }
) {
  type BaseSelect = TTable["$inferSelect"];
  type ReadSelect = BaseSelect & Record<string, any>;
  type InsertType = TTable["$inferInsert"];
  type SelectType = TTable["$inferSelect"];

  const tableName = getTableName(table);
  const baseCols = getTableColumns(table) as Record<string, AnyPgColumn>;

  const pkName = (options?.pk ?? "id") as string;
  const pkCol = getColumnSafe(table, pkName);
  if (!pkCol) throw new Error(`[createPgRead] Primary key "${pkName}" tidak ditemukan di ${tableName}.`);

  const baseSelectTemplate = (() => {
    const selectInput = Array.isArray(options?.select) ? options!.select : undefined;
    const excludeInput = Array.isArray(options?.exclude) ? options!.exclude : undefined;

    const excludeSet = new Set<string>((excludeInput ?? []).map((key) => String(key)));
    // Pastikan PK selalu tersedia untuk keperluan identifikasi.
    excludeSet.delete(pkName);

    const result: Record<string, AnyPgColumn> = {};

    if (selectInput && selectInput.length) {
      for (const rawKey of selectInput) {
        const key = String(rawKey);
        if (!key) continue;
        const col = baseCols[key];
        if (!col) throw new Error(`[createPgRead] Kolom "${key}" tidak ditemukan di ${tableName}.`);
        if (excludeSet.has(key)) continue;
        result[key] = col;
      }
    } else {
      for (const [key, col] of Object.entries(baseCols)) {
        if (excludeSet.has(key)) continue;
        result[key] = col;
      }
    }

    if (!result[pkName]) {
      result[pkName] = baseCols[pkName] ?? (pkCol as AnyPgColumn);
    }

    return result;
  })();

  const aliasColumnMap = new Map<AnyPgColumn, AnyPgColumn>();

  type RelationMeta = {
    cfg: RelationCfg;
    aliasName: string;
    aliasTable: AnyPgTable;
    selectMap: Record<string, any>;
    columnKeys: string[];
    prefixedColumnKeys: string[];
    pathSegments: string[];
    prefixKey: string;
    propertyName: string;
    propertyPath: string[];
    cardinality: "one" | "many";
    childPkName: string;
    parentAlias?: string;
    parent?: RelationMeta;
    children: RelationMeta[];
  };

  type RelationNode = {
    meta: RelationMeta;
    aliasKey: string;
    as: string;
    cardinality: "one" | "many";
    prefixed: string[];
    childPkName: string;
    children: RelationNode[];
  };

  const relationMetas = hydrateRelations(relations);
  const relationMetaLookup = new Map<string, RelationMeta>();
  for (const meta of relationMetas) {
    relationMetaLookup.set(meta.aliasName, meta);
    relationMetaLookup.set(meta.propertyName, meta);
    relationMetaLookup.set(meta.pathSegments.join("."), meta);
    relationMetaLookup.set(meta.propertyPath.join("."), meta);
    relationMetaLookup.set(meta.prefixKey.replace(/__/g, "."), meta);
  }

  const { roots: relationRoots, nodeMap: relationNodeMap } = buildRelationNodes(relationMetas);

  function buildSelectMap(activeMetas: RelationMeta[]) {
    const baseSelect: Record<string, AnyPgColumn> = { ...baseSelectTemplate };
    const relSelects: Record<string, any> = {};
    for (const meta of activeMetas) {
      for (const [key, value] of Object.entries(meta.selectMap)) {
        relSelects[`${meta.prefixKey}__${key}`] = value;
      }
    }
    return { baseSelect, relSelects };
  }

  /** JOIN dengan remap kolom ON ke alias (kalau ada) */
  function normalizeOnClauses(rel: RelationCfg): Array<[AnyPgColumn, AnyPgColumn]> {
    const { on } = rel;
    if (!on) return [];
    if (Array.isArray(on) && on.length && Array.isArray(on[0])) {
      return on as Array<[AnyPgColumn, AnyPgColumn]>;
    }
    return [on as [AnyPgColumn, AnyPgColumn]];
  }

  function applyJoins(qb: any, activeMetas: RelationMeta[]) {
    let query = qb;
    for (const meta of activeMetas) {
      const phys = meta.aliasTable;
      const rel = meta.cfg;

      if (rel.onRaw) {
        const expr = typeof rel.onRaw === "function" ? rel.onRaw() : rel.onRaw;
        query = query.leftJoin(phys, expr);
        continue;
      }

      const onClauses = normalizeOnClauses(rel);
      if (!onClauses.length) {
        throw new Error(`[createPgRead] Relasi "${meta.aliasName}" wajib memiliki kondisi join.`);
      }

      const expressions = onClauses.map(([left, right]) => {
        const lcol = mapColumnToAlias(left) as AnyPgColumn;
        const rcol = mapColumnToAlias(right) as AnyPgColumn;
        if (!lcol || !rcol) {
          throw new Error(`[createPgRead] Kolom ON untuk relasi "${meta.aliasName}" tidak valid.`);
        }
        return eq(lcol, rcol);
      });

      const joinCondition = expressions.length === 1 ? expressions[0] : and(...expressions);
      query = query.leftJoin(phys, joinCondition);
    }
    return query;
  }

  const FILTER_OPERATOR_KEYS = new Set([
    "eq",
    "neq",
    "ne",
    "like",
    "ilike",
    "in",
    "gt",
    "gte",
    "lt",
    "lte",
    "isnull",
    "isNull",
    "notnull",
    "isNotNull",
  ]);

  function includeMeta(meta: RelationMeta | undefined, bucket: Set<RelationMeta>) {
    let current = meta;
    while (current) {
      if (bucket.has(current)) break;
      bucket.add(current);
      current = current.parent;
    }
  }

  function collectRelationMetasFromKeys(keys: string[]): Set<RelationMeta> {
    const collected = new Set<RelationMeta>();
    for (const rawKey of keys) {
      if (!rawKey) continue;
      const normalized = rawKey.replace(/__/g, ".");

      const directMeta = relationMetaLookup.get(normalized);
      if (directMeta) {
        includeMeta(directMeta, collected);
        continue;
      }

      const parts = normalized.split(".");
      while (parts.length > 1) {
        parts.pop();
        const candidate = parts.join(".");
        const meta = relationMetaLookup.get(candidate);
        if (meta) {
          includeMeta(meta, collected);
          break;
        }
      }
    }
    return collected;
  }

  function buildActiveRelationRoots(activeMetas: RelationMeta[]): RelationNode[] {
    if (activeMetas.length === relationMetas.length) return relationRoots;
    if (!activeMetas.length) return [];

    const activeSet = new Set(activeMetas);
    const cache = new Map<RelationMeta, RelationNode | null>();

    const cloneNode = (meta: RelationMeta): RelationNode | null => {
      if (!activeSet.has(meta)) return null;
      if (cache.has(meta)) return cache.get(meta)!;

      const original = relationNodeMap.get(meta);
      if (!original) return null;

      const clonedChildren = original.children.map((child) => cloneNode(child.meta)).filter(Boolean) as RelationNode[];

      const cloned: RelationNode = {
        meta,
        aliasKey: original.aliasKey,
        as: original.as,
        cardinality: original.cardinality,
        prefixed: original.prefixed,
        childPkName: original.childPkName,
        children: clonedChildren,
      };

      cache.set(meta, cloned);
      return cloned;
    };

    const roots: RelationNode[] = [];
    for (const root of relationRoots) {
      const cloned = cloneNode(root.meta);
      if (cloned) roots.push(cloned);
    }
    return roots;
  }

  function extractFilterKeys(filters: Record<string, any> | undefined, prefix = ""): string[] {
    if (!filters) return [];
    const keys: string[] = [];
    for (const [key, value] of Object.entries(filters)) {
      const normalizedKey = prefix ? `${prefix}.${key}` : key;
      if (value && typeof value === "object" && !Array.isArray(value) && !(value instanceof Date)) {
        const objectKeys = Object.keys(value);
        const isOperatorObject = objectKeys.length > 0 && objectKeys.every((k) => FILTER_OPERATOR_KEYS.has(k.toLowerCase()));
        if (isOperatorObject) {
          keys.push(normalizedKey);
          continue;
        }
        keys.push(...extractFilterKeys(value as Record<string, any>, normalizedKey));
      } else {
        keys.push(normalizedKey);
      }
    }
    return keys;
  }

  function resolveActiveMetas(explicitNames?: string[], required?: Set<RelationMeta>): RelationMeta[] {
    const selected = new Set<RelationMeta>();
    const hasExplicitParam = Array.isArray(explicitNames);
    const hasRequired = Boolean(required && required.size);

    if (hasRequired && required) {
      for (const meta of Array.from(required)) includeMeta(meta, selected);
    }

    if (hasExplicitParam) {
      for (const name of explicitNames ?? []) {
        const meta = relationMetaLookup.get(name);
        if (!meta) {
          throw new Error(`[createPgRead] Relasi "${name}" tidak ditemukan.`);
        }
        includeMeta(meta, selected);
      }
    }

    if (!selected.size) {
      if (hasExplicitParam && !hasRequired) return [];
      return relationMetas;
    }

    return relationMetas.filter((meta) => selected.has(meta));
  }

  type ResolvedOrder = {
    key: string;
    column: AnyPgColumn;
    direction: SortOrder;
  };

  function normalizeOrderInput(orderInput?: OrderInput): string[] {
    if (!orderInput) return [];
    if (Array.isArray(orderInput)) return orderInput.map((item) => item.trim()).filter(Boolean);
    if (typeof orderInput === "string") {
      return orderInput
        .split(",")
        .map((part) => part.trim())
        .filter(Boolean);
    }
    return [];
  }

  function resolveOrderItems(
    registry: ColumnRegistry,
    orderInput?: OrderInput,
    sortBy?: string,
    sortDir?: SortOrder,
    allowDefault = true
  ): ResolvedOrder[] {
    if (sortBy) {
      const col = registry[sortBy] ?? baseCols[sortBy];
      if (col) return [{ key: sortBy, column: col, direction: sortDir ?? "asc" }];
    }

    const orderTokens = normalizeOrderInput(orderInput);
    const resolved: ResolvedOrder[] = [];

    for (const token of orderTokens) {
      let key = token;
      let direction: SortOrder = "asc";

      if (token.startsWith("-")) {
        direction = "desc";
        key = token.slice(1);
      } else if (token.startsWith("+")) {
        key = token.slice(1);
      }

      if (!key) continue;
      const col = registry[key] ?? baseCols[key];
      if (!col) continue;
      resolved.push({ key, column: col, direction });
    }

    if (!resolved.length && allowDefault && options?.defaultOrder) {
      return resolveOrderItems(registry, options.defaultOrder, undefined, undefined, false);
    }

    if (!resolved.length) {
      return [{ key: pkName, column: pkCol as AnyPgColumn, direction: "asc" }];
    }

    return resolved;
  }

  function isBaseColumn(col: AnyPgColumn) {
    const colTable = (col as any)?.table;
    return colTable === table;
  }

  function applyOrderExpressions(qb: any, items: ResolvedOrder[], aggregateRelations = false) {
    if (!items.length) return qb;

    const exprs = items
      .map((item) => {
        const targetCol = item.column as any;
        if (aggregateRelations && !isBaseColumn(item.column)) {
          const aggregator = item.direction === "desc" ? max(targetCol) : min(targetCol);
          return item.direction === "desc" ? desc(aggregator) : asc(aggregator);
        }
        return item.direction === "desc" ? desc(targetCol) : asc(targetCol);
      })
      .filter(Boolean) as any[];

    return exprs.length ? qb.orderBy(...exprs) : qb;
  }

  function buildWhereClause(conds: any[], search?: SQL) {
    let baseCond: SQL | undefined;

    if (conds.length === 1) baseCond = conds[0];
    else if (conds.length > 1) baseCond = and(...conds);

    if (baseCond && search) return and(baseCond, search);
    if (search) return search;
    return baseCond;
  }

  /** ===== Nesting helpers ===== */
  function isNullishObject(obj: Record<string, any>) {
    return Object.values(obj).every((v) => v === null || v === undefined);
  }

  function mapColumnToAlias(col?: AnyPgColumn): AnyPgColumn | undefined {
    if (!col) return col;
    return aliasColumnMap.get(col) ?? col;
  }

  function isPgColumn(value: unknown): value is AnyPgColumn {
    return Boolean(value && typeof value === "object" && "table" in (value as Record<string, unknown>));
  }

  function mapSelectToAlias(select: Record<string, any> | undefined, aliasCols: Record<string, AnyPgColumn>) {
    const source = select ?? aliasCols;
    const result: Record<string, any> = {};
    for (const [key, value] of Object.entries(source)) {
      if (isPgColumn(value)) result[key] = mapColumnToAlias(value) ?? value;
      else result[key] = value;
    }
    return result;
  }

  function hydrateRelations(configs: RelationCfg[]): RelationMeta[] {
    const metas: RelationMeta[] = [];
    const lookup = new Map<string, RelationMeta>();

    for (const rel of configs) {
      const aliasName = rel.alias ?? getTableName(rel.table);
      const tableAlias = rel.alias ? aliasTable(rel.table, rel.alias) : rel.table;
      const originalCols = getTableColumns(rel.table) as Record<string, AnyPgColumn>;
      const aliasCols = getTableColumns(tableAlias) as Record<string, AnyPgColumn>;

      for (const key of Object.keys(originalCols)) {
        aliasColumnMap.set(originalCols[key], aliasCols[key]);
      }

      const selectMap = mapSelectToAlias(rel.select, aliasCols);
      const cardinality = rel.cardinality ?? "one";
      const childPkColumn = mapColumnToAlias(rel.childPk as AnyPgColumn | undefined) ?? aliasCols.id;
      const childPkName = (childPkColumn as any)?.name ?? "id";
      if (!(childPkName in selectMap)) selectMap[childPkName] = childPkColumn;

      const meta: RelationMeta = {
        cfg: rel,
        aliasName,
        aliasTable: tableAlias,
        selectMap,
        columnKeys: Object.keys(selectMap),
        prefixedColumnKeys: [],
        pathSegments: [],
        prefixKey: "",
        propertyName: rel.as ?? aliasName,
        propertyPath: [],
        cardinality,
        childPkName,
        parentAlias: rel.parent,
        parent: undefined,
        children: [],
      };

      metas.push(meta);
      lookup.set(aliasName, meta);
      if (rel.as) lookup.set(rel.as, meta);
    }

    for (const meta of metas) {
      if (!meta.parentAlias) continue;
      const parentMeta = lookup.get(meta.parentAlias);
      if (!parentMeta) {
        throw new Error(`[createPgRead] Parent relation "${meta.parentAlias}" tidak ditemukan untuk alias "${meta.aliasName}".`);
      }
      meta.parent = parentMeta;
      parentMeta.children.push(meta);
    }

    for (const meta of metas) {
      meta.pathSegments = meta.parent ? [...meta.parent.pathSegments, meta.aliasName] : [meta.aliasName];
      meta.prefixKey = meta.pathSegments.join("__");
      meta.prefixedColumnKeys = meta.columnKeys.map((key) => `${meta.prefixKey}__${key}`);
      meta.propertyPath = meta.parent ? [...meta.parent.propertyPath, meta.propertyName] : [meta.propertyName];
    }

    return metas;
  }

  function buildColumnRegistryFromMeta(metas: RelationMeta[]): ColumnRegistry {
    const reg: ColumnRegistry = {};
    for (const [k, col] of Object.entries(baseCols)) reg[k] = col;

    for (const meta of metas) {
      const aliasPath = meta.pathSegments.join(".");
      const propertyPath = meta.propertyPath.join(".");
      for (const [key, value] of Object.entries(meta.selectMap)) {
        if (!isPgColumn(value)) continue;
        reg[`${aliasPath}.${key}`] = value;
        reg[`${meta.prefixKey}__${key}`] = value;
        if (propertyPath !== aliasPath) reg[`${propertyPath}.${key}`] = value;
        reg[`${meta.propertyName}.${key}`] = value;
        if (meta.pathSegments.length === 1) {
          reg[`${meta.aliasName}.${key}`] = value;
          reg[`${meta.aliasName}__${key}`] = value;
        }
      }
    }

    return reg;
  }

  function buildRelationNodes(metas: RelationMeta[]): { roots: RelationNode[]; nodeMap: Map<RelationMeta, RelationNode> } {
    const nodeMap = new Map<RelationMeta, RelationNode>();
    for (const meta of metas) {
      nodeMap.set(meta, {
        meta,
        aliasKey: meta.prefixKey,
        as: meta.propertyName,
        cardinality: meta.cardinality,
        prefixed: meta.prefixedColumnKeys,
        childPkName: meta.childPkName,
        children: [],
      });
    }

    for (const meta of metas) {
      if (!meta.parent) continue;
      const parentNode = nodeMap.get(meta.parent);
      if (parentNode) parentNode.children.push(nodeMap.get(meta)!);
    }

    const roots = metas.filter((meta) => !meta.parent).map((meta) => nodeMap.get(meta)!);
    return { roots, nodeMap };
  }

  const REL_CACHE = Symbol("crudpg_rel_cache");

  function ensureRelationCache(target: any) {
    if (!target[REL_CACHE]) {
      Object.defineProperty(target, REL_CACHE, {
        value: new Map<string, { items: any[]; byKey: Map<any, any> }>(),
        enumerable: false,
        configurable: true,
      });
    }
    return target[REL_CACHE] as Map<string, { items: any[]; byKey: Map<any, any> }>;
  }

  function cleanupRelationCache(value: any) {
    if (Array.isArray(value)) {
      for (const item of value) cleanupRelationCache(item);
      return;
    }
    if (!value || typeof value !== "object") return;
    if (value[REL_CACHE]) {
      value[REL_CACHE].clear();
      delete value[REL_CACHE];
    }
    for (const key of Object.keys(value)) cleanupRelationCache(value[key]);
  }

  function extractRelationData(row: any, node: RelationNode) {
    const data: Record<string, any> = {};
    const sliceIndex = node.aliasKey.length + 2;
    for (const prefixedKey of node.prefixed) {
      data[prefixedKey.slice(sliceIndex)] = row[prefixedKey];
    }
    return data;
  }

  function getRelationKey(row: any, node: RelationNode, rowIndex: number) {
    const pkKey = `${node.aliasKey}__${node.childPkName}`;
    if (pkKey in row && row[pkKey] !== null && row[pkKey] !== undefined) return row[pkKey];
    if (node.prefixed.length) {
      return JSON.stringify(node.prefixed.map((key) => row[key] ?? null));
    }
    return `__row__${rowIndex}`;
  }

  function processRelationRow(row: any, rowIndex: number, container: any, node: RelationNode) {
    const data = extractRelationData(row, node);
    const hasChildren = node.children.length > 0;
    const isEmpty = isNullishObject(data);

    let target: any;

    if (node.cardinality === "one") {
      if (!container[node.as]) {
        if (isEmpty && !hasChildren) return;
        if (isEmpty) return;
        target = data;
        Object.defineProperty(target, REL_CACHE, {
          value: new Map<string, { items: any[]; byKey: Map<any, any> }>(),
          enumerable: false,
          configurable: true,
        });
        container[node.as] = target;
      } else {
        target = container[node.as];
        if (!isEmpty) {
          for (const [key, value] of Object.entries(data)) {
            if (target[key] === undefined && value !== undefined) target[key] = value;
          }
        }
      }
    } else {
      if (isEmpty && !hasChildren) return;
      const cache = ensureRelationCache(container);
      let entry = cache.get(node.aliasKey);
      if (!entry) {
        const items = Array.isArray(container[node.as]) ? container[node.as] : [];
        if (!Array.isArray(container[node.as])) container[node.as] = items;
        entry = { items, byKey: new Map<any, any>() };
        cache.set(node.aliasKey, entry);
      }
      const key = getRelationKey(row, node, rowIndex);
      if (entry.byKey.has(key)) {
        target = entry.byKey.get(key);
        if (!isEmpty) {
          for (const [k, v] of Object.entries(data)) {
            if (target[k] === undefined && v !== undefined) target[k] = v;
          }
        }
      } else {
        if (isEmpty && !hasChildren) return;
        target = isEmpty ? {} : data;
        Object.defineProperty(target, REL_CACHE, {
          value: new Map<string, { items: any[]; byKey: Map<any, any> }>(),
          enumerable: false,
          configurable: true,
        });
        entry.byKey.set(key, target);
        entry.items.push(target);
      }
    }

    if (!target) return;

    for (const child of node.children) {
      processRelationRow(row, rowIndex, target, child);
    }
  }

  function nestRows(rows: any[], baseKeys: string[], pkName: string, rootNodes: RelationNode[]) {
    if (!rows.length) return [] as any[];
    const grouped = new Map<any, any>();

    rows.forEach((row, rowIndex) => {
      const pkVal = row[pkName];
      let target = grouped.get(pkVal);
      if (!target) {
        target = {} as any;
        for (const key of baseKeys) target[key] = row[key];
        Object.defineProperty(target, REL_CACHE, {
          value: new Map<string, { items: any[]; byKey: Map<any, any> }>(),
          enumerable: false,
          configurable: true,
        });
        grouped.set(pkVal, target);
      }

      for (const node of rootNodes) {
        processRelationRow(row, rowIndex, target, node);
      }
    });

    const result = Array.from(grouped.values());
    for (const item of result) cleanupRelationCache(item);
    return result;
  }

  return {
    async insert(data: InsertType): Promise<SelectType> {
      const [inserted] = await db.insert(table).values(data).returning();
      return inserted as SelectType;
    },

    async updateById(id: TId, data: Partial<InsertType>): Promise<SelectType> {
      const updatedResult = await db
        .update(table)
        .set(data as any)
        .where(eq(pkCol as AnyPgColumn, id as any))
        .returning();

      const updated = Array.isArray(updatedResult) ? updatedResult[0] : updatedResult;
      if (!updated) throw new Error(`${tableName} not found`);
      return updated as SelectType;
    },

    async deleteById(id: TId): Promise<SelectType> {
      const [deleted] = await db
        .delete(table)
        .where(eq(pkCol as AnyPgColumn, id as any))
        .returning();

      if (!deleted) throw new Error(`${tableName} not found`);
      return deleted as SelectType;
    },

    async getAll(): Promise<ReadSelect[]> {
      const activeMetas = relationMetas;
      const { baseSelect, relSelects } = buildSelectMap(activeMetas);
      let query = db.select({ ...baseSelect, ...relSelects }).from(table as AnyPgTable);
      query = applyJoins(query, activeMetas);
      const rows = await query.execute();

      if (!options?.nest) return rows as ReadSelect[];

      const baseKeys = Object.keys(baseSelect);

      const nested = nestRows(rows, baseKeys, pkName, buildActiveRelationRoots(activeMetas));

      return nested as ReadSelect[];
    },

    async getData(
      opts: {
        filters?: Partial<BaseSelect> | Record<string, any>;
        page?: number;
        limit?: number;
        q?: string;
        order?: OrderInput;
        sortBy?: string;
        sortOrder?: SortOrder;
        relations?: Array<string | RelationCfg>;
      } = {}
    ): Promise<PaginationResult<ReadSelect>> {
      const relationOption = opts.relations;
      if (Array.isArray(relationOption)) {
        const relationConfigs = relationOption.filter((item): item is RelationCfg => typeof item === "object" && item !== null && "table" in item);
        if (relationConfigs.length) {
          const relationNames = relationOption.filter((item): item is string => typeof item === "string");
          const overrideService = createPgRead(table, relationConfigs, options);
          return overrideService.getData({
            filters: opts.filters,
            page: opts.page,
            limit: opts.limit,
            q: opts.q,
            order: opts.order,
            sortBy: opts.sortBy,
            sortOrder: opts.sortOrder,
            relations: relationNames.length ? relationNames : undefined,
          });
        }
      }

      let explicitRelations: string[] | undefined;
      if (Array.isArray(relationOption)) {
        const relationNames = relationOption.filter((item): item is string => typeof item === "string");
        explicitRelations = relationNames.length ? relationNames : relationOption.length === 0 ? [] : undefined;
      }

      const pageInput = opts.page;
      const limitInput = opts.limit;
      const p = pageInput && pageInput > 0 ? pageInput : 1;
      const hasLimit = typeof limitInput === "number" && limitInput > 0;
      const l = hasLimit ? Math.min(limitInput as number, 200) : undefined;
      const offset = l ? (p - 1) * l : 0;

      const filtersRecord = (opts.filters ?? {}) as Record<string, any>;
      const filterKeys = extractFilterKeys(filtersRecord);

      const requiredMetas = collectRelationMetasFromKeys(filterKeys);

      const searchableKeys = options?.searchable ?? [];
      if (searchableKeys.length) {
        collectRelationMetasFromKeys(searchableKeys).forEach((meta) => includeMeta(meta, requiredMetas));
      }

      const sortKeys: string[] = [];
      if (opts.sortBy) sortKeys.push(opts.sortBy);
      const orderTokens = normalizeOrderInput(opts.order);
      for (const token of orderTokens) {
        const key = token.replace(/^[+-]/, "");
        if (key) sortKeys.push(key);
      }
      const defaultOrderTokens = normalizeOrderInput(options?.defaultOrder);
      for (const token of defaultOrderTokens) {
        const key = token.replace(/^[+-]/, "");
        if (key) sortKeys.push(key);
      }
      if (sortKeys.length) {
        collectRelationMetasFromKeys(sortKeys).forEach((meta) => includeMeta(meta, requiredMetas));
      }

      const activeMetas = resolveActiveMetas(explicitRelations, requiredMetas);
      const activeRegistry = buildColumnRegistryFromMeta(activeMetas);
      const { baseSelect, relSelects } = buildSelectMap(activeMetas);

      const conds = buildFilterConds(filtersRecord, activeRegistry);
      const qExpr = buildSearchExpr(opts.q, options?.searchable ?? [], activeRegistry);
      const whereClause = buildWhereClause(conds, qExpr);
      const orderItems = resolveOrderItems(activeRegistry, opts.order, opts.sortBy, opts.sortOrder ?? "asc");

      // COUNT distinct PK
      let countQuery: any = db.select({ count: sql<number>`count(distinct ${pkCol})`.as("count") }).from(table as AnyPgTable);
      countQuery = applyJoins(countQuery, activeMetas);
      if (whereClause) countQuery = countQuery.where(whereClause);

      const totalRes = await countQuery.execute();
      const total = Number(totalRes[0]?.count ?? 0);

      const baseGroupCols = Object.values(baseSelect) as AnyPgColumn[];

      let basePageQuery: any = db.select(baseSelect).from(table as AnyPgTable);
      basePageQuery = applyJoins(basePageQuery, activeMetas);
      if (whereClause) basePageQuery = basePageQuery.where(whereClause);
      if (baseGroupCols.length) basePageQuery = basePageQuery.groupBy(...baseGroupCols);
      basePageQuery = applyOrderExpressions(basePageQuery, orderItems, true);

      if (l !== undefined) {
        basePageQuery = basePageQuery.limit(l).offset(offset);
      }

      const baseRows = await basePageQuery.execute();
      const baseIds = baseRows.map((row: any) => row[pkName]).filter((val: any) => val !== undefined && val !== null);

      let rows: any[] = [];
      if (baseIds.length) {
        const idCondition = inArray(pkCol as any, baseIds as any[]);
        const finalWhere = whereClause ? and(whereClause, idCondition) : idCondition;

        let dataQuery: any = db.select({ ...baseSelect, ...relSelects }).from(table as AnyPgTable);
        dataQuery = applyJoins(dataQuery, activeMetas);
        dataQuery = dataQuery.where(finalWhere);
        dataQuery = applyOrderExpressions(dataQuery, orderItems);
        rows = await dataQuery.execute();
      }

      let dataOut: any = rows;
      if (options?.nest) {
        const baseKeys = Object.keys(baseSelect);

        dataOut = nestRows(rows, baseKeys, pkName, buildActiveRelationRoots(activeMetas));
      } else if (!rows.length && baseIds.length) {
        dataOut = baseRows as ReadSelect[];
      }

      return {
        data: dataOut as ReadSelect[],
        pagination: {
          page: p,
          limit: l ?? total,
          totalItems: total,
          totalPages: l ? Math.ceil(total / (l || 1)) : total ? 1 : 0,
        },
      };
    },
  };
}