/**
 * Bounded Users-directory filters for campus, module, and role.
 *
 * Each atomic branch is a 1:1 relationship (one active campus grant, one
 * student profile, one module-access row, one platform role code, one
 * admissions membership, or one module-role row for a single module).
 * Unions are counted with inclusion-exclusion and paged from an ordered
 * prefix. No database migration is required.
 *
 * Two different campus ids on the same relationship are empty: a user has
 * one ACTIVE campus grant and one student profile.
 */

export type DirectoryRelationClause =
  | { kind: "module"; module: string }
  | { kind: "campus-staff"; campusId: string }
  | { kind: "campus-student"; campusId: string }
  | { kind: "platform-role"; code: string }
  | { kind: "admissions-role"; code: string }
  | { kind: "module-role"; module: string; code: string };

export type SignedDirectoryQuery = {
  sign: 1 | -1;
  clauses: DirectoryRelationClause[];
};

export type DirectoryFilterPlan = {
  /** Disjoint-or members. A user matches the filter by matching any branch. */
  branches: DirectoryRelationClause[][];
  /** Exact-count terms. Each term is an intersection, not a page of rows. */
  counts: SignedDirectoryQuery[];
};

/** Head-count ceiling for one selected campus plus one role across OS modules. */
export const DIRECTORY_FILTER_QUERY_CAP = 96;

export type DirectoryClauseFilter = {
  column: string;
  value: string;
};

type ClauseMember = DirectoryRelationClause[];

function text(value: string | null | undefined) {
  return value?.trim() ?? "";
}

export function directoryCampusIds(selected: string | null, campusFilter: string | undefined): string[] {
  const ids: string[] = [];
  if (selected) ids.push(selected);
  const extra = text(campusFilter);
  if (extra && extra !== "ALL" && !ids.includes(extra)) ids.push(extra);
  return ids;
}

export function directoryClauseKey(clause: DirectoryRelationClause): string {
  switch (clause.kind) {
    case "module":
      return `module:${clause.module}`;
    case "campus-staff":
      return `staff:${clause.campusId}`;
    case "campus-student":
      return `student:${clause.campusId}`;
    case "platform-role":
      return `platform:${clause.code}`;
    case "admissions-role":
      return `admissions:${clause.code}`;
    case "module-role":
      return `module-role:${clause.module}:${clause.code}`;
  }
}

export function directoryClauseAlias(index: number): string {
  return `c${index}`;
}

/**
 * Drop duplicate clauses. Return null when the conjunction cannot match,
 * because one active campus grant or one student profile cannot carry two ids.
 */
export function prepareDirectoryClauses(
  clauses: readonly DirectoryRelationClause[],
): DirectoryRelationClause[] | null {
  const prepared: DirectoryRelationClause[] = [];
  const seen = new Set<string>();
  const staffCampus = new Set<string>();
  const studentCampus = new Set<string>();
  for (const clause of clauses) {
    const key = directoryClauseKey(clause);
    if (seen.has(key)) continue;
    seen.add(key);
    if (clause.kind === "campus-staff") staffCampus.add(clause.campusId);
    if (clause.kind === "campus-student") studentCampus.add(clause.campusId);
    prepared.push(clause);
  }
  if (staffCampus.size > 1 || studentCampus.size > 1) return null;
  return prepared;
}

function relationshipEmbed(clause: DirectoryRelationClause, alias: string): string {
  switch (clause.kind) {
    case "module":
      return `${alias}:user_module_access!user_module_access_user_id_fkey!inner(user_id)`;
    case "campus-staff":
      return `${alias}:user_campus_access!user_campus_access_user_id_fkey!inner(user_id)`;
    case "campus-student":
      return `${alias}:student_profiles!student_profiles_user_id_fkey!inner(user_id)`;
    case "platform-role":
      return `${alias}:user_roles!user_roles_user_id_fkey!inner(user_id, roles!inner(code))`;
    case "admissions-role":
      return `${alias}:admissions_staff_memberships!admissions_staff_memberships_user_id_fkey!inner(user_id)`;
    case "module-role":
      return `${alias}:user_module_roles!user_module_roles_user_id_fkey!inner(user_id, modules!inner(code), roles!inner(code))`;
  }
}

export function directoryRelationshipSelect(
  clauses: readonly DirectoryRelationClause[],
  baseColumns: string,
): string {
  if (clauses.length === 0) return baseColumns;
  const embeds = clauses.map((clause, index) => relationshipEmbed(clause, directoryClauseAlias(index)));
  return `${baseColumns}, ${embeds.join(", ")}`;
}

export function directoryClauseFilters(
  clauses: readonly DirectoryRelationClause[],
  institutionId: string,
): DirectoryClauseFilter[] {
  const filters: DirectoryClauseFilter[] = [];
  clauses.forEach((clause, index) => {
    const alias = directoryClauseAlias(index);
    switch (clause.kind) {
      case "module":
        filters.push(
          { column: `${alias}.module`, value: clause.module },
          { column: `${alias}.status`, value: "ACTIVE" },
          { column: `${alias}.institution_id`, value: institutionId },
        );
        break;
      case "campus-staff":
        filters.push(
          { column: `${alias}.campus_id`, value: clause.campusId },
          { column: `${alias}.status`, value: "ACTIVE" },
          { column: `${alias}.institution_id`, value: institutionId },
        );
        break;
      case "campus-student":
        filters.push(
          { column: `${alias}.current_campus_id`, value: clause.campusId },
          { column: `${alias}.institution_id`, value: institutionId },
        );
        break;
      case "platform-role":
        filters.push(
          { column: `${alias}.status`, value: "ACTIVE" },
          { column: `${alias}.roles.code`, value: clause.code },
        );
        break;
      case "admissions-role":
        filters.push(
          { column: `${alias}.institution_id`, value: institutionId },
          { column: `${alias}.status`, value: "ACTIVE" },
          { column: `${alias}.role_code`, value: clause.code },
        );
        break;
      case "module-role":
        filters.push(
          { column: `${alias}.institution_id`, value: institutionId },
          { column: `${alias}.status`, value: "ACTIVE" },
          { column: `${alias}.modules.code`, value: clause.module },
          { column: `${alias}.roles.code`, value: clause.code },
        );
        break;
      default: {
        const unreachable: never = clause;
        return unreachable;
      }
    }
  });
  return filters;
}

