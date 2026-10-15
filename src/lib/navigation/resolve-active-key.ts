import type { NavLink } from "@/lib/navigation/types";

export function matchesNavLink(link: NavLink, pathname: string, search: string) {
  const [linkPath, linkQuery = ""] = link.href.split("?");
  const base = linkPath ?? link.href;
  const onPath = pathname === base || pathname.startsWith(`${base}/`);
  if (!onPath) return false;
  if (!linkQuery) return pathname === base || pathname.startsWith(`${base}/`);
  const expected = new URLSearchParams(linkQuery);
  const actual = new URLSearchParams(search);
  for (const [key, value] of expected.entries()) {
    if (actual.get(key) !== value) return false;
  }
  return true;
}

/** Prefer the URL over a layout fallback so nested routes stay on their own item. */
export function resolveActiveKey(
  links: readonly NavLink[],
  current: string,
  pathname: string,
  search: string,
) {
  const queryMatch = links.find(
    (link) => link.href.includes("?") && matchesNavLink(link, pathname, search),
  );
  if (queryMatch) return queryMatch.key;
  const pathMatches = links.filter(
    (link) => !link.href.includes("?") && matchesNavLink(link, pathname, search),
  );
  if (pathMatches.length > 0) {
    pathMatches.sort((a, b) => b.href.length - a.href.length);
    return pathMatches[0]!.key;
  }
  if (links.some((link) => link.key === current)) return current;
  return current;
}
