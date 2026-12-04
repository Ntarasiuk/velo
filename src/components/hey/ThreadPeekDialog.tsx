import { Modal } from "../ui/Modal";
import { ThreadView } from "../email/ThreadView";
import { useThreadPeekStore } from "@/stores/threadPeekStore";
import { threadTitle } from "@/utils/threadTitle";

/** Shows the thread opened with `peekThread`. Mounted once in App. */
export function ThreadPeekDialog() {
  const thread = useThreadPeekStore((s) => s.thread);
  const close = useThreadPeekStore((s) => s.close);
  if (!thread) return null;
  return (
    <Modal isOpen onClose={close} title={threadTitle(thread)} width="w-[min(60rem,92vw)]" panelClassName="h-[85vh] flex flex-col">
      <div className="flex-1 min-h-0 overflow-hidden">
        <ThreadView thread={thread} />
      </div>
    </Modal>
  );
}
