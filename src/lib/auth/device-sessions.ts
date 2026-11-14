/**
 * In-memory model of independent device sessions.
 * Used by synthetic tests only. It does not talk to Auth or a database.
 */

export type DeviceSession = {
  deviceId: string;
  signedIn: boolean;
};

export function signInDevice(sessions: readonly DeviceSession[], deviceId: string): DeviceSession[] {
  const rest = sessions.filter((session) => session.deviceId !== deviceId);
  return [...rest, { deviceId, signedIn: true }];
}

/** Ordinary logout. Other device sessions stay signed in. */
export function signOutDevice(sessions: readonly DeviceSession[], deviceId: string): DeviceSession[] {
  return sessions.map((session) =>
    session.deviceId === deviceId ? { ...session, signedIn: false } : session,
  );
}

/** Deliberate security action. Not used for a normal Sign out click. */
export function signOutEveryDevice(sessions: readonly DeviceSession[]): DeviceSession[] {
  return sessions.map((session) => ({ ...session, signedIn: false }));
}

export function signedInDeviceIds(sessions: readonly DeviceSession[]) {
  return sessions.filter((session) => session.signedIn).map((session) => session.deviceId);
}
