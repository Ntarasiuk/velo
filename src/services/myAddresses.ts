import { getDb } from "@/services/db/connection";
import { useAccountStore } from "@/stores/accountStore";

let aliases = new Set<string>();

/** Loads send-as aliases; account addresses are read live from the account store. */
export async function loadMyAddresses(): Promise<void> {
  const db = await getDb();
  const rows = await db.select<{ e: string }[]>("SELECT LOWER(email) AS e FROM send_as_aliases");
  aliases = new Set(rows.map((r) => r.e));
}

/** Every address that is you: all accounts and their send-as aliases, lowercased. */
export function myAddresses(): Set<string> {
  const mine = new Set(aliases);
  for (const a of useAccountStore.getState().accounts) if (a.email) mine.add(a.email.toLowerCase());
  return mine;
}

let watching = false;

/** Loads aliases now and again after each sync (an account or alias added later counts too). */
export function startMyAddresses(): void {
  void loadMyAddresses().catch(() => {});
  if (watching) return;
  watching = true;
  window.addEventListener("velo-sync-done", () => void loadMyAddresses().catch(() => {}));
}
