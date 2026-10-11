import { describe, expect, it } from "vitest";
import {
  BoundedPageFetchError,
  collectBoundedPages,
} from "@/lib/admissions/bounded-page-fetch";
import { readFileSync } from "node:fs";
import path from "node:path";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

function makeRows(from: number, count: number) {
  return Array.from({ length: count }, (_, index) => ({
    id: `id-${String(from + index).padStart(5, "0")}`,
    label: `row-${from + index}`,
  }));
}

/**
 * Simulates a PostgREST-style API that can only return `apiCap` rows
 * unless the caller uses .range pagination.
 */
function createCappedStore(total: number, apiCap = 1000) {
  const all = makeRows(0, total);
  let calls = 0;
  return {
    all,
    get calls() {
      return calls;
    },
    async fetchPage(from: number, to: number, _pageSize: number) {
      calls += 1;
      // Mimic silent truncation if caller requests unbounded span.
      const span = to - from + 1;
      if (span > apiCap) {
        return { rows: all.slice(from, from + apiCap) };
      }
      return { rows: all.slice(from, Math.min(to + 1, all.length)) };
    },
    async fetchPageFailAfter(failAtCall: number, from: number, to: number) {
      calls += 1;
      if (calls === failAtCall) {
        return {
          rows: [] as Array<{ id: string; label: string }>,
          error: { code: "57014", message: "simulated page failure" },
        };
      }
      return { rows: all.slice(from, Math.min(to + 1, all.length)) };
    },
  };
}

describe("collectBoundedPages", () => {
  const pageSize = 500;

  it.each([
    [0],
    [1],
    [499],
    [500],
    [999],
    [1000],
    [1001],
    [1500],
    [2500],
    [5000],
  ])("retrieves every row for total=%i under a 1000-row API cap", async (total) => {
    const store = createCappedStore(total, 1000);
    const rows = await collectBoundedPages(
      async (from, to) => store.fetchPage(from, to, pageSize),
      { pageSize, expectedTotal: total },
    );
    expect(rows).toHaveLength(total);
    expect(new Set(rows.map((row) => row.id)).size).toBe(total);
    // Full final page requires one extra short/empty page to confirm completion.
    expect(store.calls).toBe(Math.floor(total / pageSize) + 1);
    if (total > 0) {
      expect(rows[0]?.id).toBe("id-00000");
      expect(rows[rows.length - 1]?.id).toBe(
        `id-${String(total - 1).padStart(5, "0")}`,
      );
    }
  });

  it("finds late-page search targets beyond the first API page", async () => {
    const store = createCappedStore(1500, 1000);
    const rows = await collectBoundedPages(
      async (from, to) => store.fetchPage(from, to, pageSize),
      { pageSize, expectedTotal: 1500 },
    );
    const late = rows.find((row) => row.id === "id-01234");
    expect(late?.label).toBe("row-1234");
    expect(store.calls).toBe(Math.floor(1500 / pageSize) + 1);
  });

  it("fails the whole operation when an intermediate page errors", async () => {
    const store = createCappedStore(1500, 1000);
    await expect(
      collectBoundedPages(
        async (from, to) => store.fetchPageFailAfter(2, from, to),
        { pageSize, expectedTotal: 1500 },
      ),
    ).rejects.toBeInstanceOf(BoundedPageFetchError);

    // Must not return a partial success path.
    expect(store.calls).toBe(2);
  });

  it("rejects when retrieved total disagrees with exact count", async () => {
    const store = createCappedStore(1000, 1000);
    await expect(
      collectBoundedPages(
        async (from, to) => {
          // Bug simulation: only ever return first page.
          if (from > 0) return { rows: [] };
          return store.fetchPage(from, to, pageSize);
        },
        { pageSize, expectedTotal: 1001 },
      ),
    ).rejects.toThrow(/Expected 1001 rows but retrieved 500/);
  });

  it("skips duplicate ids without changing order of first occurrence", async () => {
    const rows = await collectBoundedPages(
      async (from) => {
        if (from === 0) {
          return {
            rows: [
              { id: "a", n: 1 },
              { id: "b", n: 2 },
              { id: "a", n: 3 },
            ],
          };
        }
        return { rows: [] };
      },
      { pageSize: 10 },
    );
    expect(rows.map((row) => row.id)).toEqual(["a", "b"]);
  });

  it("throws when maxPages is exceeded while pages remain full", async () => {
    await expect(
      collectBoundedPages(
        async (from, to) => ({
          rows: makeRows(from, to - from + 1),
        }),
        { pageSize: 10, maxPages: 3 },
      ),
    ).rejects.toThrow(/Exceeded safe maximum/);
  });
});

describe("confirmation list wires bounded retrieval", () => {
  const service = read("src/server/services/admissions/admission-confirmations.ts");

  it("uses collectBoundedPages and batch size for confirmed and READY paths", () => {
    expect(service).toContain("collectBoundedPages");
    expect(service).toContain("CONFIRMATION_LIST_BATCH_SIZE");
    expect(service).toMatch(/CONFIRMATION_LIST_BATCH_SIZE\s*=\s*500/);
    expect(service).toContain('.order("confirmed_at", { ascending: false })');
    expect(service).toContain('.order("id", { ascending: false })');
    expect(service).toContain('{ count: "exact", head: true }');
    expect(service).toContain(".range(from, to)");
    expect(service).toContain("mapBoundedFetchFailure");
    // READY path also batched
    expect(service).toContain("ready-offer");
    expect(service).toContain("fetchAllInstitutionApplicationIds");
  });

  it("does not reintroduce invalid semester code embeds", () => {
    expect(service).not.toMatch(/semesters!\w*\s*\([^)]*\bcode\b/);
    expect(service).not.toContain("batches!academic_batch_id");
  });
});
