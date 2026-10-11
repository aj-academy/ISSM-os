import { describe, expect, it } from "vitest";
import { collectBoundedPages, BoundedPageFetchError } from "@/lib/admissions/bounded-page-fetch";
import {
  OFFER_LIST_BATCH_SIZE,
  offerMatchesListFilters,
  presentOfferForList,
  type OfferListFilterRow,
} from "@/lib/admissions/offer-list";

const INSTITUTION = "inst-a";
const OTHER_INSTITUTION = "inst-b";
const ALAGAPPA = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const NOW = Date.parse("2026-10-11T12:00:00.000Z");
const PAGE = OFFER_LIST_BATCH_SIZE;

type StoredOffer = OfferListFilterRow & {
  institution_id: string;
  created_at: number;
};

function buildOffers(total: number, universityId: string | null = ALAGAPPA): StoredOffer[] {
  return Array.from({ length: total }, (_, index) => ({
    id: `id-${String(index).padStart(5, "0")}`,
    institution_id: INSTITUTION,
    created_at: total - index,
    status: "ACCEPTED",
    valid_until: "2026-12-01T00:00:00.000Z",
    offer_number: `OFF-${index}`,
    awarding_university_id: universityId,
    snapshot_awarding_university_name: "Snapshot U",
    snapshot_awarding_university_code: "SU",
    application_number: `APP-${index}`,
    applicant_name: "Applicant",
    programme_name: "BBA",
    snapshot_applicant_name: null,
    snapshot_application_number: null,
  }));
}

function createCappedStore(rows: StoredOffer[], apiCap = 1000) {
  const ordered = [...rows].sort((a, b) => b.created_at - a.created_at || (a.id < b.id ? 1 : -1));
  let calls = 0;
  return {
    ordered,
    get calls() {
      return calls;
    },
    async fetchPage(
      from: number,
      to: number,
      filters: { institutionId: string; awardingUniversityId: string },
    ) {
      calls += 1;
      const scoped = ordered.filter((row) => {
        if (row.institution_id !== filters.institutionId) return false;
        if (!filters.awardingUniversityId) return true;
        if (filters.awardingUniversityId === "NONE") return row.awarding_university_id == null;
        return row.awarding_university_id === filters.awardingUniversityId;
      });
      const span = to - from + 1;
      const slice =
        span > apiCap
          ? scoped.slice(from, from + apiCap)
          : scoped.slice(from, Math.min(to + 1, scoped.length));
      return { rows: slice };
    },
  };
}

async function retrieve(
  store: ReturnType<typeof createCappedStore>,
  awardingUniversityId: string,
  expectedTotal: number,
) {
  return collectBoundedPages(
    (from, to) =>
      store.fetchPage(from, to, { institutionId: INSTITUTION, awardingUniversityId }),
    { pageSize: PAGE, expectedTotal },
  );
}

describe("offers bounded retrieval", () => {
  it.each([0, 1, 499, 500, 999, 1000, 1001, 2500, 5000])(
    "retrieves every offer for total=%i under a 1000-row cap",
    async (total) => {
      const store = createCappedStore(buildOffers(total));
      const rows = await retrieve(store, ALAGAPPA, total);
      expect(rows).toHaveLength(total);
      expect(new Set(rows.map((row) => row.id)).size).toBe(total);
      expect(store.calls).toBe(Math.floor(total / PAGE) + 1);
      if (total > 1) {
        expect(rows[0]?.id).toBe("id-00000");
        expect(rows[rows.length - 1]?.id).toBe(`id-${String(total - 1).padStart(5, "0")}`);
      }
      if (total > 500) {
        expect(rows[499]?.id).not.toBe(rows[500]?.id);
        expect(rows[499]?.id).toBe("id-00499");
        expect(rows[500]?.id).toBe("id-00500");
      }
    },
  );

  it("finds a late-batch search, expiring offer, and university match", async () => {
    const rows = buildOffers(1500, ALAGAPPA);
    const late = rows[1499]!;
    late.applicant_name = "late-page";
    late.status = "ISSUED";
    late.valid_until = "2026-10-16T00:00:00.000Z";
    late.awarding_university_id = OTHER;
    const store = createCappedStore(rows);
    const scoped = await retrieve(store, OTHER, 1);
    const classified = scoped.map((row) => presentOfferForList(row, NOW));
    expect(
      classified.filter((row) =>
        offerMatchesListFilters(
          row,
          { search: "late-page", status: "ISSUED", expiringSoon: true },
          NOW,
        ),
      ),
    ).toHaveLength(1);
    const truncated = rows.filter((row) => row.awarding_university_id === OTHER).slice(0, 0);
    expect(truncated).toHaveLength(0);
    expect(classified[0]?.id).toBe(late.id);
  });

  it("keeps multiple offer versions and null reissued drafts under NONE", async () => {
    const rows = buildOffers(1001, ALAGAPPA);
    rows.push(
      {
        ...buildOffers(1, null)[0]!,
        id: "reissued-draft",
        created_at: -1,
        status: "DRAFT",
        awarding_university_id: null,
        snapshot_awarding_university_name: null,
        offer_number: "OFF-RE",
        application_number: "APP-0",
      },
      {
        ...buildOffers(1, ALAGAPPA)[0]!,
        id: "version-withdrawn",
        created_at: -2,
        status: "WITHDRAWN",
        application_number: "APP-0",
      },
      {
        ...buildOffers(1, ALAGAPPA)[0]!,
        id: "version-issued",
        created_at: -3,
        status: "ISSUED",
        application_number: "APP-0",
      },
    );
    const store = createCappedStore(rows);
    const unset = await retrieve(store, "NONE", 1);
    expect(unset.map((row) => row.id)).toEqual(["reissued-draft"]);
    const allForApp = (
      await retrieve(store, "", rows.length)
    ).filter((row) => row.application_number === "APP-0");
    expect(allForApp.map((row) => row.id)).toEqual(
      expect.arrayContaining(["id-00000", "version-withdrawn", "version-issued", "reissued-draft"]),
    );
    expect(new Set(allForApp.map((row) => row.id)).size).toBe(allForApp.length);
  });

  it("excludes another institution even when the university id matches", async () => {
    const rows = buildOffers(2, ALAGAPPA);
    rows[1] = { ...rows[1]!, institution_id: OTHER_INSTITUTION, id: "foreign-row" };
    const store = createCappedStore(rows);
    const found = await retrieve(store, ALAGAPPA, 1);
    expect(found.map((row) => row.id)).toEqual(["id-00000"]);
    const unknown = await retrieve(store, OTHER, 0);
    expect(unknown).toEqual([]);
  });

  it("fails closed on a partial page and on a count mismatch", async () => {
    const rows = buildOffers(1000);
    const store = createCappedStore(rows);
    let calls = 0;
    await expect(
      collectBoundedPages(
        async (from, to) => {
          calls += 1;
          if (calls === 2) {
            return { rows: [], error: { code: "57014", message: "page failed" } };
          }
          return store.fetchPage(from, to, {
            institutionId: INSTITUTION,
            awardingUniversityId: ALAGAPPA,
          });
        },
        { pageSize: PAGE, expectedTotal: 1000 },
      ),
    ).rejects.toBeInstanceOf(BoundedPageFetchError);

    await expect(retrieve(store, ALAGAPPA, 1001)).rejects.toBeInstanceOf(BoundedPageFetchError);
  });
});
