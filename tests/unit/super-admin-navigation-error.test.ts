import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { globalSuperAdminNavLinks } from "@/lib/navigation/global-super-admin-links";
import { resolveActiveKey } from "@/lib/navigation/resolve-active-key";
import { resolveSidebarLinks } from "@/lib/navigation/resolve-sidebar-links";
import { SuperAdminRouteError } from "@/components/super-admin/super-admin-route-error";

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: ReactNode;
  }) => createElement("a", { href, ...rest }, children),
}));

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

function walkPages(dir: string): string[] {
  const absolute = path.resolve(process.cwd(), dir);
  const out: string[] = [];
  for (const entry of readdirSync(absolute)) {
    const full = path.join(absolute, entry);
    if (statSync(full).isDirectory()) out.push(...walkPages(path.relative(process.cwd(), full)));
    else if (entry === "page.tsx") out.push(path.relative(process.cwd(), full).replace(/\\/g, "/"));
  }
  return out;
}

function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement(node)) return textOf((node.props as { children?: ReactNode }).children);
  return "";
}

function walk(node: ReactNode, visit: (element: ReactElement) => void) {
  if (!isValidElement(node)) return;
  visit(node);
  const children = (node.props as { children?: ReactNode }).children;
  if (Array.isArray(children)) children.forEach((child) => walk(child, visit));
  else walk(children, visit);
}

const sidebarRoutes: Record<string, string> = {
  "/super-admin/dashboard": "dashboard",
  "/super-admin/users": "users",
  "/super-admin/organization": "organization",
  "/super-admin/data": "data",
  "/super-admin/data/admissions": "data-admissions",
  "/super-admin/data/academics": "data-academics",
  "/super-admin/data/placements": "data-placements",
  "/super-admin/storage": "storage",
  "/super-admin/roles": "roles",
  "/super-admin/audit": "audit",
  "/super-admin/hr": "hr",
  "/super-admin/staff-wellbeing": "staff-wellbeing",
  "/super-admin/data-protection/trash": "data-protection-trash",
  "/super-admin/data-protection/requests": "data-protection-requests",
  "/super-admin/data-protection/documents": "data-protection-documents",
  "/super-admin/data-protection/retention": "data-protection-retention",
  "/super-admin/data-protection/disaster-recovery": "data-protection-disaster-recovery",
};

