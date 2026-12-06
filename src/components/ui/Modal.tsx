import { type MouseEvent, type ReactNode, useCallback } from "react";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
  type DialogInitialFocus,
} from "@ui-sdk/react/dialog";
import { X } from "lucide-react";
import { cx, dialogContainer, isolatePopupKeys } from "./utils";

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Names the dialog. Shown in the default header; with `renderHeader` it becomes the aria-label. */
  title: string;
  children: ReactNode;
  /** Width classes for the panel (default "w-72"). */
  width?: string;
  /** Kept for compatibility. Dialogs open in the browser's top layer, above every z-index. */
  zIndex?: string;
  /** Additional classes on the panel. */
  panelClassName?: string;
  /** Replace the default header entirely. */
  renderHeader?: ReactNode;
  /** Where focus lands on open: a CSS selector, an element, "content" or "none". */
  initialFocus?: DialogInitialFocus;
  /** False keeps Escape and backdrop presses from closing it (the close button still does). */
  dismissible?: boolean;
}

const DEFAULT_INITIAL_FOCUS =
  "[data-autofocus], input:not([type=hidden]):not([disabled]), textarea:not([disabled]), [data-slot=select-trigger]";

function stopContextMenu(event: MouseEvent) {
  event.stopPropagation();
}

export function Modal({
  isOpen,
  onClose,
  title,
  children,
  width = "w-72",
  zIndex = "z-50",
  panelClassName,
  renderHeader,
  initialFocus = DEFAULT_INITIAL_FOCUS,
  dismissible,
}: ModalProps) {
  const handleOpenChange = useCallback(
    (open: boolean) => {
      if (!open) onClose();
    },
    [onClose],
  );

  return (
    <Dialog
      open={isOpen}
      onOpenChange={handleOpenChange}
      container={dialogContainer()}
      dismissible={dismissible}
    >
      <DialogBackdrop className={cx("fixed inset-0 bg-black/10 dark:bg-black/30 backdrop-blur-none glass-backdrop", zIndex)} />
      <DialogContent
        className={cx(
          "max-w-[calc(100vw-2rem)] bg-bg-primary border-0 rounded-2xl shadow-[var(--glass-shadow-elevated)] glass-modal text-[13px] text-text-primary",
          zIndex,
          width,
          panelClassName,
        )}
        aria-label={renderHeader !== undefined ? title : undefined}
        initialFocus={initialFocus}
        onKeyDown={isolatePopupKeys}
        onContextMenu={stopContextMenu}
      >
        {renderHeader !== undefined ? (
          renderHeader
        ) : (
          <div className="pl-5 pr-3 pt-4 pb-1 flex items-center justify-between gap-2 shrink-0">
            <DialogTitle className="m-0 text-[15px] font-semibold tracking-[-0.01em] text-text-primary">{title}</DialogTitle>
            <DialogClose
              aria-label="Close"
              className="size-6 h-6 p-0 border-0 bg-transparent rounded-md text-text-tertiary transition-colors hover:text-text-primary hover:bg-bg-hover"
            >
              <X className="size-3.5" aria-hidden="true" />
            </DialogClose>
          </div>
        )}
        {children}
      </DialogContent>
    </Dialog>
  );
}
