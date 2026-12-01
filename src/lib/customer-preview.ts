export type Contact = { id: string; name: string; role: string; phone: string };
export type FollowUp = {
  id: string;
  created: string;
  note: string;
  assignee: string;
  due: string;
  done: boolean;
};
export type DeliverySite = { id: string; name: string; address: string };
export type Customer = {
  contacts: Contact[];
  followUps: FollowUp[];
  billingAddress: string;
  sites: DeliverySite[];
  id: string;
  revision: number;
  name: string;
  address: string;
  phone: string;
  bank: string;
  file: File | null;
};

export function newCustomer(id: string = crypto.randomUUID()): Customer {
  return {
    id,
    contacts: [],
    followUps: [],
    billingAddress: "",
    sites: [],
    revision: 0,
    name: "",
    address: "",
    phone: "",
    bank: "",
    file: null,
  };
}

async function openDirectory(company: string): Promise<IDBDatabase> {
  if (!company || import.meta.env.MODE !== "warsha-isolated")
    throw new Error("Preview only");
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("warsha-isolated-customers-" + company, 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore("customers", {
        keyPath: "id",
      });
      store.add({ ...newCustomer("jotun"), name: "جوتن", revision: 1 });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function listCustomers(company: string): Promise<Customer[]> {
  const db = await openDirectory(company);
  try {
    return await new Promise<Customer[]>((resolve, reject) => {
      const tx = db.transaction("customers", "readonly");
      const request = tx.objectStore("customers").getAll();
      tx.oncomplete = () =>
        resolve(
          request.result.map((row) => ({ ...newCustomer(row.id), ...row })),
        );
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export function normalizedName(value: string) {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u064b-\u065f\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660))
    .replace(/[\s()+-]+/g, "");
}
function phoneKey(value: string) {
  return normalizedName(value)
    .replace(/[^0-9]/g, "")
    .replace(/^(?:0020|20)(1\d{9})$/, "0$1");
}
function similar(a: string, b: string) {
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length > b.length) return similar(b, a);
  if (a.length < 3) return false;
  if (b.includes(a)) return true;
  if (a.length < 4 || b.length - a.length > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + Number(a.length === b.length)) === b.slice(i + 1);
}
export function duplicateCustomers(draft: Customer, rows: Customer[]) {
  const name = normalizedName(draft.name),
    phone = phoneKey(draft.phone);
  return rows.filter(
    (row) =>
      row.id !== draft.id &&
      (similar(name, normalizedName(row.name)) ||
        (phone.length >= 7 &&
          [row.phone, ...(row.contacts ?? []).map((c) => c.phone)].some(
            (p) => phoneKey(p) === phone,
          ))),
  );
}
export const duplicateKey = (rows: Customer[]) =>
  JSON.stringify(rows.map((r) => [r.id, r.revision]).sort());
export const todayInCairo = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

export async function saveCustomer(
  company: string,
  draft: Customer,
  reviewedDuplicates = "[]",
): Promise<Customer> {
  const name = draft.name.trim();
  if (!name) throw new Error("أدخل اسم العميل.");
  const db = await openDirectory(company);
  try {
    return await new Promise<Customer>((resolve, reject) => {
      const tx = db.transaction("customers", "readwrite");
      const store = tx.objectStore("customers");
      const existing = store.getAll();
      const next = {
        ...draft,
        name,
        address: draft.address.trim(),
        phone: draft.phone.trim(),
        bank: draft.bank.trim(),
        revision: draft.revision + 1,
      };
      let problem = "تعذّر حفظ بيانات العميل في المتصفح.";
      existing.onsuccess = () => {
        const prior = existing.result.find((row) => row.id === draft.id);
        if (
          !draft.revision &&
          duplicateKey(duplicateCustomers(draft, existing.result)) !==
            reviewedDuplicates
        ) {
          problem = "راجع العملاء المتشابهين قبل الحفظ.";
          tx.abort();
        } else if ((prior?.revision ?? 0) !== draft.revision) {
          problem =
            "تغيّرت بيانات العميل. أغلق النموذج وافتحه مرة أخرى لمراجعتها.";
          tx.abort();
        } else {
          store.put(next);
        }
      };
      tx.oncomplete = () => resolve(next);
      tx.onabort = () => reject(new Error(problem));
    });
  } finally {
    db.close();
  }
}

export const customerPanels = {
  profile: "بيانات العميل",
  contacts: "جهات الاتصال",
  followUps: "سجل المتابعات",
  sites: "عناوين الفواتير والتسليم",
} as const;
export type CustomerPanel = keyof typeof customerPanels;
