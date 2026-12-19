/**
 * Minimal in-memory PostgREST-style client for unit tests of service-role
 * code paths. Supports the query-builder subset used by Admissions services:
 * select / insert / conflict-ignore upsert / update, eq / neq / in / is / not(is) / lt / lte / gt / gte,
 * simple `or()` filters (including `col.in.(...)`), order,
 * limit, maybeSingle / single, head counts, and optional unique constraints.
 */
type Row = Record<string, unknown>;
type Filter = (row: Row) => boolean;

export type MemoryDb = {
  tables: Record<string, Row[]>;
  uniques?: Record<string, string[][]>;
  rpc?: Record<string, (args: Record<string, unknown>) => unknown>;
};

let idSeq = 0;
export function memoryId(prefix = "id") {
  idSeq += 1;
  return `${prefix}-${idSeq}`;
}

function compare(a: unknown, b: unknown) {
  if (a === b) return 0;
  if (a === null || a === undefined) return -1;
  if (b === null || b === undefined) return 1;
  return String(a) < String(b) ? -1 : 1;
}

function parseOr(expr: string): Filter {
  const parts = expr.split(/,(?![^()]*\))/).map((part) => {
    const [col, op, ...rest] = part.split(".");
    const value = rest.join(".");
    return (row: Row) => {
      const v = row[col!];
      if (op === "is" && value === "null") return v === null || v === undefined;
      if (op === "eq") return String(v) === value;
      if (op === "in") return value.slice(1, -1).split(",").includes(String(v));
      if (op === "lt") return v !== null && v !== undefined && compare(v, value) < 0;
      if (op === "gt") return v !== null && v !== undefined && compare(v, value) > 0;
      throw new Error(`memory-supabase: unsupported or() op ${op}`);
    };
  });
  return (row) => parts.some((p) => p(row));
}

class Query implements PromiseLike<{ data: unknown; error: unknown; count?: number | null }> {
  private filters: Filter[] = [];
  private orderBy: Array<{ col: string; ascending: boolean; nullsFirst: boolean }> = [];
  private limitN: number | null = null;
  private rangeFrom: number | null = null;
  private rangeTo: number | null = null;
  private mode: "select" | "update" | "insert" = "select";
  private patch: Row | null = null;
  private inserts: Row[] = [];
  private ignoreConflictCols: string[] | null = null;
  private head = false;
  private wantCount = false;
  private singleMode: "one" | "maybe" | null = null;

  constructor(
    private db: MemoryDb,
    private table: string,
  ) {
    db.tables[table] ??= [];
  }

  select(_cols?: string, opts?: { count?: string; head?: boolean }) {
    if (opts?.head) this.head = true;
    if (opts?.count) this.wantCount = true;
    return this;
  }
  insert(rows: Row | Row[]) {
    this.mode = "insert";
    this.inserts = (Array.isArray(rows) ? rows : [rows]).map((r) => ({ ...r }));
    return this;
  }
  upsert(rows: Row | Row[], opts: { onConflict: string; ignoreDuplicates: boolean }) {
    if (!opts.ignoreDuplicates) throw new Error("memory-supabase: only conflict-ignore upsert is supported");
    this.ignoreConflictCols = opts.onConflict.split(",").map((col) => col.trim());
    return this.insert(rows);
  }
  update(patch: Row) {
    this.mode = "update";
    this.patch = { ...patch };
    return this;
  }
  eq(col: string, value: unknown) {
    this.filters.push((row) => row[col] === value);
    return this;
  }
  neq(col: string, value: unknown) {
    this.filters.push((row) => row[col] !== value);
    return this;
  }
  in(col: string, values: unknown[]) {
    this.filters.push((row) => values.includes(row[col]));
    return this;
  }
  is(col: string, value: null) {
    this.filters.push((row) => (row[col] ?? null) === value);
    return this;
  }
  not(col: string, op: string, value: unknown) {
    if (op === "in" && typeof value === "string") {
      const excluded = value.slice(1, -1).split(",").map((item) => item.replace(/^"|"$/g, ""));
      this.filters.push((row) => row[col] != null && !excluded.includes(String(row[col])));
      return this;
    }
    if (op !== "is") throw new Error(`memory-supabase: unsupported not() op ${op}`);
    this.filters.push((row) => (row[col] ?? null) !== value);
    return this;
  }
  lt(col: string, value: unknown) {
    this.filters.push((row) => row[col] != null && compare(row[col], value) < 0);
    return this;
  }
  lte(col: string, value: unknown) {
    this.filters.push((row) => row[col] != null && compare(row[col], value) <= 0);
    return this;
  }
  gt(col: string, value: unknown) {
    this.filters.push((row) => row[col] != null && compare(row[col], value) > 0);
    return this;
  }
  gte(col: string, value: unknown) {
    this.filters.push((row) => row[col] != null && compare(row[col], value) >= 0);
    return this;
  }
  or(expr: string) {
    this.filters.push(parseOr(expr));
    return this;
  }
  order(col: string, opts: { ascending?: boolean; nullsFirst?: boolean } = {}) {
    this.orderBy.push({ col, ascending: opts.ascending !== false, nullsFirst: opts.nullsFirst === true });
    return this;
  }
  limit(n: number) {
    this.limitN = n;
    return this;
  }
  range(from: number, to: number) {
    this.rangeFrom = from;
    this.rangeTo = to;
    return this;
  }
  maybeSingle() {
    this.singleMode = "maybe";
    return this;
  }
  single() {
    this.singleMode = "one";
    return this;
  }