function moduleClause(moduleCode: string): DirectoryRelationClause | null {
  const code = text(moduleCode);
  if (!code || code === "ALL") return null;
  return { kind: "module", module: code };
}

function campusGroup(campusId: string): ClauseMember[] {
  return [[{ kind: "campus-staff", campusId }], [{ kind: "campus-student", campusId }]];
}

function roleGroup(role: string, moduleCodes: readonly string[]): ClauseMember[] {
  return [
    [{ kind: "platform-role", code: role }],
    [{ kind: "admissions-role", code: role }],
    ...moduleCodes.map((moduleCode) => [{ kind: "module-role" as const, module: moduleCode, code: role }]),
  ];
}

function nonEmptySubsets<T>(items: readonly T[]): T[][] {
  const subsets: T[][] = [];
  const count = items.length;
  for (let mask = 1; mask < 1 << count; mask += 1) {
    const subset: T[] = [];
    for (let bit = 0; bit < count; bit += 1) {
      if (mask & (1 << bit)) subset.push(items[bit]);
    }
    subsets.push(subset);
  }
  return subsets;
}

function inclusionSign(size: number): 1 | -1 {
  return size % 2 === 1 ? 1 : -1;
}

function signedCounts(groups: ClauseMember[][], base: DirectoryRelationClause[]): SignedDirectoryQuery[] {
  if (groups.length === 0) return [{ sign: 1, clauses: base }];
  const [group, ...rest] = groups;
  const queries: SignedDirectoryQuery[] = [];
  for (const subset of nonEmptySubsets(group)) {
    const subsetSign = inclusionSign(subset.length);
    const withSubset = [...base, ...subset.flat()];
    for (const nested of signedCounts(rest, withSubset)) {
      const sign = (subsetSign * nested.sign) as 1 | -1;
      queries.push({ sign, clauses: nested.clauses });
    }
  }
  return queries;
}

function cartesian(groups: ClauseMember[][]): ClauseMember[] {
  let current: ClauseMember[] = [[]];
  for (const group of groups) {
    current = current.flatMap((acc) => group.map((member) => [...acc, ...member]));
  }
  return current;
}

function acceptClauses(clauses: readonly DirectoryRelationClause[]): DirectoryRelationClause[] | null {
  return prepareDirectoryClauses(clauses);
}

export function planDirectoryFilter(input: {
  campusIds: readonly string[];
  module: string;
  role: string;
  moduleCodes: readonly string[];
}): DirectoryFilterPlan {
  const extra = moduleClause(input.module);
  const role = text(input.role);
  const campusIds = input.campusIds
    .map((campusId) => campusId.trim())
    .filter((campusId, index, all) => campusId && campusId !== "ALL" && all.indexOf(campusId) === index);
  const groups: ClauseMember[][] = campusIds.map((campusId) => campusGroup(campusId));
  if (role && role !== "ALL") groups.push(roleGroup(role, input.moduleCodes));

  const base = extra ? [extra] : [];
  const branches: DirectoryRelationClause[][] = [];
  for (const member of cartesian(groups)) {
    const prepared = acceptClauses(extra ? [...member, extra] : member);
    if (prepared) branches.push(prepared);
  }

  const counts: SignedDirectoryQuery[] = [];
  for (const query of signedCounts(groups, base)) {
    const prepared = acceptClauses(query.clauses);
    if (!prepared) continue;
    counts.push({ sign: query.sign, clauses: prepared });
  }
  return { branches, counts };
}

function preferRow<T extends { id: string }>(
  left: T,
  right: T,
  compare: (left: T, right: T) => number,
): number {
  const primary = compare(left, right);
  if (primary !== 0) return primary;
  if (left.id === right.id) return 0;
  return left.id < right.id ? -1 : 1;
}

/**
 * First `limit` distinct rows in comparator order. Each group must already
 * be sorted by the same comparator. Overlapping ids are emitted once.
 */
export function mergeOrderedDirectoryRows<T extends { id: string }>(
  groups: readonly (readonly T[])[],
  compare: (left: T, right: T) => number,
  limit: number,
): T[] {
  if (limit <= 0) return [];
  const pointers = groups.map(() => 0);
  const seen = new Set<string>();
  const merged: T[] = [];
  while (merged.length < limit) {
    let bestIndex = -1;
    let best: T | null = null;
    const heads: Array<{ row: T; next: number } | null> = groups.map((group, index) => {
      let pointer = pointers[index] ?? 0;
      while (pointer < group.length && seen.has(group[pointer].id)) pointer += 1;
      pointers[index] = pointer;
      const row = group[pointer];
      return row ? { row, next: pointer + 1 } : null;
    });
    for (let index = 0; index < heads.length; index += 1) {
      const head = heads[index];
      if (!head) continue;
      if (!best || preferRow(head.row, best, compare) < 0) {
        best = head.row;
        bestIndex = index;
      }
    }
    const chosen = bestIndex >= 0 ? heads[bestIndex] : null;
    if (!chosen || !best) break;
    pointers[bestIndex] = chosen.next;
    seen.add(best.id);
    merged.push(best);
  }
  return merged;
}
