globalThis.fetch = async function forbidNetwork() {
  console.error("NETWORK_FORBIDDEN");
  process.exit(97);
};
