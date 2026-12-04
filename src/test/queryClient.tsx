import type { ReactNode } from "react";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { createAppQueryClient } from "@/services/query/queryClient";

/** A fresh client per test, with the app's defaults (no retries, no refocus refetch). */
export function createTestQueryClient(): QueryClient {
  return createAppQueryClient();
}

export function withQueryClient(ui: ReactNode, client: QueryClient = createTestQueryClient()) {
  return <QueryClientProvider client={client}>{ui}</QueryClientProvider>;
}
