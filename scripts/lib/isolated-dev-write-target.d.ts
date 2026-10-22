export const PRODUCTION_PROJECT_REF: string;
export const ISOLATED_DEV_PROJECT_REF: string;

export function projectRefsInConnectionTarget(target: string): Set<string>;

export function assertIsolatedDevDatabaseWrite(input: {
  verifiedProjectRef: string;
  targets: string[];
}): void;

export function isolatedDevDatabaseWriteAllowed(targets: string[]): boolean;
