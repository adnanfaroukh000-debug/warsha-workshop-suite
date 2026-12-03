// This isolated preview keeps fictional invitations and prices in the browser tab. It uses no network backend.
import { MAX_LIST_PRICE, type PriceOverride } from "@/lib/price-list-prices";
import { DEMO_SELLING_PIASTRES } from "@/lib/fictional-selling-prices";
import { PRICE_LIST } from "@/lib/price-list";
import type { PriceEvent } from "@/lib/piece-cost-api";
import { COST_UNITS } from "@/lib/costing";
import type { CostMaterial } from "@/lib/piece-cost-api";
import { todayCairo } from "@/lib/format";
import {
  changeOperations,
  readOperations,
  header,
  postCash,
  type Movement,
} from "@/lib/workshop-operations";
import {
  isIsoDate,
  MAX_AMOUNT,
  MAX_BALANCE,
  type LedgerEntry,
} from "@/lib/supplier/model";

const companyId = "11111111-1111-4111-8111-111111111111";
export { companyId as previewCompanyId };
const roles = [
  "owner",
  "admin",
  "manager",
  "accountant",
  "auditor",
  "viewer",
  "warehouse",
  "factory",
  "guest",
  "signedout",
];
const requested =
  typeof window === "undefined"
    ? null
    : new URLSearchParams(location.search).get("demoRole");
if (
  typeof window !== "undefined" &&
  new URLSearchParams(location.search).get("demoJotun") === "sample"
)
  sessionStorage.setItem("warsha:sample-jotun", "1");
const sampleJotun =
  typeof window !== "undefined" &&
  sessionStorage.getItem("warsha:sample-jotun") === "1";
if (requested && roles.includes(requested))
  sessionStorage.setItem("warsha-demo-role", requested);
let role =
  typeof window === "undefined"
    ? "owner"
    : (sessionStorage.getItem("warsha-demo-role") ?? "owner");
const fixedFixtureId = "22222222-2222-4222-8222-222222222222";
const emailKey = "warsha-preview-email";
const inviteKey = "warsha-preview-invitations";
if (requested && roles.includes(requested)) sessionStorage.removeItem(emailKey);

type PreviewInvitation = {
  id: string;
  email: string;
  role: string;
  status: "pending" | "accepted";
  created_at?: string;
  invited_by?: string;
  digest?: string;
  confirmed?: boolean;
};
function readInvitations(): PreviewInvitation[] {
  if (typeof window === "undefined") return [];
  return JSON.parse(
    sessionStorage.getItem(inviteKey) ?? "[]",
  ) as PreviewInvitation[];
}
function saveInvitation(invitation: PreviewInvitation) {
  const roster = readInvitations().filter(
    (entry) => entry.id !== invitation.id,
  );
  sessionStorage.setItem(inviteKey, JSON.stringify([...roster, invitation]));
}
const startingEmail =
  typeof window === "undefined" ? null : sessionStorage.getItem(emailKey);
const user = {
  id:
    readInvitations().find((invitation) => invitation.email === startingEmail)
      ?.id ?? fixedFixtureId,
  email: startingEmail ?? role + "@fixture.invalid",
};
const localAddress = (email: string) => email.trim().toLowerCase();
const invitationFor = (email: string) =>
  readInvitations().find((invite) => invite.email === localAddress(email));
async function fixtureDigest(email: string, password: string) {
  const buffer = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(email + "|" + password),
  );
  return Array.from(new Uint8Array(buffer), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}
export function confirmPreviewEmail(email: string) {
  const invite = invitationFor(email);
  if (!invite?.digest) return false;
  saveInvitation({ ...invite, confirmed: true });
  return true;
}
const company = {
  company_id: companyId,
  company_name: "مكتبي التجريبي",
  is_demo: false,
  role,
  effective_role: role,
  preview_role: null,
  membership_revision: "fixture-1",
};
let signedIn = role !== "signedout";
let readable = true;
type AuthCallback = (
  event: string,
  session: { user: typeof user } | null,
) => void;
const listeners = new Set<AuthCallback>();
const blocked = { message: "هذه العملية خارج نطاق المعاينة التجريبية." };
const priceStorageKey = "warsha-preview-saved-prices";
const customPieceKey = 27;
const customPieceName = "وحدة عرض تجريبية";
const mockPriceDate = "2026-11-23T08:00:00.000Z";
const mockDeclaredCost = {
  company_id: companyId,
  item_key: customPieceKey,
  version: 1,
  cost_piastres: 12550,
  filename: "fixture.pdf",
  source_page: 1,
  created_at: mockPriceDate,
};
const mockPrice = (
  item_key: number,
  price_piastres: number,
  version: number,
): PriceOverride => ({
  company_id: companyId,
  item_key,
  price_piastres,
  version,
  updated_at: mockPriceDate,
  updated_by: fixedFixtureId,
});
const initialPrices = [
  ...DEMO_SELLING_PIASTRES.map((price, index) =>
    index === 0 ? mockPrice(1, 125550, 1) : mockPrice(index + 1, price, 0),
  ),
  mockPrice(customPieceKey, 21001, 1),
];
const initialPriceEvents: PriceEvent[] = [
  {
    id: 1,
    company_id: companyId,
    kind: "selling",
    entity_key: "1",
    previous_piastres: DEMO_SELLING_PIASTRES[0],
    new_piastres: 125550,
    direction: "increase",
    created_at: mockPriceDate,
  },
];
type PreviewPricing = { rows: PriceOverride[]; events: PriceEvent[] };

