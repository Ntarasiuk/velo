import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchWithTimeout } from "./fetchWithTimeout";

function hangingFetch() {
  return vi.fn((_url: string, init: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init.signal?.addEventListener("abort", () => reject(init.signal?.reason));
    }),
  );
}

describe("fetchWithTimeout", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("rejects a request that never answers", async () => {
    vi.stubGlobal("fetch", hangingFetch());
    await expect(fetchWithTimeout("https://x", {}, 20)).rejects.toBeDefined();
  });

  it("still honours the caller's abort signal", async () => {
    vi.stubGlobal("fetch", hangingFetch());
    const ac = new AbortController();
    const p = fetchWithTimeout("https://x", { signal: ac.signal }, 60_000);
    ac.abort(new Error("stop"));
    await expect(p).rejects.toThrow("stop");
  });

  it("passes the response through", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("ok")));
    const res = await fetchWithTimeout("https://x");
    expect(await res.text()).toBe("ok");
  });
});
