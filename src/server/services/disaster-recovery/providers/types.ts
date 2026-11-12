import type { OffsiteProviderKind } from "@/lib/disaster-recovery/backup-types";

export type OffsiteUploadResult =
  | {
      code: "OK";
      provider: OffsiteProviderKind;
      remotePath: string;
      bytes: number;
      sha256: string;
    }
  | {
      code: "NOT_CONFIGURED";
      provider: OffsiteProviderKind;
      message: string;
    }
  | {
      code: "FAILED";
      provider: OffsiteProviderKind;
      message: string;
    };

export type OffsiteInventoryItem = {
  remotePath: string;
  bytes: number;
  sha256: string | null;
  modifiedAt: string | null;
};

export interface OffsiteBackupProvider {
  readonly kind: OffsiteProviderKind;
  isConfigured(): boolean;
  uploadEncryptedArtifact(input: {
    jobId: string;
    artifactName: string;
    encryptedBytes: Buffer;
    sha256: string;
  }): Promise<OffsiteUploadResult>;
  /**
   * Optional disk-backed upload path for large streaming artifacts.
   * Providers that omit this fall back to loading bytes into memory.
   */
  uploadEncryptedArtifactFromFile?(input: {
    jobId: string;
    artifactName: string;
    encryptedPath: string;
    sha256: string;
  }): Promise<OffsiteUploadResult>;
  listArtifacts(prefix: string): Promise<
    | { code: "OK"; items: OffsiteInventoryItem[] }
    | { code: "NOT_CONFIGURED"; message: string }
  >;
  verifyArtifact(input: {
    remotePath: string;
    expectedSha256: string;
  }): Promise<{ code: "OK" | "MISMATCH" | "NOT_FOUND" | "NOT_CONFIGURED"; message?: string }>;
}
