import { useState, useEffect, useMemo } from "react";
import { useComposerStore } from "@/stores/composerStore";
import { useAccountStore } from "@/stores/accountStore";
import {
  getSignaturesForAccount,
  type DbSignature,
} from "@/services/db/signatures";
import { Select } from "@/components/ui/Select";

const NO_SIGNATURE = "__none__";

export function SignatureSelector() {
  const activeAccountId = useAccountStore((s) => s.activeAccountId);
  const isOpen = useComposerStore((s) => s.isOpen);
  const signatureId = useComposerStore((s) => s.signatureId);
  const setSignatureHtml = useComposerStore((s) => s.setSignatureHtml);
  const setSignatureId = useComposerStore((s) => s.setSignatureId);
  const [signatures, setSignatures] = useState<DbSignature[]>([]);

  useEffect(() => {
    if (!isOpen || !activeAccountId) return;
    let cancelled = false;
    getSignaturesForAccount(activeAccountId).then((sigs) => {
      if (!cancelled) setSignatures(sigs);
    });
    return () => { cancelled = true; };
  }, [isOpen, activeAccountId]);

  const options = useMemo(
    () => [
      { value: NO_SIGNATURE, label: "No signature" },
      ...signatures.map((sig) => ({ value: sig.id, label: sig.name })),
    ],
    [signatures],
  );

  if (signatures.length === 0) return null;

  const handleChange = (id: string) => {
    if (id === NO_SIGNATURE) {
      setSignatureId(null);
      setSignatureHtml("");
      return;
    }
    const sig = signatures.find((s) => s.id === id);
    if (sig) {
      setSignatureId(sig.id);
      setSignatureHtml(sig.body_html);
    }
  };

  return (
    <Select
      aria-label="Signature"
      options={options}
      value={signatureId ?? NO_SIGNATURE}
      onValueChange={handleChange}
    />
  );
}
