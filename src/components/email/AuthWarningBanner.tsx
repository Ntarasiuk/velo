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
    <div className="mb-4 flex items-start gap-2.5 rounded-lg bg-danger/[0.06] px-3 py-2.5">
      <ShieldX size={14} className="text-danger shrink-0 mt-px" />
      <div className="flex-1 min-w-0">
        <p className="text-[12px] font-medium text-text-primary">
          Authentication failed
        </p>
        <p className="text-[12px] leading-[1.45] text-text-secondary mt-0.5">
          This message from {sender} failed email authentication checks (SPF/DKIM/DMARC).
          Be cautious with any links or attachments.
        </p>
      </div>
      <IconButton
        label="Dismiss warning"
        size="xs"
        icon={<X />}
        onClick={onDismiss}
        className="-m-1"
      />
    </div>
  );
}