function previewPricing(): PreviewPricing {
  const saved =
    typeof window === "undefined"
      ? null
      : sessionStorage.getItem(priceStorageKey);
  const raw = saved
    ? (JSON.parse(saved) as PreviewPricing | PriceOverride[])
    : initialPrices;
  const base = Array.isArray(raw)
    ? { rows: raw, events: initialPriceEvents }
    : raw;
  const material: PriceEvent[] =
    typeof window === "undefined"
      ? []
      : readOperations(companyId).events.flatMap((e) =>
          e.priceEventId &&
          e.material &&
          e.previous !== undefined &&
          e.amount !== undefined
            ? [
                {
                  id: e.priceEventId,
                  company_id: companyId,
                  kind: "material",
                  entity_key: e.material,
                  previous_piastres: e.previous,
                  new_piastres: e.amount,
                  direction: e.amount > e.previous ? "increase" : "decrease",
                  created_at: e.at,
                },
              ]
            : [],
        );
  return {
    rows: base.rows,
    events: [
      ...base.events.filter((e) => e.kind !== "material"),
      ...material,
    ].sort((a, b) => b.id - a.id),
  };
}

const financeRole = () => role === "owner" || role === "accountant";
const pieceName = (key: number) =>
  key === customPieceKey ? customPieceName : PRICE_LIST[key - 1]?.name;

function priceResponse(
  name: string,
  params?: Record<string, unknown>,
): FixtureResult {
  if (params?.["_company"] !== companyId || !financeRole()) {
    return {
      data: null,
      error: { message: "السعر غير متاح لهذا الحساب", hint: "FORBIDDEN" },
    };
  }
  const { rows, events } = previewPricing();
  if (name === "list_price_list_prices") return { data: rows, error: null };
  if (name === "list_cost_price_events") return { data: events, error: null };

  const price = params["_price"];
  const current = rows.find((row) => row.item_key === params["_item_key"]);
  if (
    !current ||
    typeof price !== "number" ||
    !Number.isSafeInteger(price) ||
    price < 0 ||
    price > MAX_LIST_PRICE
  ) {
    return {
      data: null,
      error: { message: "بيانات السعر غير صالحة", hint: "INVALID_INPUT" },
    };
  }
  if (current.version !== params["_expected_version"]) {
    return {
      data: null,
      error: { message: "تغيّر إصدار السعر", hint: "CONFLICT" },
    };
  }
  const updated: PriceOverride = {
    ...current,
    price_piastres: price,
    version: current.version + 1,
    updated_at: new Date().toISOString(),
    updated_by: user.id,
  };
  const nextEvents: PriceEvent[] =
    current.price_piastres === price
      ? events
      : [
          {
            id: (events[0]?.id ?? 0) + 1,
            company_id: companyId,
            kind: "selling",
            entity_key: String(updated.item_key),
            previous_piastres: current.price_piastres,
            new_piastres: price,
            direction: price > current.price_piastres ? "increase" : "decrease",
            created_at: updated.updated_at,
          },
          ...events,
        ];
  sessionStorage.setItem(
    priceStorageKey,
    JSON.stringify({
      rows: rows.map((row) =>
        row.item_key === updated.item_key ? updated : row,
      ),
      events: nextEvents.filter((e) => e.kind !== "material"),
    }),
  );
  return { data: updated, error: null };
}

export function setPreviewReadAllowed(allowed: boolean) {
  readable = allowed;
}

