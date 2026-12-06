import { type KeyboardEvent, type ReactNode, useCallback } from "react";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@ui-sdk/react/alert-dialog";
import { buttonVariants } from "./Button";
import { cx, dialogContainer, isolatePopupKeys } from "./utils";

interface ConfirmDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string | ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "primary" | "danger";
  loading?: boolean;
  /** Shown to a person before an agent may confirm, like "Deletes the label from every thread". */
  agentConfirm?: string;
}

const ANSWER =
  "inline-flex h-7 min-w-18 items-center justify-center rounded-md border-0 px-3 text-[13px] font-medium transition-[background-color,filter] duration-150 ease-out data-disabled:opacity-40";

export function ConfirmDialog({
  isOpen,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  variant = "primary",
  loading = false,
  agentConfirm,
}: ConfirmDialogProps) {
  const handleOpenChange = useCallback(
    (open: boolean, details: { reason: string; returnValue?: unknown }) => {
      // Confirming reports through onConfirm only; the caller decides when to close.
      if (open || details.returnValue === "confirm" || details.reason === "action") return;
      onClose();
    },
    [onClose],
  );

  const handleKeyDown = (e: KeyboardEvent) => {
    isolatePopupKeys(e);
    if (e.key === "Enter" && !loading) {
      e.preventDefault();
      onConfirm();
    }
  };

  return (
    <AlertDialog open={isOpen} onOpenChange={handleOpenChange} container={dialogContainer()}>
      <AlertDialogBackdrop className="fixed inset-0 bg-black/10 dark:bg-black/30 backdrop-blur-none glass-backdrop" />
      <AlertDialogContent
        className="w-80 max-w-[calc(100vw-2rem)] p-5 gap-0 bg-bg-primary border-0 rounded-2xl shadow-[var(--glass-shadow-elevated)] glass-modal"
        initialFocus="[data-confirm]"
        onKeyDown={handleKeyDown}
      >
        <AlertDialogTitle className="m-0 mb-1.5 text-[15px] font-semibold tracking-[-0.01em] text-text-primary">{title}</AlertDialogTitle>
        <AlertDialogDescription render={<div />} className="m-0 mb-5 text-[13px] leading-[1.45] text-text-secondary">
          {message}
        </AlertDialogDescription>
        <div className="flex justify-end gap-2">
          <AlertDialogClose
            className={cx(ANSWER, buttonVariants.secondary)}
            disabled={loading}
          >
            {cancelLabel}
          </AlertDialogClose>
          <AlertDialogClose
            value="confirm"
            data-confirm=""
            data-agent-confirm={agentConfirm ?? title}
            className={cx(ANSWER, buttonVariants[variant === "danger" ? "danger" : "primary"])}
            disabled={loading}
            action={onConfirm}
          >
            {loading ? "..." : confirmLabel}
          </AlertDialogClose>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
