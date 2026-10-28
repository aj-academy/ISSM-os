import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Concurrency check for assessment code allocation.
 * Skips unless ISSM_ASSESSMENT_DEV_DATABASE_FILE points at the isolated DEV
 * database. Refuses the production project. Both transactions roll back.
 */
const PRODUCTION_REF = "ulfpefapjpglqrqbmgxp";
const DEV_REF = "wfjfqrhrvfxhtehipnwv";
const databaseFile = process.env.ISSM_ASSESSMENT_DEV_DATABASE_FILE ?? "";
const databaseUrl =
  databaseFile && existsSync(databaseFile)
    ? (readFileSync(databaseFile, "utf8").match(/postgres(?:ql)?:\/\/\S+/)?.[0] ?? "")
    : "";

if (databaseUrl.includes(PRODUCTION_REF)) {
  throw new Error("refused: assessment code test points at production");
}

const configured = databaseUrl.includes(DEV_REF) && databaseUrl.startsWith("postgres");

describe("assessment code allocation", () => {
  it("gives two concurrent callers different codes and rolls both back", async (context) => {
    if (!configured) {
      context.skip();
      return;
    }
    const { Resolver } = await import("node:dns/promises");
    const { default: pg } = await import("pg");
    const url = new URL(databaseUrl);
    const resolver = new Resolver();
    resolver.setServers(["1.1.1.1"]);
    const addresses = await resolver.resolve4(url.hostname);
    const config = {
      host: addresses[0],
      port: Number(url.port || 5432),
      user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
      database: url.pathname.replace(/^\//, ""),
      ssl: { rejectUnauthorized: false, servername: url.hostname },
    };
    const first = new pg.Client(config);
    const second = new pg.Client(config);
    await first.connect();
    await second.connect();
    try {
      const ready = await first.query(
        "select to_regprocedure('public.admissions_allocate_assessment_code(uuid, text)') as fn",
      );
      expect(ready.rows[0]?.fn).toBeTruthy();
      const institution = await first.query(
        "select id, short_name from public.institutions where status = 'ACTIVE' order by created_at limit 1",
      );
      const institutionId = institution.rows[0]?.id;
      const prefix = String(institution.rows[0]?.short_name ?? "")
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "")
        .slice(0, 12);
      expect(institutionId).toBeTruthy();
      expect(prefix.length).toBeGreaterThan(0);

      const before = await first.query(
        "select code from public.admission_met_tests where institution_id = $1 order by code",
        [institutionId],
      );
      await first.query("begin");
      await second.query("begin");
      const firstCode = first.query(
        "select public.admissions_allocate_assessment_code($1, 'NATIVE') as code",
        [institutionId],
      );
      await new Promise((resolve) => setTimeout(resolve, 200));
      const secondCode = second.query(
        "select public.admissions_allocate_assessment_code($1, 'NATIVE') as code",
        [institutionId],
      );
      const firstRow = await firstCode;
      await first.query("commit");
      const secondRow = await secondCode;
      await second.query("commit");
      const html = await first.query(
        "select public.admissions_allocate_assessment_code($1, 'HTML') as code",
        [institutionId],
      );
      const after = await first.query(
        "select code from public.admission_met_tests where institution_id = $1 order by code",
        [institutionId],
      );

      const left = String(firstRow.rows[0]?.code ?? "");
      const right = String(secondRow.rows[0]?.code ?? "");
      const htmlCode = String(html.rows[0]?.code ?? "");
      expect(left).toBe(`${prefix}-NAT-${left.split("-").pop()}`);
      expect(right).toBe(`${prefix}-NAT-${right.split("-").pop()}`);
      expect(htmlCode).toMatch(new RegExp(`^${prefix}-HTML-\\d{4,}$`));
      expect(left).toMatch(/-NAT-\d{4,}$/);
      expect(right).toMatch(/-NAT-\d{4,}$/);
      expect(left).not.toBe(right);
      expect(new Set([left, right, htmlCode]).size).toBe(3);
      expect(after.rows).toEqual(before.rows);
    } finally {
      await first.query("rollback").catch(() => undefined);
      await second.query("rollback").catch(() => undefined);
      await first.end();
      await second.end();
    }
  });
});