function fixtureRead(name: string, params?: Record<string, unknown>): unknown {
  const now = new Date().toISOString();
  if (name === "bootstrap_session") {
    const invite = invitationFor(user.email);
    if (invite?.confirmed && invite.status === "pending")
      saveInvitation({ ...invite, status: "accepted" });
    return {
      email_verified: true,
      email: user.email,
      memberships:
        role === "guest" ? [] : [{ ...company, role, effective_role: role }],
    };
  }
  if (name === "revoke_invitation" && role === "owner") {
    const invitations = readInvitations();
    const remaining = invitations.filter(
      (entry) =>
        entry.id !== params?.["_invitation"] || entry.status !== "pending",
    );
    if (remaining.length === invitations.length) return undefined;
    sessionStorage.setItem(inviteKey, JSON.stringify(remaining));
    return null;
  }
  if (params?.["_company"] !== companyId) return undefined;
  if (name === "membership_heartbeat")
    return {
      ...company,
      role,
      effective_role: role,
      user_id: user.id,
      server_time: now,
    };
  if (
    (name === "list_price_notifications" ||
      name === "mark_price_notifications_read") &&
    financeRole()
  ) {
    const { events } = previewPricing();
    const latest = events[0]?.id ?? 0;
    const key = `warsha-preview-price-cursor:${user.email}`;
    const cursor = Number(sessionStorage.getItem(key) ?? 0);
    if (name === "mark_price_notifications_read") {
      const acknowledged = Math.max(
        cursor,
        Math.min(Number(params["_latest_observed_id"]), latest),
      );
      if (!Number.isSafeInteger(acknowledged)) return undefined;
      sessionStorage.setItem(key, String(acknowledged));
      return { company_id: companyId, user_id: user.id, cursor: acknowledged };
    }
    return {
      company_id: companyId,
      user_id: user.id,
      cursor,
      latest_observed_id: latest,
      unread_count: events.filter((event) => event.id > cursor).length,
      items: events.slice(0, 20).map((event) => ({
        ...event,
        material_name:
          event.kind === "material"
            ? (readOperations(companyId).materials.find(
                (m) => m.id === event.entity_key,
              )?.name ?? null)
            : null,
        piece_name: pieceName(Number(event.entity_key)),
      })),
    };
  }
  if (
    ["list_project_scope", "list_projects", "get_project_revision"].includes(
      name,
    ) &&
    !financeRole() &&
    role !== "manager"
  )
    return undefined;
  if (name === "list_project_scope" || name === "list_projects") {
    const beforeAt = params["_before_at"],
      beforeId = params["_before_id"],
      limit = params["_limit"] ?? 50;
    if (
      typeof limit !== "number" ||
      (beforeAt != null && typeof beforeAt !== "string") ||
      (beforeId != null && typeof beforeId !== "string")
    )
      return undefined;
    return Array.from(projectHeads().values())
      .filter(
        (p) =>
          name === "list_projects" || p.parent_project_id === params["_parent"],
      )
      .filter(
        (p) =>
          !beforeAt ||
          p.created_at < beforeAt ||
          (p.created_at === beforeAt &&
            typeof beforeId === "string" &&
            p.project_id < beforeId),
      )
      .sort(
        (a, b) =>
          b.created_at.localeCompare(a.created_at) ||
          b.project_id.localeCompare(a.project_id),
      )
      .slice(0, limit)
      .map((p) => ({
        ...p,
        id: p.project_id,
        updated_at: p.created_at,
        line_count: p.lines.length,
      }));
  }
  if (name === "get_project_revision") {
    if (typeof params["_project"] !== "string") return undefined;
    const head = projectHeads().get(params["_project"]);
    if (!head) return null;
    const revisions = [
      ...projects,
      ...projectReceipts().map((r) => r.revision),
    ].filter((r) => r.project_id === head.project_id);
    const rev =
      params["_version"] == null
        ? head
        : revisions.find((r) => r.version === params["_version"]);
    const history = revisions
      .map(({ version, created_at, name }) => ({ version, created_at, name }))
      .sort((a, b) => b.version - a.version);
    return rev && { ...rev, head_version: head.version, history };
  }
  if (name === "supplier_account" && financeRole()) {
    const before = params["_before"] ?? null;
    return before === null || typeof before === "number"
      ? previewJotunStatement(before, Number(params["_limit"]), now)
      : undefined;
  }
  if (name === "list_pdf_piece_catalog" && financeRole())
    return {
      company_id: companyId,
      pieces: [
        {
          company_id: companyId,
          item_key: customPieceKey,
          name: customPieceName,
        },
      ],
      declared: [mockDeclaredCost],
      batches: [],
    };
  if (name === "piece_cost_report" && financeRole()) {
    const key = Number(params["_item_key"]);
    const item = pieceName(key);
    const selling = previewPricing().rows.find((row) => row.item_key === key);
    if (!item || !selling) return undefined;
    return {
      company_id: companyId,
      item_key: key,
      name: item,
      observed_at: now,
      selling_piastres: selling.price_piastres,
      selling_version: selling.version,
      selling_basis: selling.version ? "override" : "fictional_default",
      selling_updated_at: selling.version ? selling.updated_at : null,
      recipe: null,
      declared:
        key === customPieceKey
          ? { ...mockDeclaredCost, imported_at: mockDeclaredCost.created_at }
          : null,
    };
  }
  if (name === "list_piece_costs") return [];
  if (name === "list_cost_materials" && financeRole())
    return readOperations(companyId).materials;
  if (name === "owner_team_activity" && role === "owner")
    return {
      observed_at: now,
      members: [
        {
          id: user.id,
          user_id: user.id,
          email: "owner@fixture.invalid",
          role: "owner",
          active: true,
          protected_owner: true,
          created_at: now,
          updated_at: now,
          last_seen_at: now,
          latest_action: null,
        },
        {
          id: companyId,
          user_id: companyId,
          email: "viewer@fixture.invalid",
          role: "viewer",
          active: true,
          protected_owner: false,
          created_at: now,
          updated_at: now,
          last_seen_at: null,
          latest_action: null,
        },
        ...readInvitations()
          .filter((entry) => entry.status === "accepted")
          .map((entry) => ({
            id: entry.id,
            user_id: entry.id,
            email: entry.email,
            role: entry.role,
            active: true,
            protected_owner: false,
            created_at: entry.created_at ?? now,
            updated_at: now,
            last_seen_at: null,
            latest_action: null,
          })),
      ],
    };
  if (name === "admin_team_roster" && role === "admin")
    return {
      company_id: companyId,
      members: [
        { id: user.id, email: user.email, role: "admin", active: true },
        {
          id: companyId,
          email: "viewer@fixture.invalid",
          role: "viewer",
          active: true,
        },
        ...readInvitations()
          .filter((entry) => entry.status === "accepted")
          .map((entry) => ({
            id: entry.id,
            email: entry.email,
            role: entry.role,
            active: true,
          })),
      ],
    };
  if (name === "auditor_activity" && role === "auditor")
    return [
      {
        id: 1,
        company_id: companyId,
        actor_email: "owner@fixture.invalid",
        action: "invitation.created",
        entity: "invitation",
        created_at: now,
      },
    ];
  if (name === "invite_member") {
    const allowed =
      role === "owner"
        ? roles.filter(
            (value) => !["owner", "guest", "signedout"].includes(value),
          )
        : role === "admin"
          ? ["auditor", "viewer", "warehouse", "factory"]
          : [];
    if (
      typeof params["_email"] !== "string" ||
      typeof params["_role"] !== "string"
    )
      return undefined;
    const email = localAddress(params["_email"]);
    if (
      !allowed.includes(params["_role"]) ||
      !/^[^@\s]+@fixture\.invalid$/.test(email) ||
      invitationFor(email)
    )
      return undefined;
    const invite: PreviewInvitation = {
      id: crypto.randomUUID(),
      email,
      role: params["_role"],
      status: "pending",
      created_at: now,
      invited_by: user.id,
    };
    saveInvitation(invite);
    return invite.id;
  }
  return undefined;
}

