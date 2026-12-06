import { useEffect } from "react";
import {
  Toast,
  ToastAction,
  ToastRegion,
  ToastTitle,
  createToaster,
} from "@ui-sdk/react/toast";
import { useComposerStore } from "@/stores/composerStore";
import { undoPendingSend } from "@/services/composer/pendingSend";

const UNDO_DELAY_SECONDS = 5;
const TOAST_ID = "undo-send";

const undoToaster = createToaster({ duration: Infinity });
const errorToaster = createToaster({ duration: 10000 });

function undoSend() {
  undoPendingSend();
}

export function UndoSendToast() {
  const undoSendVisible = useComposerStore((s) => s.undoSendVisible);

  useEffect(() => {
    if (!undoSendVisible) {
      undoToaster.dismiss(TOAST_ID);
      return;
    }
    undoToaster({
      id: TOAST_ID,
      title: "Sending email...",
      action: { label: "Undo", onAction: undoSend },
      dismissible: false,
    });
  }, [undoSendVisible]);

  useEffect(() => () => undoToaster.dismiss(TOAST_ID), []);

  const sendError = useComposerStore((s) => s.sendError);
  useEffect(() => {
    if (!sendError) return;
    errorToaster({ title: `Couldn't send: ${sendError}. The message is open again.` });
    useComposerStore.getState().setSendError(null);
  }, [sendError]);

  return (
    <>
    <ToastRegion toaster={errorToaster} side="bottom" align="center" className="w-auto">
      {() => (
        <Toast className="px-4 py-2.5 border-0 bg-danger text-white rounded-lg shadow-lg">
          <ToastTitle className="text-sm font-normal text-white" />
        </Toast>
      )}
    </ToastRegion>
    <ToastRegion toaster={undoToaster} side="bottom" align="center" className="w-auto">
      {() => (
        <Toast className="flex-col items-stretch gap-0 p-0 border-0 bg-text-primary text-bg-primary rounded-lg shadow-lg overflow-hidden">
          <div className="px-4 py-2.5 flex items-center gap-3">
            <ToastTitle className="text-sm font-normal text-bg-primary" />
            <ToastAction className="h-auto min-w-0 p-0 border-0 bg-transparent text-sm font-medium text-accent hover:text-accent-hover underline">
              Undo
            </ToastAction>
          </div>
          <div className="h-0.5 bg-white/20">
            <div
              className="h-full bg-accent rounded-full"
              style={{ animation: `countdownBar ${UNDO_DELAY_SECONDS}s linear forwards` }}
            />
          </div>
        </Toast>
      )}
    </ToastRegion>
    </>
  );
}
