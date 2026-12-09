/**
 * Invisible characters marketing mail pads its preview text with (combining
 * grapheme joiner, zero-width spaces and joiners, soft hyphen, braille blank,
 * Hangul filler) so clients show no body text after it.
 */
const INVISIBLE = /[­͏ᅟᅠ឴឵᠎​-‏⁠-⁤⠀ㅤ﻿ﾠ]/g;

/** A preview line without padding characters, with whitespace collapsed. */
export function cleanSnippet(text: string): string {
  return text.replace(INVISIBLE, "").replace(/\s+/g, " ").trim();
}