const parent = "44444444-4444-4444-8444-444444444444";
const child = "55555555-5555-4555-8555-555555555555";
const other = "66666666-6666-4666-8666-666666666666";
const fingerprint = "a".repeat(64);

function previewJotunStatement(
  before: number | null,
  limit: number,
  now: string,
) {
  const account = {
    company_id: companyId,
    supplier_key: "jotun",
    observed_at: now,
    today: todayCairo(),
  };
  const local =
    typeof window === "undefined"
      ? []
      : readOperations(companyId).events.filter(
          (e) => e.ledger && e.vendor === "jotun",
        );
  if (!sampleJotun && !local.length)
    return {
      ...account,
      initialized: false,
      balance_piastres: null,
      version: 0,
      entries: [],
      opening_date: null,
      has_more: false,
    };

  const date = "2026-11-19";
  let balance = 0;
  const entries = Array.from(
    { length: sampleJotun ? 52 : 0 },
    (_, index): LedgerEntry & { company_id: string; supplier_key: string } => {
      const ordinal = index + 1;
      const documentDate = ordinal <= 2 ? date : "2026-11-20";
      const delta = index === 0 ? 80000 : ordinal % 2 === 0 ? 5000 : -3000;
      balance += delta;
      return {
        company_id: companyId,
        supplier_key: "jotun",
        id: `sample-jotun-${ordinal}`,
        ordinal,
        kind: index === 0 ? "opening" : delta > 0 ? "invoice" : "payment",
        reference: `DEMO-${String(ordinal).padStart(3, "0")}`,
        document_date: documentDate,
        amount_piastres: Math.abs(delta),
        delta_piastres: delta,
        balance_after_piastres: balance,
        note: null,
        reverses_id: null,
        reversed_by: null,
        project_id: null,
        created_at: `${documentDate}T08:00:00Z`,
      };
    },
  );
  for (const e of local) {
    const delta = e.delta ?? 0;
    balance += delta;
    if (e.reverses) {
      const old = entries.find((row) => row.id === e.reverses);
      if (old) old.reversed_by = e.id;
    }
    entries.push({
      company_id: companyId,
      supplier_key: "jotun",
      id: e.id,
      ordinal: entries.length + 1,
      kind: e.ledger!,
      reference: e.ref,
      document_date: e.day,
      amount_piastres: Math.abs(delta),
      delta_piastres: delta,
      balance_after_piastres: balance,
      note: e.note ?? null,
      reverses_id: e.reverses ?? null,
      reversed_by: null,
      project_id: e.project ?? null,
      created_at: e.at,
    });
  }
  const openingDate = entries[0]?.document_date ?? date;
  const eligible = entries
    .reverse()
    .filter((entry) => before == null || entry.ordinal < before);
  return {
    ...account,
    initialized: true,
    balance_piastres: balance,
    version: entries.length,
    opening_date: openingDate,
    entries: eligible.slice(0, limit),
    has_more: eligible.length > limit,
  };
}

