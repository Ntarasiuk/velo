import { ShieldCheck, ShieldAlert, ShieldX, ShieldQuestion } from "lucide-react";
import type { AuthResult } from "@/services/gmail/authParser";
import { Tooltip } from "@/components/ui/Tooltip";

interface AuthBadgeProps {
  authResults: string | null;
}

export function AuthBadge({ authResults }: AuthBadgeProps) {
  if (!authResults) return null;

  let parsed: AuthResult;
  try {
    parsed = JSON.parse(authResults) as AuthResult;
  } catch {
    return null;
  }

  const { aggregate, spf, dkim, dmarc } = parsed;

  const tooltipLines = [
    `SPF: ${spf.result}${spf.detail ? ` (${spf.detail})` : ""}`,
    `DKIM: ${dkim.result}${dkim.detail ? ` (${dkim.detail})` : ""}`,
    `DMARC: ${dmarc.result}${dmarc.detail ? ` (${dmarc.detail})` : ""}`,
  ].join("\n");

  const iconProps = { size: 13, className: "shrink-0" };

  let icon: React.ReactNode;
  let colorClass: string;
  let label: string;

  switch (aggregate) {
    case "pass":
      icon = <ShieldCheck {...iconProps} />;
      colorClass = "text-success";
      label = "Authentication passed";
      break;
    case "warning":
      icon = <ShieldAlert {...iconProps} />;
      colorClass = "text-warning";
      label = "Authentication warning";
      break;
    case "fail":
      icon = <ShieldX {...iconProps} />;
      colorClass = "text-danger";
      label = "Authentication failed";
      break;
    default:
      icon = <ShieldQuestion {...iconProps} />;
      colorClass = "text-text-tertiary";
      label = "Authentication unknown";
      break;
  }

  return (
    <Tooltip content={<span className="whitespace-pre">{tooltipLines}</span>} side="top" type="description">
      <span className={`inline-flex items-center ${colorClass}`} aria-label={label} role="img">
        {icon}
      </span>
    </Tooltip>
  );
}
