/**
 * Small in-memory stand-in for the Supabase client, covering the PostgREST and Auth Admin
 * calls used by student provisioning and bulk import. It keeps the behaviours those flows
 * depend on: the 1,000-row response cap, unique keys, and the trigger that creates a
 * role-less `users` row for every new Auth user.
 */
export type Row = Record<string, unknown>;
type DbError = { code: string; message?: string };

const RESPONSE_CAP = 1000;

function readPath(row: Row, path: string): unknown {
  const parts = path.split(/->>|->|\./);
  return parts.reduce<unknown>((value, key) => (value as Row | null | undefined)?.[key], row);
}

function likeToRegExp(pattern: string) {
  let source = "";
  for (let i = 0; i < pattern.length; i += 1) {
    const char = pattern[i]!;
    if (char === "\\" && i + 1 < pattern.length) {
      i += 1;
      source += pattern[i]!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    } else if (char === "%") source += ".*";
    else if (char === "_") source += ".";
    else source += char.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${source}$`, "i");
}

export class InMemorySupabase {
  tables: Record<string, Row[]> = {};
  authUsers: Row[] = [];
  leases = new Set<string>();
  authCreateCalls = 0;
  authCreateInFlight = 0;
  authCreatePeak = 0;
  /** Return an error to make the next Auth create fail. */
  onAuthCreate: (email: string) => DbError & { status?: number } | null = () => null;
  /** Unique columns per table, compared case-insensitively. */
  unique: Record<string, string[]> = {
    student_profiles: ["register_number", "official_email", "user_id"],
  };
  missingRpcs = new Set<string>();
  /** Table name -> error code returned by every query on it. */
  tableErrors: Record<string, string> = {};
  newUserDefaults: Row = {};
  private seq = 0;

  table(name: string) {
    return (this.tables[name] ??= []);
  }

  uuid() {
    this.seq += 1;
    return `00000000-0000-4000-8000-${String(this.seq).padStart(12, "0")}`;
  }

  from = (name: string) => new Query(this, name);

  rpc = async (name: string, args: Record<string, unknown> = {}) => {
    if (this.missingRpcs.has(name)) return { data: null, error: { code: "PGRST202" } };
    const key = String(args.p_normalized_email ?? "");
    if (name === "claim_student_auth_invite_lease") {
      if (this.leases.has(key)) return { data: [{ outcome: "IN_FLIGHT", lease_token: null }], error: null };
      this.leases.add(key);
      return { data: [{ outcome: "CLAIMED", lease_token: `token-${key}` }], error: null };
    }
    if (name === "finalize_student_auth_invite_lease") {
      this.leases.delete(key);
      return { data: true, error: null };
    }
    return { data: null, error: null };
  };

  auth = {
    admin: {
      createUser: async (input: { email: string; app_metadata?: Row; user_metadata?: Row }) => {
        this.authCreateCalls += 1;
        this.authCreateInFlight += 1;
        this.authCreatePeak = Math.max(this.authCreatePeak, this.authCreateInFlight);
        await new Promise((resolve) => setTimeout(resolve, 1));
        this.authCreateInFlight -= 1;
        const failure = this.onAuthCreate(input.email);
        if (failure) return { data: { user: null }, error: failure };
        if (this.authUsers.some((user) => user.email === input.email)) {
          return { data: { user: null }, error: { code: "email_exists", status: 422 } };
        }
        const user = {
          id: this.uuid(),
          email: input.email,
          created_at: new Date().toISOString(),
          app_metadata: input.app_metadata ?? {},
          user_metadata: input.user_metadata ?? {},
        };
        this.authUsers.push(user);
        this.table("users").push({ id: user.id, email: input.email, status: "ACTIVE", ...this.newUserDefaults });
        return { data: { user }, error: null };
      },
      getUserById: async (id: string) => {
        const user = this.authUsers.find((entry) => entry.id === id);
        return user
          ? { data: { user }, error: null }
          : { data: { user: null }, error: { code: "user_not_found", status: 404 } };
      },
      listUsers: async () => ({ data: { users: this.authUsers }, error: null }),
      inviteUserByEmail: async () => {
        throw new Error("Bulk import must never send an invitation email.");
      },
    },
  };
}

class Query implements PromiseLike<{ data: unknown; error: DbError | null; count: number | null }> {
  private filters: Array<(row: Row) => boolean> = [];
  private mode: "select" | "insert" | "update" | "upsert" = "select";
  private payload: Row[] = [];
  private returning = false;
  private count = false;
  private head = false;
  private orderBy: { column: string; ascending: boolean } | null = null;
  private window: { from: number; to: number } | null = null;
  private onConflict: string[] = [];
  /** `alias:json->path->>key` columns. */
  private aliases: Array<{ name: string; path: string }> = [];

  constructor(
    private db: InMemorySupabase,
    private name: string,
  ) {}

  select(columns = "", options?: { count?: string; head?: boolean }) {
    this.aliases = [...columns.matchAll(/(\w+):([\w>-]+->>\w+)/g)].map((match) => ({
      name: match[1]!,
      path: match[2]!,
    }));
    this.returning = true;
    this.count = options?.count === "exact";
    this.head = options?.head === true;
    return this;
  }
  insert(rows: Row | Row[]) {
    this.mode = "insert";
    this.payload = Array.isArray(rows) ? rows : [rows];
    return this;
  }
  update(patch: Row) {
    this.mode = "update";
    this.payload = [patch];
    return this;
  }
  upsert(rows: Row | Row[], options?: { onConflict?: string }) {
    this.insert(rows);
    this.mode = "upsert";
    this.onConflict = (options?.onConflict ?? "id").split(",").map((column) => column.trim());
    return this;
  }
  private where(test: (row: Row) => boolean) {
    this.filters.push(test);
    return this;
  }
  eq(column: string, value: unknown) {
    return this.where((row) => readPath(row, column) === value);
  }
  neq(column: string, value: unknown) {
    return this.where((row) => readPath(row, column) !== value);
  }
  is(column: string, value: unknown) {
    return this.where((row) => (readPath(row, column) ?? null) === value);
  }
  in(column: string, values: unknown[]) {
    return this.where((row) => values.includes(readPath(row, column)));
  }
  lte(column: string, value: string) {
    return this.where((row) => Date.parse(String(readPath(row, column))) <= Date.parse(value));
  }
  ilike(column: string, pattern: string) {
    const expression = likeToRegExp(pattern);
    return this.where((row) => expression.test(String(readPath(row, column) ?? "")));
  }
  or(expression: string) {
    const tests = [...expression.matchAll(/([^,]+?)\.ilike\."((?:\\.|[^"\\])*)"/g)].map((match) => ({
      column: match[1]!,
      pattern: likeToRegExp(match[2]!.replace(/\\([\\"])/g, "$1")),
    }));
    return this.where((row) =>
      tests.some(({ column, pattern }) => pattern.test(String(readPath(row, column) ?? ""))),
    );
  }
  order(column: string, options?: { ascending?: boolean }) {
    this.orderBy = { column, ascending: options?.ascending ?? true };
    return this;
  }
  limit(count: number) {
    this.window = { from: 0, to: count - 1 };
    return this;
  }
  range(from: number, to: number) {
    this.window = { from, to };
    return this;
  }

  /** Adds the embedded relations the code selects. */
  private hydrate(row: Row): Row {
    for (const alias of this.aliases) row = { ...row, [alias.name]: readPath(row, alias.path) };
    if ("role_id" in row) {
      return { ...row, roles: this.db.table("roles").find((role) => role.id === row.role_id) ?? null };
    }
    if (this.name === "import_job_rows") {
      return { ...row, import_jobs: this.db.table("import_jobs").find((job) => job.id === row.job_id) };
    }
    return row;
  }

  private run(): { data: Row[]; error: DbError | null; count: number | null } {
    const failure = this.db.tableErrors[this.name];
    if (failure) return { data: [], error: { code: failure }, count: null };
    const table = this.db.table(this.name);
    if (this.mode === "insert" || this.mode === "upsert") {
      const saved: Row[] = [];
      for (const input of this.payload) {
        const match =
          this.mode === "upsert"
            ? table.find((row) => this.onConflict.every((column) => row[column] === input[column]))
            : undefined;
        if (match) {
          saved.push(Object.assign(match, input));
          continue;
        }
        const clash = (this.db.unique[this.name] ?? []).some((column) =>
          table.some((row) => String(row[column]).toLowerCase() === String(input[column]).toLowerCase()),
        );
        if (clash) return { data: [], error: { code: "23505" }, count: null };
        const row = {
          id: this.db.uuid(),
          created_at: new Date().toISOString(),
          ...(this.name === "import_jobs" ? { imported_rows: 0, skipped_rows: 0, failed_rows: 0 } : {}),
          ...input,
        };
        table.push(row);
        saved.push(row);
      }
      return { data: saved.map((row) => ({ ...row })), error: null, count: null };
    }

    const matched = table.filter((row) => {
      const view = this.hydrate(row);
      return this.filters.every((test) => test(view));
    });
    if (this.mode === "update") {
      for (const row of matched) Object.assign(row, this.payload[0]);
      return {
        data: this.returning ? matched.slice(0, RESPONSE_CAP).map((row) => ({ ...row })) : [],
        error: null,
        count: null,
      };
    }
    const { orderBy } = this;
    if (orderBy) {
      matched.sort((a, b) => {
        const [x, y] = [a[orderBy.column] as string | number, b[orderBy.column] as string | number];
        return (x < y ? -1 : x > y ? 1 : 0) * (orderBy.ascending ? 1 : -1);
      });
    }
    const from = this.window?.from ?? 0;
    const to = Math.min(this.window?.to ?? Infinity, from + RESPONSE_CAP - 1);
    const count = this.count ? matched.length : null;
    if (this.count && from > 0 && from >= matched.length) {
      return { data: [], error: { code: "PGRST103" }, count: null };
    }
    return {
      data: this.head ? [] : matched.slice(from, to + 1).map((row) => this.hydrate({ ...row })),
      error: null,
      count,
    };
  }

  private async one(required: boolean) {
    const { data, error } = this.run();
    if (error) return { data: null, error };
    if (data.length > 1 || (required && data.length === 0)) {
      return { data: null, error: { code: "PGRST116" } };
    }
    return { data: data[0] ?? null, error: null };
  }
  maybeSingle() {
    return this.one(false);
  }
  single() {
    return this.one(true);
  }
  then<A, B = never>(
    onFulfilled?: ((value: { data: unknown; error: DbError | null; count: number | null }) => A | PromiseLike<A>) | null,
    onRejected?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ) {
    return Promise.resolve(this.run()).then(onFulfilled, onRejected);
  }
}
