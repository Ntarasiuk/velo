import { useState, useEffect, type ReactNode } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Minus, Square, X, Copy } from "lucide-react";
import { Button as UiButton } from "@ui-sdk/react/button";
import { Tooltip } from "../ui/Tooltip";

const isMac = navigator.userAgent.includes("Macintosh");

// Full-height window controls don't fit the shared Button sizes, so they reset ui-sdk's default button look here.
function WindowButton({
  label,
  onClick,
  danger = false,
  children,
}: {
  label: string;
  onClick: () => void;
  danger?: boolean;
  children: ReactNode;
}) {
  return (
    <Tooltip content={label} type="label">
      <UiButton
        onClick={onClick}
        className={`h-full px-3.5 flex items-center justify-center rounded-none border-0 bg-transparent text-text-secondary transition-colors ${
          danger ? "hover:bg-danger hover:text-white" : "hover:bg-bg-hover hover:text-text-primary"
        }`}
      >
        {children}
      </UiButton>
    </Tooltip>
  );
}

export function TitleBar() {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    const appWindow = getCurrentWindow();
    appWindow.isMaximized().then(setMaximized);

    // Listen for resize events to track maximize state
    let unlisten: (() => void) | undefined;
    appWindow.onResized(() => {
      appWindow.isMaximized().then(setMaximized);
    }).then((fn) => { unlisten = fn; });

    return () => { unlisten?.(); };
  }, []);

  const handleMinimize = () => getCurrentWindow().minimize();
  const handleMaximize = () => getCurrentWindow().toggleMaximize();
  const handleClose = () => getCurrentWindow().close();

  return (
    <div
      data-tauri-drag-region
      className="flex items-center justify-between h-9 bg-[var(--color-bg-app)] border-b border-border-secondary select-none shrink-0"
    >
      {/* App title — left side (macOS keeps ~80px clear for the overlay traffic lights) */}
      <div data-tauri-drag-region className={`flex items-center gap-2 ${isMac ? "pl-20" : "pl-4"}`}>
        <span data-tauri-drag-region className="text-[13px] font-semibold text-text-tertiary">
          Velo
        </span>
      </div>

      {/* Window controls — right side (hidden on macOS, uses native traffic lights) */}
      {!isMac && (
        <div className="flex items-center h-full">
          <WindowButton label="Minimize" onClick={handleMinimize}>
            <Minus className="size-3.5" />
          </WindowButton>
          <WindowButton label={maximized ? "Restore" : "Maximize"} onClick={handleMaximize}>
            {maximized ? <Copy className="size-3" /> : <Square className="size-3" />}
          </WindowButton>
          <WindowButton label="Close" onClick={handleClose} danger>
            <X className="size-3.5" />
          </WindowButton>
        </div>
      )}
    </div>
  );
}
