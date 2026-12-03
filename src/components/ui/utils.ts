import type { KeyboardEvent } from "react";

export function cx(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(" ");
}

/**
 * The app's single-key shortcuts listen on window. Popups handle their keys on their own
 * content, so stopping the bubble there keeps "e" or Enter in a menu from archiving a thread.
 * Tab is left alone because focus trapping listens above the content.
 */
export function isolatePopupKeys(event: KeyboardEvent) {
  if (event.key !== "Tab") event.stopPropagation();
}

/** Dialogs render into body, like the old portal, so a parent's `space-y-*` can't shift them. */
export function dialogContainer(): HTMLElement | null {
  return typeof document === "undefined" ? null : document.body;
}

/** A part's props with `className` narrowed to a string, so wrappers can merge their own classes. */
export type WithClassName<P> = Omit<P, "className"> & { className?: string };

export function toText(value: string | number | readonly string[] | undefined): string | undefined {
  if (value === undefined) return undefined;
  return Array.isArray(value) ? value.join(",") : String(value);
}
