import { useEffect } from "react";
import {
  Toast,
  ToastAction,
  ToastClose,
  ToastRegion,
  ToastTitle,
  createToaster,
} from "@ui-sdk/react/toast";
import {
  setUpdateCallback,
  installUpdate,
  getAvailableUpdate,
} from "@/services/updateManager";

const updateToaster = createToaster({ duration: Infinity });
const TOAST_ID = "app-update";

async function install() {
  try {
    await installUpdate();
  } catch (err) {
    console.error("Update install failed:", err);
    throw err;
  }
}

function showUpdate(version: string) {
  updateToaster({
    id: TOAST_ID,
    title: `Velo v${version} is available`,
    action: { label: "Update Now", onAction: install },
    cancel: { label: "Later" },
  });
}

const ANSWER = "h-auto border-0 bg-transparent p-0 text-[13px] transition-colors";

export function UpdateToast() {
  useEffect(() => {
    const existing = getAvailableUpdate();
    if (existing) showUpdate(existing.version);

    setUpdateCallback((update) => showUpdate(update.version));
    return () => {
      setUpdateCallback(null);
      updateToaster.dismiss(TOAST_ID);
    };
  }, []);

  return (
    <ToastRegion toaster={updateToaster} side="bottom" align="end" className="max-w-xs">
      {(item) => (
        <Toast className="glass-panel flex-col items-start gap-2 rounded-xl border-0 px-4 py-3 backdrop-blur-xl shadow-[var(--glass-shadow-elevated)]">
          <ToastTitle className="text-[13px] font-semibold text-text-primary" />
          <div className="flex items-center gap-2">
            <ToastClose
              className={`${ANSWER} text-text-secondary hover:text-text-primary data-disabled:opacity-50`}
            >
              {item.cancel?.label}
            </ToastClose>
            <ToastAction className={`${ANSWER} font-medium text-accent hover:text-accent-hover`}>
              {(state) => (state.pending ? "Updating..." : "Update Now")}
            </ToastAction>
          </div>
        </Toast>
      )}
    </ToastRegion>
  );
}
