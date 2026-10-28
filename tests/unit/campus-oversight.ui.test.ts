import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { CampusOption, CampusView } from "@/lib/campus/view-context";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/super-admin/campuses",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/server/actions/campus-view", () => ({
  setCampusViewAction: vi.fn(),
}));
vi.mock("@/server/actions/campus-admin", () => ({
  updateCampusAction: vi.fn(),
}));

import { CampusSelector, CampusSelectorView } from "@/components/layout/campus-selector";
import {
  planCampusDeactivationChoice,
  planCampusSave,
  SuperAdminCampusesWorkspace,
  SuperAdminCampusesWorkspaceView,
} from "@/components/super-admin/campuses-workspace";

const ALU = "11111111-1111-4111-8111-111111111111";
const MUST = "22222222-2222-4222-8222-222222222222";

const alagappa: CampusOption = {
  id: ALU,
  code: "ALU",
  name: "Alagappa",
  displayOrder: 1,
  status: "ACTIVE",
};
const malaysian: CampusOption = {
  id: MUST,
  code: "MUST",
  name: "Malaysian",
  displayOrder: 2,
  status: "ACTIVE",
};

function view(selected: CampusOption | null, campuses: CampusOption[] = [alagappa, malaysian]): CampusView {
  return {
    campuses,
    selected,
    selectionRequired: selected == null,
    interaction: "selector",
  };
}

function render(node: ReturnType<typeof createElement>) {
  return renderToStaticMarkup(node);
}

describe("campus oversight interface", () => {
  it("shows the loading, empty, selected, and failure states", () => {
    const loading = render(
      createElement(CampusSelectorView, {
        view: view(alagappa),
        pending: true,
        error: null,
        onChoose: () => undefined,
      }),
    );
    expect(loading).toContain('aria-busy="true"');
    expect(loading).toContain("disabled");
    expect(loading).toContain("Viewing: Alagappa");

    const empty = render(
      createElement(CampusSelectorView, {
        view: view(null, []),
        pending: false,
        error: null,
        onChoose: () => undefined,
      }),
    );
    expect(empty).toContain("No active campuses are available.");
    expect(empty).toContain("Choose a campus before campus-sensitive changes.");
    expect(empty).toContain("disabled");
    expect(empty).toContain('aria-label="Campus"');

    const invalid = render(
      createElement(CampusSelectorView, {
        view: view(null),
        pending: false,
        error: "Choose an active campus in your institution.",
        onChoose: () => undefined,
      }),
    );
    expect(invalid).toContain('role="alert"');
    expect(invalid).toContain("Choose an active campus in your institution.");
    expect(invalid).not.toContain("Viewing:");

    const failure = render(
      createElement(CampusSelectorView, {
        view: view(malaysian),
        pending: false,
        error: "Campuses could not be loaded.",
        onChoose: () => undefined,
      }),
    );
    expect(failure).toContain('role="alert"');
    expect(failure).toContain("Campuses could not be loaded.");
    expect(failure).toContain("Viewing: Malaysian");
    expect(failure).toContain('class="mt-1 h-8 w-full');

    const changed = render(createElement(CampusSelector, { view: view(mustSelected()) }));
    expect(changed).toContain("Viewing: Malaysian");
    expect(changed).toContain('aria-busy="false"');
  });

  it("confirms deactivation, keeps cancellation local, and stays readable on a narrow screen", () => {
    expect(planCampusSave(alagappa, { status: "INACTIVE" })).toEqual({ confirm: alagappa, persist: false });
    expect(planCampusSave(alagappa, { status: "ACTIVE" })).toEqual({ confirm: null, persist: true });
    expect(planCampusSave({ ...alagappa, status: "INACTIVE" }, { status: "INACTIVE" })).toEqual({
      confirm: null,
      persist: true,
    });
    expect(planCampusSave(alagappa, undefined)).toEqual({ confirm: null, persist: false });
    expect(planCampusDeactivationChoice("cancel")).toEqual({ persist: false });
    expect(planCampusDeactivationChoice("confirm")).toEqual({ persist: true });

    const drafts = {
      [ALU]: { name: "Alagappa", displayOrder: "1", status: "INACTIVE" as const },
    };
    const open = render(
      createElement(SuperAdminCampusesWorkspaceView, {
        campuses: [alagappa],
        drafts,
        error: null,
        pending: false,
        confirmCampus: alagappa,
        onDraft: () => undefined,
        onSave: () => undefined,
        onCancelDeactivate: () => undefined,
        onConfirmDeactivate: () => undefined,
      }),
    );
    expect(open).toContain('role="dialog"');
    expect(open).toContain('aria-modal="true"');
    expect(open).toContain("Deactivate campus");
    expect(open).toContain("Deactivate Alagappa?");
    expect(open).toContain(">Cancel<");
    expect(open).toContain(">Deactivate<");
    expect(open).toContain('aria-label="Close"');
    expect(open).toContain('aria-label="ALU name"');
    expect(open).toContain('aria-label="ALU status"');
    expect(open).toContain('aria-label="Save ALU"');
    expect(open).toContain("overflow-x-auto");
    expect(open).toContain("min-w-[720px]");
    expect(open).toContain("w-[calc(100vw-1.5rem)]");
    expect(open).toContain("sm:max-w-[440px]");

    const cancelled = render(
      createElement(SuperAdminCampusesWorkspaceView, {
        campuses: [alagappa],
        drafts,
        error: null,
        pending: true,
        confirmCampus: null,
        onDraft: () => undefined,
        onSave: () => undefined,
        onCancelDeactivate: () => undefined,
        onConfirmDeactivate: () => undefined,
      }),
    );
    expect(cancelled).not.toContain("Deactivate campus");
    expect(cancelled).toContain("disabled");

    const failed = render(
      createElement(SuperAdminCampusesWorkspace, {
        campuses: [],
        loadError: "Campuses could not be loaded.",
      }),
    );
    expect(failed).toContain('role="alert"');
    expect(failed).toContain("Campuses could not be loaded.");
    expect(failed).toContain("No campuses are available for this institution.");
  });
});

function mustSelected(): CampusOption {
  return malaysian;
}
