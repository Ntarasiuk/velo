import { useEffect, useState } from "react";
import { Select, type SelectOption } from "../ui/Select";
import { Switch } from "../ui/Switch";
import { Button } from "../ui/Button";
import { getSenderRule, setSenderRule, type SenderDestination } from "@/services/db/senderRules";
import { screenIn, screenOut, setSenderDestination } from "@/services/screener/screener";
import { EXTRAS_CHANGED } from "@/services/threadExtrasActions";

const DESTINATIONS: SelectOption<SenderDestination>[] = [
  { value: "Primary", label: "Inbox" },
  { value: "Newsletters", label: "The Feed" },
  { value: "Updates", label: "Paper Trail" },
];

/** Where one sender's mail goes, whether it is bundled, and the Screener decision. */
export function SenderDelivery({ email }: { email: string }) {
  const [destination, setDestination] = useState<SenderDestination>("Primary");
  const [bundle, setBundle] = useState(false);
  const [screenedOut, setScreenedOut] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getSenderRule(email).then((rule) => {
      if (cancelled) return;
      setDestination(rule?.destination ?? "Primary");
      setBundle(rule?.bundle === 1);
      setScreenedOut(rule?.decision === "out");
    }).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [email]);

  return (
    <div className="space-y-2 rounded-lg border border-border-primary bg-bg-secondary p-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="text-text-secondary">Delivering to</span>
        <Select
          aria-label="Deliver this sender's mail to"
          options={DESTINATIONS}
          value={destination}
          onValueChange={(value: SenderDestination) => {
            setDestination(value);
            // "Primary" is stored, not cleared, so mail routed elsewhere before comes back to the inbox.
            void setSenderDestination(email, value);
          }}
        />
      </div>
      <Switch
        size="sm"
        label="Bundle into one row"
        checked={bundle}
        onCheckedChange={async (on) => {
          setBundle(on);
          await setSenderRule(email, { bundle: on ? 1 : 0 });
          window.dispatchEvent(new Event(EXTRAS_CHANGED));
        }}
      />
      <Button
        variant="secondary"
        size="xs"
        onClick={async () => {
          setScreenedOut(!screenedOut);
          await (screenedOut ? screenIn(email) : screenOut(email));
        }}
      >
        {screenedOut ? "Screened out — let back in" : "Screen out this sender"}
      </Button>
    </div>
  );
}
