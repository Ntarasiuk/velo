import { QueryClient } from "@tanstack/react-query";

/**
 * Every query reads the local SQLite store, so there is nothing to retry and
 * no network to refocus on: data goes stale only when sync or an action says
 * so (see invalidation.ts). Unused results stay cached for five minutes, which
 * makes going back to a folder instant.
 */
export function createAppQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        staleTime: 0,
        gcTime: 5 * 60_000,
        // Local reads must run offline too; "online" mode would pause them.
        networkMode: "always",
      },
    },
  });
}

/** The app's one client. Each window (main, thread, composer) gets its own module instance. */
export const queryClient = createAppQueryClient();
