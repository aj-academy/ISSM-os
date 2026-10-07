import {
  getIntegrationHubProvider,
  INTEGRATION_HUB_PROVIDERS,
  type IntegrationHubProviderDefinition,
  type IntegrationHubProviderKey,
} from "@/lib/admissions/integration-hub-catalog";

export function providerKeyToSlug(key: IntegrationHubProviderKey | string): string {
  return String(key).toLowerCase().replaceAll("_", "-");
}

export function slugToProviderKey(slug: string): IntegrationHubProviderKey | null {
  const normalized = slug.trim().toLowerCase().replaceAll("-", "_").toUpperCase();
  const match = INTEGRATION_HUB_PROVIDERS.find(
    (p) => p.key === normalized || providerKeyToSlug(p.key) === slug.trim().toLowerCase(),
  );
  return match?.key ?? null;
}

export function resolveProviderFromSlug(
  slug: string,
): IntegrationHubProviderDefinition | undefined {
  const key = slugToProviderKey(slug);
  return key ? getIntegrationHubProvider(key) : undefined;
}
