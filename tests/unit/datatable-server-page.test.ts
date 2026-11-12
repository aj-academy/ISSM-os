import { describe, expect, it } from "vitest";
import {
  buildIssmServerPageMeta,
  issmServerPageOffset,
  parseIssmServerPageQuery,
} from "@/lib/datatable/server-page";
import {
  TABLE_PREFERENCE_STORAGE_PREFIXES,
  readTablePageSizePreference,
  writeTablePageSizePreference,
} from "@/lib/ui/table-preferences";

describe("Issm server-page contracts", () => {
  it("parses and clamps page metadata", () => {
    const query = parseIssmServerPageQuery({
      page: "2",
      pageSize: "50",
      search: "  alice ",
      sortKey: "name",
      sortDirection: "asc",
    });
    expect(query).toEqual({
      page: 2,
      pageSize: 50,
      search: "alice",
      sort: { key: "name", direction: "asc" },
    });
    expect(issmServerPageOffset(query)).toBe(50);

    const meta = buildIssmServerPageMeta(120, 2, 25);
    expect(meta).toMatchObject({
      total: 120,
      page: 2,
      pageSize: 25,
      totalPages: 5,
      from: 26,
      to: 50,
    });
  });

  it("clamps out-of-range pages and empty totals", () => {
    expect(buildIssmServerPageMeta(0, 9, 25)).toMatchObject({
      total: 0,
      page: 1,
      from: 0,
      to: 0,
      totalPages: 1,
    });
    expect(buildIssmServerPageMeta(10, 99, 25).page).toBe(1);
  });
});

describe("table preferences localStorage scope", () => {
  it("only exposes non-sensitive page-size prefixes", () => {
    expect(TABLE_PREFERENCE_STORAGE_PREFIXES).toEqual(["issm.table.pageSize."]);
  });

  it("reads and writes allowed page sizes in browser-like storage", () => {
    const store = new Map<string, string>();
    const original = globalThis.window;
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        localStorage: {
          getItem: (key: string) => store.get(key) ?? null,
          setItem: (key: string, value: string) => {
            store.set(key, value);
          },
        },
      },
    });

    try {
      writeTablePageSizePreference("users-access-table", 50);
      expect(readTablePageSizePreference("users-access-table", 25)).toBe(50);
      writeTablePageSizePreference("users-access-table", 999);
      expect(readTablePageSizePreference("users-access-table", 25)).toBe(50);
      expect([...store.keys()].every((key) => key.startsWith("issm.table.pageSize."))).toBe(true);
    } finally {
      Object.defineProperty(globalThis, "window", {
        configurable: true,
        value: original,
      });
    }
  });
});
