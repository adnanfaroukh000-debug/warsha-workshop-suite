import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  // One client per request: a module-level QueryClient leaks cached data between SSR requests.
  // Structured authorization/identity denials are final: never retry them (retries would keep cached finance data visible).
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: (count, error) => {
          const code = (error as { code?: string } | null)?.code;
          return (
            code !== "FORBIDDEN" && code !== "NOT_AUTHENTICATED" && count < 3
          );
        },
      },
    },
  });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    // Lets Query own freshness; set caching defaults on the QueryClient, not the router.
    defaultPreloadStaleTime: 0,
  });

  return router;
};
