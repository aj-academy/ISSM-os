import { describe, expect, it } from "vitest";
import {
  coerceImportMatrix,
  isPlaceholderApplicantEmail,
  MAX_APPLICATION_IMPORT_ROWS,
  parseCsvText,
  parseImportMatrix,
  placeholderApplicantEmail,
  splitImportName,
} from "@/lib/admissions/application-import";
import { extractRetryIdentity } from "@/lib/admissions/intake-receipt-retry";

describe("parseCsvText", () => {
  it("handles BOM, quoted commas, escaped quotes and CRLF", () => {
    const matrix = parseCsvText(
      '\uFEFFname,mobile\r\n"Rao, Asha",98765\r\n"Say ""hi""",11111\r\n',
    );
    expect(matrix).toEqual([
      ["name", "mobile"],
      ["Rao, Asha", "98765"],
      ['Say "hi"', "11111"],
    ]);
  });

  it("supports embedded newlines inside quotes", () => {
    expect(parseCsvText('a,b\n"x\ny",z')).toEqual([
      ["a", "b"],
      ["x\ny", "z"],
    ]);
  });
});

describe("splitImportName", () => {
  it("uses the first token as first name and the rest as last name", () => {
    expect(splitImportName("Asha Kumari Rao")).toEqual({
      firstName: "Asha",
      lastName: "Kumari Rao",
    });
    expect(splitImportName("Asha")).toEqual({ firstName: "Asha", lastName: "" });
  });
});

describe("parseImportMatrix", () => {
  it("accepts first_name/last_name with offering_id and optional email", () => {
    const parsed = parseImportMatrix([
      ["First Name", "Last Name", "Mobile", "Offering ID"],
      ["Asha", "Rao", "9876543210", "off-1"],
    ]);
    expect(parsed).toEqual({
      ok: true,
      rows: [
        {
          rowNumber: 2,
          firstName: "Asha",
          lastName: "Rao",
          mobile: "9876543210",
          email: null,
          offeringId: "off-1",
          offeringCode: "",
          programmeCode: "",
        },
      ],
    });
  });

  it("splits name-only rows and reads offering_code / programme_code", () => {
    const parsed = parseImportMatrix([
      ["Name", "Mobile", "Email", "Programme Code", "Offering Code"],
      ["Asha Kumari Rao", "9876543210", "a@x.com", "PGDM", "PGDM-JUL"],
      ["", "", "", "", ""],
      ["Ravi Shah", "9123456780", "", "MBA", ""],
    ]);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0]).toMatchObject({
      firstName: "Asha",
      lastName: "Kumari Rao",
      email: "a@x.com",
      programmeCode: "PGDM",
      offeringCode: "PGDM-JUL",
    });
    expect(parsed.rows[1]).toMatchObject({ rowNumber: 4, email: null });
  });

  it("prefers explicit first/last name columns over name", () => {
    const parsed = parseImportMatrix([
      ["name", "first_name", "last_name", "mobile", "offering_code"],
      ["Ignored Name", "Asha", "Rao", "1", "X"],
    ]);
    expect(parsed.ok && parsed.rows[0]).toMatchObject({ firstName: "Asha", lastName: "Rao" });
  });

  it("rejects files missing identity, mobile or offering columns", () => {
    expect(parseImportMatrix([["mobile", "offering_id"], ["1", "2"]])).toMatchObject({
      ok: false,
    });
    expect(parseImportMatrix([["name", "offering_id"], ["A B", "2"]])).toMatchObject({
      ok: false,
    });
    expect(parseImportMatrix([["name", "mobile"], ["A B", "2"]])).toMatchObject({ ok: false });
    expect(parseImportMatrix([])).toMatchObject({ ok: false });
  });

  it("enforces the row limit", () => {
    const matrix = [["name", "mobile", "offering_code"]];
    for (let i = 0; i < MAX_APPLICATION_IMPORT_ROWS + 1; i += 1) {
      matrix.push(["A B", String(i), "X"]);
    }
    expect(parseImportMatrix(matrix)).toMatchObject({ ok: false });
  });
});

describe("coerceImportMatrix", () => {
  it("stringifies cells and rejects non-matrix input", () => {
    expect(coerceImportMatrix([["a", 1, null], ["b"]])).toEqual([["a", "1", ""], ["b"]]);
    expect(coerceImportMatrix("nope")).toBeNull();
    expect(coerceImportMatrix([["a"], "bad"])).toBeNull();
  });
});

describe("placeholder applicant email", () => {
  it("is clearly synthetic and detectable", () => {
    const email = placeholderApplicantEmail("+91 98765-43210");
    expect(email).toBe("no-email-919876543210@pending-email.issm.invalid");
    expect(isPlaceholderApplicantEmail(email)).toBe(true);
    expect(isPlaceholderApplicantEmail("a@b.com")).toBe(false);
  });
});

describe("extractRetryIdentity", () => {
  it("reads website _normalized payloads", () => {
    const identity = extractRetryIdentity({
      first_name: "raw",
      _normalized: {
        firstName: "Asha",
        lastName: "Rao",
        mobile: "9876543210",
        email: "a@x.com",
        offeringCode: "ZZZ",
      },
    });
    expect(identity).toMatchObject({
      firstName: "Asha",
      lastName: "Rao",
      mobile: "9876543210",
      email: "a@x.com",
      offeringCode: "ZZZ",
    });
  });

  it("falls back to snake_case raw payload keys", () => {
    expect(
      extractRetryIdentity({ first_name: "A", last_name: "B", phone: "1", offering_id: "x" }),
    ).toMatchObject({ firstName: "A", lastName: "B", mobile: "1", offeringId: "x", email: null });
  });
});
