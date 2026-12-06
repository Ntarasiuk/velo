import { runTriage } from "./triage";

let timer: ReturnType<typeof setTimeout> | null = null;
let started = false;

/** Sorts new mail a few seconds after each sync, and once at start-up. */
export function startTriage(): void {
  if (started) return;
  started = true;
  const soon = (ms: number) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void runTriage();
    }, ms);
  };
  window.addEventListener("velo-sync-done", () => soon(4000));
  soon(15000);
}
