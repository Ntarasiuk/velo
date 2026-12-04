import type { AgentTool } from "./tools";

/**
 * Dev builds only: drive the app's own UI from the agent bridge, so a change
 * can be checked in the running app without taking the pointer. No script
 * evaluation — a fixed set of operations on elements found by accessible name.
 */

const CLICKABLE = "button, [role=button], [role=tab], [role=switch], [role=checkbox], [role=option], [role=menuitem], a, summary";

function nameOf(el: Element): string {
  // Icon buttons are named by their tooltip through aria-labelledby.
  const labelledBy = el.getAttribute("aria-labelledby");
  const fromIds = labelledBy
    ? labelledBy.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? "").join(" ")
    : "";
  const raw = el.getAttribute("aria-label") || fromIds || (el as HTMLElement).innerText || el.textContent || "";
  return raw.replace(/\s+/g, " ").trim();
}

function scope(within: unknown): ParentNode {
  if (typeof within === "string" && within) {
    const root = document.querySelector(within);
    if (!root) throw new Error(`Nothing matches ${within}`);
    return root;
  }
  return document;
}

function find(root: ParentNode, selector: string, name: string): HTMLElement {
  const all = [...root.querySelectorAll<HTMLElement>(selector)];
  const wanted = name.toLowerCase();
  const el =
    all.find((e) => nameOf(e).toLowerCase() === wanted) ??
    all.find((e) => nameOf(e).toLowerCase().startsWith(wanted)) ??
    all.find((e) => nameOf(e).toLowerCase().includes(wanted));
  if (!el) throw new Error(`No element named "${name}"`);
  return el;
}

// Recent console errors, so a failed interaction can be explained.
const errors: string[] = [];
const originalError = console.error.bind(console);
console.error = (...args: unknown[]) => {
  errors.push(args.map((a) => (a instanceof Error ? `${a.message}\n${a.stack ?? ""}` : String(a))).join(" ").slice(0, 600));
  if (errors.length > 20) errors.shift();
  originalError(...args);
};
window.addEventListener("error", (e) => errors.push(`uncaught: ${e.message}`));

