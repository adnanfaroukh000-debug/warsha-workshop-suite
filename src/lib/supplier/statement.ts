import { readAccount } from "./api";
import type { LedgerEntry } from "./model";

/** Fetch all entries from one account version or fail without exporting partial data. */
export async function readCompleteStatement(
  company: string,
  signal: AbortSignal,
) {
  const account = await readAccount(company, null, signal);
  const entries: LedgerEntry[] = [];
  const ids = new Set<string>();
  let page = account;
  let expectedOrdinal = account.version;

  for (;;) {
    signal.throwIfAborted();
    if (
      !page.initialized ||
      page.version !== account.version ||
      page.balance_piastres !== account.balance_piastres ||
      page.opening_date !== account.opening_date ||
      page.entries.length === 0
    ) {
      throw new Error("Could not read a consistent Jotun statement.");
    }
    for (const entry of page.entries) {
      if (entry.ordinal !== expectedOrdinal || ids.has(entry.id))
        throw new Error("Incomplete Jotun statement.");
      entries.push(entry);
      ids.add(entry.id);
      expectedOrdinal--;
    }
    if (!page.has_more) break;
    if (expectedOrdinal < 1) throw new Error("Invalid Jotun statement cursor.");
    page = await readAccount(company, expectedOrdinal + 1, signal);
  }
  if (expectedOrdinal !== 0) throw new Error("Incomplete Jotun statement.");
  return { account, entries };
}
