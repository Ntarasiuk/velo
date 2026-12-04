/**
 * Splits the earlier messages a reply quotes from what the sender wrote,
 * so the quoted history can be hidden behind a toggle.
 */

const QUOTE_SELECTORS = [
  ".gmail_quote_container",
  ".gmail_quote",
  "blockquote[type=cite]",
  ".yahoo_quoted",
  ".protonmail_quote",
  "#mail-editor-reference-message-container",
  "#divRplyFwdMsg",
  "#appendonsend",
].join(",");

const ATTRIBUTION = /^\s*(On\b[\s\S]{0,300}\bwrote:|-{2,}\s*Original Message\s*-{2,})\s*$/i;
const FORWARDED = /Forwarded message|Begin forwarded message/i;

export interface QuoteSplit {
  /** The message without the quoted history. */
  body: string;
  /** True when there was history to hide. */
  hasQuote: boolean;
}

const NONE = (body: string): QuoteSplit => ({ body, hasQuote: false });

function hasContent(el: Element): boolean {
  return (el.textContent ?? "").trim().length > 0 || el.querySelector("img") !== null;
}

/** HTML: drop the first quote block and everything after it. */
export function splitQuotedHtml(html: string): QuoteSplit {
  if (!/gmail_quote|blockquote|yahoo_quoted|protonmail_quote|reference-message|divRplyFwdMsg|appendonsend/i.test(html)) {
    return NONE(html);
  }
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const quote = doc.body.querySelector(QUOTE_SELECTORS);
  if (!quote || FORWARDED.test(quote.textContent ?? "")) return NONE(html);

  // Remove the quote and every node after it, at each level up to <body>.
  let node: Element | null = quote;
  while (node && node !== doc.body) {
    while (node.nextSibling) node.nextSibling.remove();
    const parent: Element | null = node.parentElement;
    if (node === quote) {
      // An "On … wrote:" line just before the quote goes with it.
      const prev = node.previousElementSibling;
      if (prev && ATTRIBUTION.test(prev.textContent ?? "")) prev.remove();
      node.remove();
    }
    node = parent;
  }
  if (!hasContent(doc.body)) return NONE(html);
  return { body: doc.body.innerHTML, hasQuote: true };
}

/** Plain text: cut at the "On … wrote:" line or the trailing run of "> " lines. */
export function splitQuotedText(text: string): QuoteSplit {
  const lines = text.split(/\r?\n/);
  let cut = -1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const joined = `${line} ${lines[i + 1] ?? ""}`;
    if (ATTRIBUTION.test(line) || (/^\s*On\b/.test(line) && ATTRIBUTION.test(joined) && /^\s*>/.test(lines[i + 2] ?? ""))) {
      cut = i;
      break;
    }
    if (/^\s*>/.test(line) && lines.slice(i).every((l) => /^\s*(>|$)/.test(l))) {
      cut = i;
      break;
    }
  }
  if (cut <= 0) return NONE(text);
  const rest = lines.slice(cut).join("\n");
  if (FORWARDED.test(rest)) return NONE(text);
  const body = lines.slice(0, cut).join("\n").trimEnd();
  return body.trim() ? { body, hasQuote: true } : NONE(text);
}
