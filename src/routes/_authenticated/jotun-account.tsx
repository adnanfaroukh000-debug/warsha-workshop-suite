import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/jotun-account")({
  beforeLoad: () => {
    throw redirect({ to: "/projects/jotun-account", replace: true });
  },
});