function materialWrite(
  name: string,
  p: Record<string, unknown>,
): FixtureResult {
  if (!financeRole() || p["_company"] !== companyId)
    return { data: null, error: { message: "FORBIDDEN", hint: "FORBIDDEN" } };
  let result: unknown;
  try {
    changeOperations(companyId, (s) => {
      const id = String(p["_id"]),
        old = s.materials.find((m) => m.id === id);
      if ((old?.version ?? 0) !== p["_expected_version"])
        throw new Error("CONFLICT");
      if (name === "delete_cost_material") {
        if (!old || old.referenced || s.offers.some((o) => o.material === id))
          throw new Error("CONFLICT");
        s.materials = s.materials.filter((m) => m.id !== id);
        result = { company_id: companyId, id, deleted: true };
        return;
      }
      const unit = COST_UNITS.find((value) => value === p["_unit"]);
      const price = p["_price"],
        materialName = p["_name"];
      const supplier =
        name === "set_cost_material_supplier"
          ? p["_supplier"]
          : (old?.supplier_key ?? null);
      if (
        !unit ||
        typeof materialName !== "string" ||
        !materialName.trim() ||
        typeof price !== "number" ||
        !Number.isSafeInteger(price) ||
        price < 0 ||
        price > MAX_AMOUNT ||
        (old && old.unit !== unit) ||
        (supplier !== null && supplier !== "jotun")
      )
        throw new Error("INVALID_INPUT");
      const m: CostMaterial = {
        id,
        company_id: companyId,
        name: materialName,
        price_piastres: price,
        unit,
        version: (old?.version ?? 0) + 1,
        referenced: old?.referenced ?? false,
        updated_at: new Date().toISOString(),
        supplier_key: supplier,
      };
      s.materials = [...s.materials.filter((x) => x.id !== id), m];
      result = m;
      s.events.push({
        ...header(user.email, m.name),
        kind: "material",
        material: id,
        ...(old &&
          old.price_piastres !== m.price_piastres && {
            priceEventId: (previewPricing().events[0]?.id ?? 0) + 1,
          }),
        vendor: m.supplier_key ?? "",
        previous: old?.price_piastres ?? m.price_piastres,
        amount: m.price_piastres,
      });
    });
    return { data: result, error: null };
  } catch (e) {
    const hint = e instanceof Error ? e.message : "INVALID_INPUT";
    return { data: null, error: { message: hint, hint } };
  }
}

