export type Shift = {
  start: string;
  end?: string;
  changes?: {
    at: string;
    actor: string;
    reason: string;
    before: string;
    beforeEnd?: string;
    after: string;
    afterEnd?: string;
  }[];
};
export type EmployeeFile = {
  id: string;
  file: File;
  category?: string;
  expires?: string;
};
export type EmployeeRecord = {
  revision: number;
  name?: string;
  code?: string;
  employeeCodeKey?: string[];
  title?: string;
  amount?: number;
  bonuses?: { id: string; date: string; reason: string; amount: number }[];
  files?: EmployeeFile[];
  shifts?: Shift[];
};

export function bonusTotal(record: EmployeeRecord) {
  const total = (record.bonuses ?? []).reduce(
    (sum, item) => sum + BigInt(item.amount),
    BigInt(record.amount ?? 0),
  );
  if (total > BigInt(Number.MAX_SAFE_INTEGER))
    throw new RangeError("Bonus total exceeds the supported range");
  return Number(total);
}

export async function readEmployeeRows(
  keys: string[][],
): Promise<EmployeeRecord[]> {
  if (import.meta.env.MODE !== "warsha-isolated")
    throw new Error("Preview only");
  const db = await openRecords();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("records", "readonly");
      const requests = keys.map((key) => tx.objectStore("records").get(key));
      tx.oncomplete = () =>
        resolve(requests.map((request) => request.result ?? { revision: 0 }));
      tx.onabort = () => reject(tx.error);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

function openRecords(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("warsha-isolated-team", 2);
    request.onupgradeneeded = () => {
      const store = request.result.objectStoreNames.contains("records")
        ? request.transaction!.objectStore("records")
        : request.result.createObjectStore("records");
      store.createIndex("employee-code", "employeeCodeKey", { unique: true });
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

export async function employeeRecord(
  key: string[],
  change?: { previous: number; next: EmployeeRecord },
): Promise<EmployeeRecord> {
  if (import.meta.env.MODE !== "warsha-isolated")
    throw new Error("Preview only");
  const db = await openRecords();
  try {
    return await new Promise<EmployeeRecord>((resolve, reject) => {
      const tx = db.transaction("records", change ? "readwrite" : "readonly");
      const store = tx.objectStore("records");
      let record: EmployeeRecord = { revision: 0 };
      const request = store.get(key);
      request.onsuccess = () => {
        record = request.result ?? record;
        if (change) {
          if (record.revision !== change.previous) {
            tx.abort();
            return;
          }
          record = { ...change.next, revision: record.revision + 1 };
          if (key[2] === "job" && record.code)
            record.employeeCodeKey = [key[0]!, record.code.toUpperCase()];
          store.put(record, key);
        }
      };
      tx.oncomplete = () => resolve(record);
      tx.onabort = () => reject(tx.error ?? new Error("Concurrent update"));
    });
  } finally {
    db.close();
  }
}

export function employeeCode(id: string) {
  return "W-" + id;
}

const formatter = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Africa/Cairo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
export function cairoMinute(iso: string) {
  return formatter.format(new Date(iso)).replace(" ", "T");
}
