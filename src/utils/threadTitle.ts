import type { Thread } from "@/stores/threadStore";

/** The title to show for a thread: the user's own if they renamed it, else the subject. */
export const threadTitle = (t: Pick<Thread, "subject" | "subjectOverride">): string =>
  t.subjectOverride || t.subject || "(No subject)";