function writeJotun(name: string, p: Record<string, unknown>): FixtureResult {
  const fail = (hint: string) => ({
    data: null,
    error: { message: hint, hint },
  });
  if (
    !financeRole() ||
    p["_company"] !== companyId ||
    p["_supplier"] !== "jotun"
  )
    return fail("FORBIDDEN");
  const account = previewJotunStatement(
    null,
    2147483647,
    new Date().toISOString(),
  );
  const request = String(p["_request"]),
    payload = JSON.stringify([name, p]);
  const prior = readOperations(companyId).events.find(
    (e) => e.request === request,
  );
  if (prior) {
    if (prior.payload !== payload || prior.actor !== user.email)
      return fail("CONFLICT");
    const entry = account.entries.find((row) => row.id === prior.id);
    return entry
      ? { data: { ...entry, replayed: true }, error: null }
      : fail("CONFLICT");
  }
  const init = name === "supplier_initialize",
    reverse = name === "supplier_reverse";
  if (
    init
      ? account.initialized
      : !account.initialized || p["_expected"] !== account.version
  )
    return fail("CONFLICT");
  const target = reverse
    ? account.entries.find((e) => e.id === p["_entry"])
    : null;
  if (
    reverse &&
    (!target ||
      target.reversed_by ||
      ["opening", "reversal"].includes(target.kind))
  )
    return fail("INVALID_INPUT");
  const kind = init ? "opening" : reverse ? "reversal" : p["_kind"];
  if (
    kind !== "opening" &&
    kind !== "reversal" &&
    kind !== "invoice" &&
    kind !== "payment" &&
    kind !== "adjustment"
  )
    return fail("INVALID_INPUT");
  if (!reverse && !init && (kind === "opening" || kind === "reversal"))
    return fail("INVALID_INPUT");
  const value = reverse ? target!.amount_piastres : p["_amount"];
  const ref = String(p["_reference"] || "J-" + (account.version + 1));
  const day = reverse ? account.today : String(p["_date"]);
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 0 ||
    value > MAX_AMOUNT ||
    (!init && !reverse && !value) ||
    !isIsoDate(day) ||
    day > account.today ||
    (account.opening_date && day < account.opening_date)
  )
    return fail("INVALID_INPUT");
  if (
    kind === "invoice" &&
    account.entries.some(
      (e) => e.kind === "invoice" && e.reference === ref && !e.reversed_by,
    )
  )
    return fail("CONFLICT");
  const delta = reverse
    ? -target!.delta_piastres
    : kind === "payment" ||
        ((init || kind === "adjustment") && p["_direction"] === "credit")
      ? -value
      : value;
  if (Math.abs((account.balance_piastres ?? 0) + delta) > MAX_BALANCE)
    return fail("INVALID_INPUT");
  const note = p["_reason"] ?? p["_note"] ?? "",
    project = p["_project"] ?? "";
  if (typeof note !== "string" || typeof project !== "string")
    return fail("INVALID_INPUT");
  let id = "";
  try {
    changeOperations(companyId, (s) => {
      const e: Movement = {
        ...header(user.email, ref),
        day,
        kind: "jotun",
        vendor: "jotun",
        request,
        payload,
        ledger: kind,
        delta,
        amount: value,
        note,
        project,
      };
      id = e.id;
      const original = target
        ? s.events.find((x) => x.id === target.id)
        : undefined;
      if (target) e.reverses = target.id;
      if (kind === "invoice") {
        e.invoice = e.id;
        s.invoices.push({
          id: e.id,
          order: "",
          vendor: "jotun",
          ref,
          amount: value,
          paid: 0,
          due: day,
        });
      }
      if (kind === "payment") {
        let remaining = value;
        e.allocations = [];
        for (const i of s.invoices
          .filter((i) => i.vendor === "jotun" && i.paid < i.amount)
          .sort((a, b) => a.due.localeCompare(b.due))) {
          const applied = Math.min(remaining, i.amount - i.paid);
          i.paid += applied;
          e.allocations.push({ id: i.id, amount: applied });
          remaining -= applied;
          if (!remaining) break;
        }
      }
      if (original?.allocations)
        for (const allocation of original.allocations) {
          const i = s.invoices.find((i) => i.id === allocation.id);
          if (i) i.paid -= allocation.amount;
        }
      if (original?.invoice) {
        const inv = s.invoices.find((i) => i.id === original.invoice);
        if (inv && original.ledger === "invoice") {
          if (inv.paid) throw new Error();
          s.invoices = s.invoices.filter((i) => i.id !== inv.id);
        }
        if (inv && original.ledger === "payment") inv.paid -= value;
      }
      if (kind === "payment" || (reverse && original?.cash !== undefined)) {
        e.cash = reverse ? -original!.cash! : -value;
        e.category = reverse ? "reversal" : "supplier";
        if (e.day !== account.today) throw new Error();
        postCash(s, e);
      } else {
        s.events.push(e);
      }
    });
  } catch {
    return fail("INVALID_INPUT");
  }
  return {
    data: previewJotunStatement(null, 1, new Date().toISOString()).entries.find(
      (e) => e.id === id,
    ),
    error: null,
  };
}

function wireLine(
  item_key: number,
  quantity: number,
  cost_source: string,
  prices = initialPrices,
) {
  const price = prices.find((row) => row.item_key === item_key)!;
  const cost = cost_source === "declared_pdf" ? 12550 : null;
  return {
    item_key,
    quantity,
    cost_source,
    name: item_key === 27 ? "وحدة عرض تجريبية" : "قطعة تجريبية",
    unit_cost_piastres: cost,
    line_cost_piastres: cost === null ? null : cost * quantity,
    unit_selling_piastres: price.price_piastres,
    line_selling_piastres: price.price_piastres * quantity,
    selling_version: price.version,
    selling_basis: price.version ? "override" : "fictional_default",
    cost_evidence:
      cost === null
        ? null
        : {
            version: 1,
            cost_piastres: cost,
            filename: "fixture.pdf",
            source_page: 1,
            imported_at: mockPriceDate,
          },
    available_sources: { recipe: false, declared_pdf: true },
  };
}
function totals(lines: ReturnType<typeof wireLine>[]) {
  const known = lines.reduce((a, row) => a + (row.line_cost_piastres ?? 0), 0);
  const unknown = lines.filter((row) => row.line_cost_piastres === null).length;
  const selling = lines.reduce((a, row) => a + row.line_selling_piastres, 0);
  return {
    cost_known_piastres: known,
    cost_unknown_count: unknown,
    cost_total_piastres: unknown ? null : known,
    selling_known_piastres: selling,
    selling_unknown_count: 0,
    selling_total_piastres: selling,
  };
}
type FixtureProject = ReturnType<typeof totals> & {
  company_id: string;
  project_id: string;
  parent_project_id: string | null;
  version: number;
  head_version: number;
  name: string;
  notes: string | null;
  supplier_key: string | null;
  lines: ReturnType<typeof wireLine>[];
  fingerprint: string;
  created_at: string;
  actor_id: string;
};
function sample(
  project_id: string,
  parent_project_id: string | null,
  name: string,
  quantity: number,
  supplier: string | null = null,
): FixtureProject {
  const lines = [wireLine(27, quantity, "declared_pdf")];
  return {
    ...totals(lines),
    company_id: companyId,
    project_id,
    parent_project_id,
    version: 1,
    head_version: 1,
    name,
    notes: null,
    supplier_key: supplier,
    lines,
    fingerprint,
    created_at: new Date().toISOString(),
    actor_id: user.id,
  };
}
const projects = [
  sample(parent, null, "تجهيز معرض الأثاث", 3, "jotun"),
  sample(child, parent, "ركن العرض", 1),
  sample(other, null, "تجديد الاستقبال", 2),
];

