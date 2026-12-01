/** Keep secondary metadata independent from the initial lead-list outcome. */
export function leadDeskBootstrapPlan(input: {
  configured: boolean;
  bootstrapClient: boolean;
  hasRows: boolean;
  loadError?: string;
}) {
  const loadMeta =
    input.configured && (input.bootstrapClient || !input.hasRows);
  return {
    loadMeta,
    // A failed SSR read needs an explicit Retry, not an automatic second scan.
    loadRows: loadMeta && !input.hasRows && !input.loadError,
  };
}