describe("Super Admin navigation and error resilience", () => {
  it("maps every sidebar route to its own item instead of Dashboard", () => {
    for (const [href, key] of Object.entries(sidebarRoutes)) {
      expect(resolveActiveKey(globalSuperAdminNavLinks, "dashboard", href, "")).toBe(key);
    }
    expect(resolveActiveKey(globalSuperAdminNavLinks, "dashboard", "/super-admin/roles", "tab=permissions")).toBe(
      "roles",
    );
  });

  it("keeps Users as the single people destination in desktop and mobile nav", () => {
    const links = resolveSidebarLinks("Global Super Admin", "ACADEMICS");
    expect(links.filter((link) => link.href === "/super-admin/users")).toHaveLength(1);
    expect(links.filter((link) => link.href === "/super-admin/module-access")).toHaveLength(0);
    const shell = read("src/components/layout/issm-app-shell.tsx");
    const navUses = shell.match(/<IssmSidebarNav/g) ?? [];
    expect(navUses.length).toBeGreaterThan(0);
    // Admissions uses embedded AdmissionsSidebar(links={sidebarLinks}); IssmSidebarNav
    // remains for Academics/Placements/Super Admin — count of sidebarLinks props may exceed
    // IssmSidebarNav occurrences after the premium navigation cutover.
    expect(shell.match(/links=\{sidebarLinks\}/g)?.length).toBeGreaterThanOrEqual(navUses.length);
    expect(shell).toContain("AdmissionsSidebar");
  });

  it("redirects Module Access into Users and keeps the campus cookie path", () => {
    const page = read("src/app/(protected)/super-admin/module-access/page.tsx");
    const layout = read("src/app/(protected)/super-admin/layout.tsx");
    expect(page).toContain('redirect("/super-admin/users?category=all")');
    expect(layout).toContain("guardGlobalSuperAdminRoute");
    expect(layout).not.toContain("module-access");
    expect(read("src/lib/campus/view-context.ts")).toContain('export const CAMPUS_COOKIE = "issm_campus_view"');
  });

  it("classifies every Super Admin route", () => {
    const pages = walkPages("src/app/(protected)/super-admin");
    const redirects = pages.filter((file) => read(file).includes("redirect("));
    const destinations = pages.filter((file) => !read(file).includes("redirect("));
    expect(redirects.sort()).toEqual([
      "src/app/(protected)/super-admin/admins/page.tsx",
      "src/app/(protected)/super-admin/campuses/page.tsx",
      "src/app/(protected)/super-admin/deleted-leads/page.tsx",
      "src/app/(protected)/super-admin/module-access/page.tsx",
      "src/app/(protected)/super-admin/modules/page.tsx",
      "src/app/(protected)/super-admin/page.tsx",
      "src/app/(protected)/super-admin/permissions/page.tsx",
      "src/app/(protected)/super-admin/settings/page.tsx",
    ]);
    expect(read("src/app/(protected)/super-admin/campuses/page.tsx")).toContain(
      'redirect("/super-admin/organization")',
    );
    expect(read("src/app/(protected)/super-admin/page.tsx")).toContain('redirect("/super-admin/dashboard")');
    expect(read("src/app/(protected)/super-admin/settings/page.tsx")).toContain(
      'redirect("/super-admin/dashboard")',
    );
    expect(read("src/app/(protected)/super-admin/permissions/page.tsx")).toContain(
      'redirect("/super-admin/roles?tab=permissions")',
    );
    const hrPage = read("src/app/(protected)/super-admin/hr/page.tsx");
    expect(hrPage).toContain("guardGlobalSuperAdminRoute");
    expect(hrPage).toContain("listHrEmployees");
    expect(resolveSidebarLinks("Faculty", "ACADEMICS").some((link) => link.key === "hr")).toBe(false);
    expect(resolveSidebarLinks("Student", "ACADEMICS").some((link) => link.key === "hr")).toBe(false);
    const orphan = destinations.filter((file) => {
      const href = `/${file
        .replace("src/app/(protected)/", "")
        .replace(/\/page\.tsx$/, "")}`;
      return resolveActiveKey(globalSuperAdminNavLinks, "dashboard", href, "") === "dashboard" &&
        href !== "/super-admin/dashboard";
    });
    expect(orphan).toEqual([]);
    expect(destinations).toHaveLength(Object.keys(sidebarRoutes).length + 1);
    expect(Object.keys(sidebarRoutes)).toContain("/super-admin/hr");
    expect(globalSuperAdminNavLinks.some((link) => link.href === "/super-admin/student-login-links")).toBe(true);
  });

  it("sends unauthenticated callers to login and other callers to unauthorized", () => {
    const guard = read("src/server/authz/guard-route.ts");
    const settle = read("src/server/authz/settle-auth-failure.ts");
    expect(guard).toContain('settleRouteAuthFailure(error, "GLOBAL")');
    expect(settle).toContain('redirect(ACCESS_DENIED_PATH)');
    expect(settle).toContain("GLOBAL_LOGIN");
    expect(guard).not.toContain("redirect(request.url)");
  });

  it("shows a local Super Admin error with retry and no raw failure text", () => {
    const secret = "select * from users cookie=session token=secret digest-3236140412";
    const failure = Object.assign(new Error(secret), {
      digest: "3236140412",
      stack: "Error: at internal stack token=secret",
    });
    const reset = vi.fn();
    const tree = SuperAdminRouteError({ error: failure, reset });
    let retry: (() => void) | undefined;
    walk(tree, (element) => {
      if (textOf(element) === "Retry") {
        retry = (element.props as { onClick?: () => void }).onClick;
      }
    });
    retry?.();
    expect(reset).toHaveBeenCalledTimes(1);

    const html = renderToStaticMarkup(tree);
    expect(html).toContain("This Super Admin page could not be loaded.");
    expect(html).toContain('href="/super-admin/dashboard"');
    expect(html).toContain("Back to dashboard");
    expect(html).not.toContain(secret);
    expect(html).not.toContain("3236140412");
    expect(html).not.toContain("token=secret");
    expect(html).not.toContain("<table");
    expect(html).not.toContain("No records");
    expect(read("src/app/(protected)/super-admin/error.tsx")).toContain("SuperAdminRouteError");
    expect(read("src/components/super-admin/super-admin-route-error.tsx")).not.toContain("console.");
  });
});