type ProjectReceipt = {
  actor: string;
  request: string;
  payload: string;
  revision: FixtureProject;
};
const receiptKey = "warsha-preview-project-revisions";
function projectReceipts(): ProjectReceipt[] {
  return typeof window === "undefined"
    ? []
    : JSON.parse(sessionStorage.getItem(receiptKey) ?? "[]");
}
function projectHeads() {
  return new Map(
    [...projects, ...projectReceipts().map((r) => r.revision)].map((r) => [
      r.project_id,
      r,
    ]),
  );
}

async function projectResponse(
  name: string,
  params: Record<string, unknown>,
): Promise<FixtureResult> {
  const failure = (hint: string) => ({
    data: null,
    error: { hint, message: hint },
  });
  if (params["_company"] !== companyId || !financeRole())
    return failure("FORBIDDEN");
  const input = params["_lines"] as {
    item_key: number;
    quantity: number;
    cost_source: string;
    spec_id?: string;
  }[];
  if (
    !Array.isArray(input) ||
    !input.length ||
    input.some(
      (row) => !initialPrices.some((price) => price.item_key === row.item_key),
    )
  )
    return failure("INVALID_INPUT");
  function resolveLines() {
    const { rows } = previewPricing();
    const specs = readOperations(companyId).specs;
    return input.map((row) => {
      const spec = row.spec_id
        ? specs.find((v) => v.id === row.spec_id && v.item === row.item_key)
        : undefined;
      if (row.spec_id && !spec) throw new Error("نسخة المنتج غير متاحة.");
      return {
        ...wireLine(row.item_key, row.quantity, row.cost_source, rows),
        ...(spec && {
          spec_id: spec.id,
          specification: [spec.code, spec.dimensions, spec.finish].join(" · "),
        }),
      };
    });
  }
  const lines = resolveLines(),
    snapshot = JSON.stringify(lines);
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(snapshot),
  );
  const fingerprint = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  const now = new Date().toISOString();
  const result = {
    ...totals(lines),
    lines,
    fingerprint,
    company_id: companyId,
  };
  if (name === "preview_project")
    return { data: { ...result, observed_at: now }, error: null };
  const receipts = projectReceipts();
  const payload = JSON.stringify([
    name,
    params["_project"],
    params["_parent"],
    params["_expected_version"],
    params["_name"],
    params["_notes"],
    params["_supplier"],
    input,
    params["_fingerprint"],
  ]);
  const receipt = receipts.find(
    (r) => r.actor === user.id && r.request === params["_request"],
  );
  if (receipt)
    return receipt.payload === payload
      ? { data: receipt.revision, error: null }
      : failure("CONFLICT");
  const projectId = params["_project"],
    projectName = params["_name"],
    notes = params["_notes"] ?? null;
  const supplier = params["_supplier"] ?? null,
    parent = params["_parent"] ?? null,
    version = params["_expected_version"];
  if (
    typeof projectId !== "string" ||
    typeof projectName !== "string" ||
    typeof version !== "number" ||
    (notes !== null && typeof notes !== "string") ||
    (parent !== null && typeof parent !== "string") ||
    (supplier !== null && supplier !== "jotun")
  )
    return failure("INVALID_INPUT");
  const existing = projectHeads().get(projectId);
  if ((existing?.version ?? 0) !== params["_expected_version"])
    return failure("CONFLICT");
  if (
    fingerprint !== params["_fingerprint"] ||
    snapshot !== JSON.stringify(resolveLines())
  )
    return failure("STALE");
  const revision: FixtureProject = {
    ...result,
    actor_id: user.id,
    created_at: now,
    name: projectName,
    notes,
    supplier_key: supplier,
    project_id: projectId,
    parent_project_id: parent ?? existing?.parent_project_id ?? null,
    version: version + 1,
    head_version: version + 1,
  };
  sessionStorage.setItem(
    receiptKey,
    JSON.stringify([
      ...receipts,
      { actor: user.id, request: params["_request"], payload, revision },
    ]),
  );
  return { data: revision, error: null };
}

