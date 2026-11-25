import { describe, expect, it } from "vitest";
import { confirmActionFromDataset } from "@/lib/feedback/form-confirm";

describe("mutation form confirm dataset", () => {
  it("maps save, update, delete, and bulk copy", () => {
    expect(confirmActionFromDataset("save")).toBe("SAVE");
    expect(confirmActionFromDataset("update")).toBe("UPDATE");
    expect(confirmActionFromDataset("delete")).toBe("DELETE");
    expect(confirmActionFromDataset("bulk")).toBe("BULK_DELETE");
  });

  it("does not confirm search, login, or unmarked forms", () => {
    expect(confirmActionFromDataset("off")).toBeNull();
    expect(confirmActionFromDataset("")).toBeNull();
    expect(confirmActionFromDataset(null)).toBeNull();
    expect(confirmActionFromDataset("search")).toBeNull();
  });
});
