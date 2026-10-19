import type { OffsiteProviderKind } from "@/lib/disaster-recovery/backup-types";
import type { OffsiteBackupProvider } from "@/server/services/disaster-recovery/providers/types";

export function createNotConfiguredProvider(
  kind: OffsiteProviderKind = "NOT_CONFIGURED",
): OffsiteBackupProvider {
  const message = `Offsite provider ${kind} is not configured. Fail closed.`;
  return {
    kind,
    isConfigured: () => false,
    async uploadEncryptedArtifact() {
      return { code: "NOT_CONFIGURED", provider: kind, message };
    },
    async listArtifacts() {
      return { code: "NOT_CONFIGURED", message };
    },
    async verifyArtifact() {
      return { code: "NOT_CONFIGURED", message };
    },
  };
}