type FixtureResult = {
  data: unknown;
  error: null | { message: string; hint?: string; code?: string };
};
function request(run: () => FixtureResult | Promise<FixtureResult>) {
  let signal: AbortSignal | undefined;
  return {
    abortSignal(next: AbortSignal) {
      signal = next;
      return this;
    },
    then<TResult1 = FixtureResult, TResult2 = never>(
      success?:
        ((value: FixtureResult) => TResult1 | PromiseLike<TResult1>) | null,
      fail?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
    ): Promise<TResult1 | TResult2> {
      return Promise.resolve()
        .then(() => {
          signal?.throwIfAborted();
          return run();
        })
        .then(success, fail);
    },
  };
}

function unsupported() {
  return Promise.resolve({ data: null, error: blocked });
}

export const externalSupabase = {
  auth: {
    getUser: async () => ({
      data: { user: signedIn ? user : null },
      error: null,
    }),
    getSession: async () => ({
      data: { session: signedIn ? { user } : null },
      error: null,
    }),
    onAuthStateChange(callback: AuthCallback) {
      listeners.add(callback);
      return {
        data: {
          subscription: { unsubscribe: () => listeners.delete(callback) },
        },
      };
    },
    signOut: async () => {
      signedIn = false;
      sessionStorage.setItem("warsha-demo-role", "signedout");
      sessionStorage.removeItem(emailKey);
      for (const fn of listeners) fn("SIGNED_OUT", null);
      return { error: null };
    },
    signInWithPassword: async ({
      email: enteredEmail,
      password,
    }: {
      email: string;
      password: string;
    }) => {
      const email = localAddress(enteredEmail);
      const invited = invitationFor(email);
      const seedRole = roles.find(
        (value) =>
          value !== "signedout" && email === value + "@fixture.invalid",
      );
      if (invited) {
        if (
          !invited.digest ||
          invited.digest !== (await fixtureDigest(email, password))
        )
          return { error: { code: "invalid_credentials" } };
        if (!invited.confirmed)
          return { error: { code: "email_not_confirmed" } };
      } else if (!seedRole) {
        return { error: { code: "invalid_credentials" } };
      }
      role = invited?.role ?? seedRole!;
      user.id = invited?.id ?? fixedFixtureId;
      user.email = email;
      sessionStorage.setItem("warsha-demo-role", role);
      sessionStorage.setItem(emailKey, email);
      signedIn = true;
      for (const fn of listeners) fn("SIGNED_IN", { user });
      return { error: null };
    },
    signUp: async ({
      email: enteredEmail,
      password,
    }: {
      email: string;
      password: string;
    }) => {
      const email = localAddress(enteredEmail);
      const invited = invitationFor(email);
      if (!invited)
        return {
          error: { code: "hook_rejected", message: "Invitation required" },
        };
      if (invited.digest) return { error: null };
      const digest = await fixtureDigest(email, password);
      saveInvitation({ ...invited, digest });
      return { error: null };
    },
    resend: unsupported,
    resetPasswordForEmail: unsupported,
    updateUser: unsupported,
  },
  rpc(name: string, params?: Record<string, unknown>) {
    return request(() => {
      if (!signedIn)
        return {
          data: null,
          error: { message: "لست مسجلاً", hint: "NOT_AUTHENTICATED" },
        };
      if (
        [
          "set_cost_material",
          "set_cost_material_supplier",
          "delete_cost_material",
        ].includes(name)
      )
        return materialWrite(name, params ?? {});
      if (
        ["supplier_initialize", "supplier_record", "supplier_reverse"].includes(
          name,
        )
      )
        return writeJotun(name, params ?? {});
      if (
        [
          "preview_project",
          "save_project_revision",
          "create_subproject_revision",
        ].includes(name)
      )
        return projectResponse(name, params ?? {});
      if (
        name === "list_price_list_prices" ||
        name === "set_price_list_price" ||
        name === "list_cost_price_events"
      )
        return priceResponse(name, params);
      if (name === "piece_cost_report" && !readable) {
        return {
          data: null,
          error: { message: "رفض قراءة تجريبي", hint: "FORBIDDEN" },
        };
      }
      const data = fixtureRead(name, params);
      return data === undefined
        ? { data: null, error: blocked }
        : { data, error: null };
    });
  },
  from(table: string) {
    return {
      select() {
        const filters = new Map<string, unknown>();
        const response = Object.assign(
          request(() => {
            if (table !== "invitations") return { data: [], error: null };
            if (
              !signedIn ||
              role !== "owner" ||
              filters.get("company_id") !== companyId
            )
              return { data: null, error: blocked };
            const data = readInvitations()
              .filter((entry) => entry.status === filters.get("status"))
              .reverse()
              .map(({ id, email, role, status, created_at, invited_by }) => ({
                id,
                email,
                role,
                status,
                created_at,
                invited_by,
                company_id: companyId,
              }));
            return { data, error: null };
          }),
          {
            eq: (key: string, value: unknown) => {
              filters.set(key, value);
              return response;
            },
            order: () => response,
            limit: () => response,
            single: unsupported,
            maybeSingle: unsupported,
          },
        );
        return response;
      },
    };
  },
};
