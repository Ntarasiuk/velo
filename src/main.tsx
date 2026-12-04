import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "@tanstack/react-router";
import { QueryClientProvider } from "@tanstack/react-query";
import { router } from "./router";
import ThreadWindow from "./ThreadWindow";
import ComposerWindow from "./ComposerWindow";
import { ShortcutsProvider } from "./components/shortcuts/ShortcutsProvider";
import { queryClient } from "./services/query/queryClient";
import { installQueryInvalidation } from "./services/query/invalidation";
import { installThreadViewFeed } from "./services/threads/threadCollections";
import "./styles/globals.css";

const params = new URLSearchParams(window.location.search);
const isThreadWindow = params.has("thread") && params.has("account");
const isComposerWindow = params.has("compose");

// Sync and extras events invalidate queries; list results flow into the thread collections.
installQueryInvalidation(queryClient);
installThreadViewFeed(queryClient);

function Root() {
  if (isThreadWindow) return <ThreadWindow />;
  if (isComposerWindow) return <ComposerWindow />;
  return <RouterProvider router={router} />;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ShortcutsProvider>
        <Root />
      </ShortcutsProvider>
    </QueryClientProvider>
  </StrictMode>,
);
