export const PWA_SKIP_WAITING_MESSAGE = { type: "SKIP_WAITING" } as const;

export function shouldShowUpdateReady(input: {
  hasController: boolean;
  hasWaitingWorker: boolean;
  userRequestedUpdate: boolean;
}): boolean {
  return input.hasController && input.hasWaitingWorker && !input.userRequestedUpdate;
}

/** Reload only after the person chooses Update ready. The first install must not reload. */
export function shouldReloadForControllerChange(userRequestedUpdate: boolean): boolean {
  return userRequestedUpdate;
}
