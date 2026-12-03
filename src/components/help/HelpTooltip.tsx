import { useState, useCallback } from "react";
import { HelpCircle } from "lucide-react";
import { CONTEXTUAL_TIPS } from "@/constants/helpContent";
import { navigateToHelp } from "@/router/navigate";
import { IconButton } from "@/components/ui/IconButton";
import { Button } from "@/components/ui/Button";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/Popover";

interface HelpTooltipProps {
  contextId: string;
  size?: number;
}

export function HelpTooltip({ contextId, size = 14 }: HelpTooltipProps) {
  const tip = CONTEXTUAL_TIPS[contextId];
  const [open, setOpen] = useState(false);
  const helpTopic = tip?.helpTopic;

  const handleLearnMore = useCallback(() => {
    setOpen(false);
    if (helpTopic) navigateToHelp(helpTopic);
  }, [helpTopic]);

  if (!tip) return null;

  return (
    <Popover open={open} onOpenChange={setOpen} openOnHover delay={0} closeDelay={150}>
      <PopoverTrigger
        render={
          <IconButton
            label={`Help: ${tip.title}`}
            tooltip={false}
            size="xs"
            icon={<HelpCircle style={{ width: size, height: size }} />}
          />
        }
      />
      <PopoverContent side="bottom" className="w-64">
        <PopoverTitle>{tip.title}</PopoverTitle>
        <PopoverDescription className="leading-relaxed">{tip.body}</PopoverDescription>
        <Button variant="ghost" size="xs" className="self-start -ml-2" onClick={handleLearnMore}>
          Learn more
        </Button>
      </PopoverContent>
    </Popover>
  );
}