  private matching() {
    return this.db.tables[this.table]!.filter((row) => this.filters.every((f) => f(row)));
  }

  private execute(): { data: unknown; error: unknown; count?: number | null } {
    const rows = this.db.tables[this.table]!;
    let result: Row[];
    if (this.mode === "insert") {
      const constraints = this.db.uniques?.[this.table] ?? [];
      const target = this.ignoreConflictCols;
      if (target && !constraints.some((cols) => cols.length === target.length && cols.every((c) => target.includes(c)))) {
        return { data: null, error: { code: "42P10", message: "missing conflict target" } };
      }
      const inserted: Row[] = [];
      for (const insert of this.inserts) {
        insert.id ??= memoryId(this.table);
        const existing = target ? [...rows, ...inserted] : rows;
        if (target && existing.some((row) => target.every((c) => row[c] === insert[c]))) continue;
        for (const cols of constraints) {
          const clash = existing.some((row) => cols.every((c) => row[c] === insert[c]));
          if (clash) return { data: null, error: { code: "23505", message: "duplicate key" } };
        }
        inserted.push(insert);
      }
      rows.push(...inserted);
      result = inserted.map((r) => ({ ...r }));
    } else if (this.mode === "update") {
      const hits = this.matching();
      for (const row of hits) Object.assign(row, this.patch);
      result = hits.map((r) => ({ ...r }));
    } else {
      result = this.matching().map((r) => ({ ...r }));
      for (const { col, ascending, nullsFirst } of [...this.orderBy].reverse()) {
        result.sort((a, b) => {
          const av = a[col] ?? null;
          const bv = b[col] ?? null;
          if (av === null && bv !== null) return nullsFirst ? -1 : 1;
          if (bv === null && av !== null) return nullsFirst ? 1 : -1;
          const c = compare(av, bv);
          return ascending ? c : -c;
        });
      }
      const totalBeforeWindow = result.length;
      if (this.limitN !== null) result = result.slice(0, this.limitN);
      if (this.rangeFrom !== null && this.rangeTo !== null) {
        result = result.slice(this.rangeFrom, this.rangeTo + 1);
      }
      if (this.head) return { data: null, error: null, count: totalBeforeWindow };
      if (this.singleMode) {
        if (result.length === 0) {
          return this.singleMode === "maybe"
            ? { data: null, error: null }
            : { data: null, error: { code: "PGRST116", message: "no rows" } };
        }
        return { data: result[0], error: null };
      }
      return { data: result, error: null, count: this.wantCount ? totalBeforeWindow : null };
    }
    if (this.head) return { data: null, error: null, count: result.length };
    if (this.singleMode) {
      if (result.length === 0) {
        return this.singleMode === "maybe"
          ? { data: null, error: null }
          : { data: null, error: { code: "PGRST116", message: "no rows" } };
      }
      return { data: result[0], error: null };
    }
    return { data: result, error: null, count: this.wantCount ? result.length : null };
  }

  then<T1 = { data: unknown; error: unknown; count?: number | null }, T2 = never>(
    onfulfilled?: ((value: { data: unknown; error: unknown; count?: number | null }) => T1 | PromiseLike<T1>) | null,
    onrejected?: ((reason: unknown) => T2 | PromiseLike<T2>) | null,
  ): PromiseLike<T1 | T2> {
    return Promise.resolve(this.execute()).then(onfulfilled, onrejected);
  }
}

export function createMemorySupabase(db: MemoryDb) {
  return {
    db,
    from(table: string) {
      return new Query(db, table);
    },
    async rpc(name: string, args: Record<string, unknown> = {}) {
      const fn = db.rpc?.[name];
      if (!fn) return { data: null, error: { code: "PGRST202", message: `rpc ${name} missing` } };
      return { data: fn(args), error: null };
    },
  };
}
