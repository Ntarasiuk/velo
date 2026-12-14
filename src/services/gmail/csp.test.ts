import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { BATCH_ENDPOINT } from "./batch";

// Release builds enforce this CSP and dev builds don't, so a missing host only breaks the installed app.
const conf = JSON.parse(readFileSync(resolve(process.cwd(), "src-tauri/tauri.conf.json"), "utf8"));
const connectSrc: string[] = (conf.app.security.csp as string)
  .split(";")
  .map((d) => d.trim().split(/\s+/))
  .find((d) => d[0] === "connect-src")!
  .slice(1);

describe("release CSP", () => {
  it.each([
    BATCH_ENDPOINT,
    "https://www.googleapis.com/gmail/v1",
    "https://oauth2.googleapis.com/token",
    "https://pubsub.googleapis.com/v1",
    "https://people.googleapis.com/v1",
  ])("allows %s", (url) => {
    expect(connectSrc).toContain(new URL(url).origin);
  });
});
