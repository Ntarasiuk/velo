import { ShieldX, X } from "lucide-react";
import type { AuthResult } from "@/services/gmail/authParser";
import { IconButton } from "@/components/ui/IconButton";

interface AuthWarningBannerProps {
  authResults: string | null;
  senderAddress: string | null;
  onDismiss: () => void;
}

export function AuthWarningBanner({ authResults, senderAddress, onDismiss }: AuthWarningBannerProps) {
  if (!authResults) return null;

  let parsed: AuthResult;
  try {
    parsed = JSON.parse(authResults) as AuthResult;
  } catch {
    return null;
  }

  if (parsed.aggregate !== "fail") return null;

  const sender = senderAddress ?? "this sender";

  return (
    <div className="bg-danger/10 border border-danger/20 rounded-lg p-3 mb-3 flex items-start gap-2">
      <ShieldX size={16} className="text-danger shrink-0 mt-0.5" />
      <div className="flex-1 min-w-0">
        <p className="text-sm text-danger font-medium">
          Authentication failed
        </p>
        <p className="text-xs text-text-secondary mt-0.5">
          This message from {sender} failed email authentication checks (SPF/DKIM/DMARC).
          Be cautious with any links or attachments.
        </p>
      </div>
      <IconButton
        label="Dismiss warning"
        size="xs"
        icon={<X />}
        onClick={onDismiss}
        className="-m-1 hover:bg-danger/10!"
      />
    </div>
  );
}
