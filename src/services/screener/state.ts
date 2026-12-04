import { getSetting } from "../db/settings";

let enabled: boolean | null = null;

/** Whether the Screener is on. Read once, then cached. */
export async function isScreenerEnabled(): Promise<boolean> {
  if (enabled === null) enabled = (await getSetting("screener_enabled")) === "true";
  return enabled;
}

/** Synchronous view for list queries; false until the setting has been read. */
export const screenerEnabledSync = () => enabled === true;

export function cacheScreenerEnabled(value: boolean): void {
  enabled = value;
}
