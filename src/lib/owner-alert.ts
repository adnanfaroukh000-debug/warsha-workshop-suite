type OwnerEvent = "runtime" | "cash" | "variance";

export function notifyPreviewOwner(kind: OwnerEvent) {
  if (
    import.meta.env.MODE !== "warsha-isolated" ||
    typeof window === "undefined"
  )
    return;
  void fetch("/practice/site-event", {
    method: "POST",
    body: new URLSearchParams({ kind }),
    keepalive: true,
  }).catch(() => {
    // The independent availability monitor also runs while the preview is offline.
  });
}