const settle = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const devUiTool: AgentTool = {
  name: "dev_ui",
  description:
    "Dev builds only. Drive the app UI: op=read (visible text and control names, optionally within a CSS selector), click (a control by name), fill (an input by label or placeholder, optional enter), select_email_text (select the first words of the open message), path (current route).",
  inputSchema: {
    type: "object",
    properties: {
      op: { type: "string", enum: ["read", "click", "fill", "select_email_text", "path", "errors", "html", "email_selection", "drag", "type", "key"] },
      name: { type: "string", description: "Accessible name or visible text of the control" },
      value: { type: "string" },
      enter: { type: "boolean" },
      within: { type: "string", description: "CSS selector to search inside" },
      selector: { type: "string", description: "click: a CSS selector instead of a name; drag: the element to drag" },
      to: { type: "string", description: "drag: CSS selector of the drop target" },
      waitMs: { type: "number" },
    },
    required: ["op"],
  },
  run: async (args) => {
    const op = args["op"];
    const name = typeof args["name"] === "string" ? args["name"] : "";
    const root = scope(args["within"]);
    const wait = typeof args["waitMs"] === "number" ? args["waitMs"] : 400;

    if (op === "errors") return { errors: errors.splice(0) };
    if (op === "html") return { html: (root instanceof Document ? document.body : (root as HTMLElement)).outerHTML.slice(0, 3000) };
    if (op === "path") return { path: window.location.pathname + window.location.search };

    if (op === "click") {
      const selector = typeof args["selector"] === "string" ? args["selector"] : "";
      const el = selector ? document.querySelector<HTMLElement>(selector) : find(root, CLICKABLE, name);
      if (!el) throw new Error(`Nothing matches ${selector}`);
      el.click();
      await settle(wait);
      return { clicked: nameOf(el).slice(0, 120), path: window.location.pathname };
    }

    if (op === "fill") {
      const inputs = [...root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")];
      const wanted = name.toLowerCase();
      const el = name
        ? inputs.find((i) => `${i.getAttribute("aria-label") ?? ""} ${i.placeholder}`.toLowerCase().includes(wanted))
        : inputs[inputs.length - 1];
      if (!el) throw new Error(`No input named "${name}"`);
      // React tracks the value through the native setter.
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, String(args["value"] ?? ""));
      el.dispatchEvent(new Event("input", { bubbles: true }));
      if (args["enter"]) {
        await settle(50);
        el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      }
      await settle(wait);
      return { filled: el.getAttribute("aria-label") ?? el.placeholder };
    }

    if (op === "key") {
      // Press a key on the focused element (or the page): { key, meta?, ctrl?, shift?, alt? }.
      const key = String(args["key"] ?? "");
      const target = (document.activeElement as HTMLElement | null) ?? document.body;
      const init: KeyboardEventInit = {
        key,
        code: key.length === 1 ? `Key${key.toUpperCase()}` : key,
        metaKey: !!args["meta"], ctrlKey: !!args["ctrl"], shiftKey: !!args["shift"], altKey: !!args["alt"],
        bubbles: true, cancelable: true,
      };
      target.dispatchEvent(new KeyboardEvent("keydown", init));
      target.dispatchEvent(new KeyboardEvent("keyup", init));
      await settle(wait);
      return { pressed: key, path: window.location.hash };
    }
    if (op === "type") {
      // Rich-text editors are contenteditable, not inputs.
      const editors = [...root.querySelectorAll<HTMLElement>("[contenteditable=true]")];
      const el = editors[editors.length - 1];
      if (!el) throw new Error("No editor");
      el.focus();
      document.execCommand("insertText", false, String(args["value"] ?? ""));
      await settle(wait);
      return { typed: el.innerText.slice(0, 80) };
    }
    if (op === "drag") {
      // HTML5 drag and drop between two elements, as the workflow board uses.
      const from = document.querySelector<HTMLElement>(String(args["selector"] ?? ""));
      const to = document.querySelector<HTMLElement>(String(args["to"] ?? ""));
      if (!from || !to) throw new Error("drag needs selector and to that both match");
      const dataTransfer = new DataTransfer();
      const fire = (el: HTMLElement, type: string) =>
        el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
      fire(from, "dragstart");
      fire(to, "dragover");
      fire(to, "drop");
      fire(from, "dragend");
      await settle(wait);
      return { dragged: true };
    }
    if (op === "email_selection") {
      const frames = [...document.querySelectorAll<HTMLIFrameElement>('iframe[title="Email content"]')];
      return { frames: frames.length, selections: frames.map((f) => f.contentDocument?.getSelection()?.toString() ?? null) };
    }
    if (op === "select_email_text") {
      const frame = document.querySelector<HTMLIFrameElement>('iframe[title="Email content"]');
      const doc = frame?.contentDocument;
      if (!doc?.body) throw new Error("No open message");
      const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
      const selection = doc.getSelection()!;
      // Hidden preheader text selects as nothing: take the first text that is actually shown.
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!(node.textContent ?? "").trim() || node.parentElement?.closest("style, script, title")) continue;
        const range = doc.createRange();
        range.setStart(node, 0);
        range.setEnd(node, Math.min(60, node.textContent!.length));
        selection.removeAllRanges();
        selection.addRange(range);
        if (selection.toString().trim()) break;
      }
      if (!selection.toString().trim()) throw new Error("Message has no selectable text");
      doc.dispatchEvent(new Event("selectionchange"));
      await settle(wait);
      return { selected: selection.toString() };
    }

    // read
    const container = root instanceof Document ? document.body : (root as HTMLElement);
    const controls = [...container.querySelectorAll<HTMLElement>(CLICKABLE)]
      .filter((e) => e.offsetParent !== null)
      .map((e) => nameOf(e).slice(0, 90))
      .filter(Boolean);
    return {
      path: window.location.pathname,
      text: (container.innerText ?? "").replace(/\n{2,}/g, "\n").slice(0, 2500),
      controls: [...new Set(controls)].slice(0, 120),
    };
  },
};
