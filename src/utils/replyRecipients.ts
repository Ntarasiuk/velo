/** The fields of a message that decide who a reply goes to. */
export interface ReplySource {
  from_address: string | null;
  reply_to: string | null;
  to_addresses: string | null;
  cc_addresses: string | null;
}

/** Splits an address header on commas outside quotes and angle brackets. */
export function splitAddresses(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  let angle = 0;
  for (const ch of raw) {
    if (ch === '"') quoted = !quoted;
    else if (ch === "<" && !quoted) angle++;
    else if (ch === ">" && !quoted && angle > 0) angle--;
    if ((ch === "," || ch === ";") && !quoted && angle === 0) {
      if (cur.trim()) out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** The bare address in `Name <a@b>`, `<a@b>` or `a@b`, lowercased; null when there is none. */
export function emailOf(entry: string): string | null {
  const inAngle = entry.match(/<([^>]+)>/);
  const candidate = (inAngle ? inAngle[1]! : entry).trim().replace(/^mailto:/i, "");
  return candidate.includes("@") ? candidate.toLowerCase() : null;
}

function addresses(raw: string | null | undefined): string[] {
  return splitAddresses(raw).map(emailOf).filter((e): e is string => e !== null);
}

/**
 * Who a reply goes to. Your own addresses (every account and alias) are never included.
 * Replying to a message you sent goes to the people you sent it to, as Gmail does.
 */
export function replyRecipients(msg: ReplySource, mine: ReadonlySet<string>, all: boolean): { to: string[]; cc: string[] } {
  const isMine = (e: string) => mine.has(e);
  const sender = addresses(msg.from_address)[0] ?? null;
  const fromMe = sender !== null && isMine(sender);
  const replyTo = addresses(msg.reply_to);

  const to: string[] = [];
  const seen = new Set<string>();
  const add = (list: string[], e: string) => {
    if (isMine(e) || seen.has(e)) return;
    seen.add(e);
    list.push(e);
  };

  if (fromMe) {
    for (const e of addresses(msg.to_addresses)) add(to, e);
  } else {
    for (const e of replyTo.length > 0 ? replyTo : sender ? [sender] : []) add(to, e);
    if (all) for (const e of addresses(msg.to_addresses)) add(to, e);
  }
  // Nobody left (a note to yourself, or no sender): reply to the original address rather than to no one.
  if (to.length === 0) {
    const fallback = fromMe ? (addresses(msg.to_addresses)[0] ?? sender) : (replyTo[0] ?? sender ?? addresses(msg.to_addresses)[0]);
    if (fallback) {
      seen.add(fallback);
      to.push(fallback);
    }
  }
  if (!all) return { to: fromMe ? to : to.slice(0, Math.max(1, replyTo.length)), cc: [] };

  const cc: string[] = [];
  for (const e of addresses(msg.cc_addresses)) add(cc, e);
  return { to, cc };
}
