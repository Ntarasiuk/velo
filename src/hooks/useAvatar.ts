import { useEffect, useState } from "react";
import { getAvatar, getCachedAvatar, subscribeAvatar } from "@/services/contacts/avatarService";

/**
 * Avatar image (data URL) for a sender address, or null while unknown / when
 * none exists. Resolves once per address per session and is shared between
 * all components showing the same sender.
 */
export function useAvatar(email: string | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(() => getCachedAvatar(email) ?? null);

  useEffect(() => {
    if (!email) {
      setUrl(null);
      return;
    }
    const cached = getCachedAvatar(email);
    setUrl(cached ?? null);
    if (cached !== undefined) return;
    const unsubscribe = subscribeAvatar(email, setUrl);
    void getAvatar(email);
    return unsubscribe;
  }, [email]);

  return url;
}
