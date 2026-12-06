import { ShieldAlert } from "lucide-react";
import type { MessageScanResult } from "@/utils/phishingDetector";
import { Button } from "@/components/ui/Button";

interface PhishingBannerProps {
  scanResult: MessageScanResult;
  onTrustSender: () => void;
}

export function PhishingBanner({ scanResult, onTrustSender }: PhishingBannerProps) {
  const isHigh = scanResult.maxRiskScore >= 60;

  const bgClass = isHigh ? "bg-danger/[0.06]" : "bg-warning/[0.07]";
  const iconClass = isHigh ? "text-danger" : "text-warning";

  return (
    <div className={`mx-8 my-2 px-3 py-2.5 rounded-lg ${bgClass} flex items-center gap-2.5`}>
      <ShieldAlert size={14} className={`shrink-0 ${iconClass}`} />
      <div className="flex-1 min-w-0">
        <p className="text-[12px] font-medium text-text-primary">
          {isHigh ? "High risk" : "Suspicious"} links detected
        </p>
        <p className="text-[12px] leading-[1.45] text-text-secondary mt-0.5">
          {scanResult.suspiciousLinkCount === 1
            ? "1 suspicious link found"
            : `${scanResult.suspiciousLinkCount} suspicious links found`}
          {" "}in this message. Be cautious before clicking any links.
        </p>
      </div>
      <Button size="xs" variant="secondary" onClick={onTrustSender} className="px-2.5! text-[12px]!">
        Trust this sender
      </Button>
    </div>
  );
}
