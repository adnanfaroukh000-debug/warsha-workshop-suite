export function shouldBlockLeave(
  s: {
    ready: boolean;
    dirty: boolean;
    pending: boolean;
    allowSameRouteSearch: boolean;
  },
  currentPath: string | undefined,
  nextPath: string | undefined,
): boolean {
  if (!s.ready) return false;
  if (s.pending) return true;
  if (!s.dirty) return false;
  return !(
    s.allowSameRouteSearch &&
    currentPath !== undefined &&
    currentPath === nextPath
  );
}
