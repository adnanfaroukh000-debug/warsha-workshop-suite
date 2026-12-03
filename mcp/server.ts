import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { PRICE_LIST } from "@/lib/price-list";
import {
  parsePieceReport,
  parseRevision,
  parseSummary,
} from "@/lib/projects/model";
import { parseAccount } from "@/lib/supplier/model";
import {
  externalSupabase as previewBackend,
  previewCompanyId,
} from "../preview/backend.ts";

const previewOrigin = "http://127.0.0.1:4176";
const annotations = {
  readOnlyHint: true,
  destructiveHint: false,
  openWorldHint: false,
};
const server = new McpServer(
  { name: "warsha-preview", version: "1.0.0" },
  {
    instructions:
      "Read-only Maktabi preview. All business records are synthetic starting data; each browser tab keeps its own edits. Monetary fields ending in _piastres are integer Egyptian piastres. A null amount means unknown.",
  },
);

function reply(data: Record<string, unknown>): CallToolResult {
  const structuredContent = {
    source: "warsha_isolated_preview",
    currency: "EGP",
    ...data,
  };
  return {
    structuredContent,
    content: [
      { type: "text", text: JSON.stringify(structuredContent, null, 2) },
    ],
  };
}

function missing(label: string): CallToolResult {
  return {
    isError: true,
    content: [
      {
        type: "text",
        text: label + " غير موجود في بيانات المعاينة التجريبية.",
      },
    ],
  };
}

// Only explicit fixture reads are callable. The production Supabase module and browser credentials are not used.
async function readPreview(
  procedure:
    | "list_project_scope"
    | "get_project_revision"
    | "list_pdf_piece_catalog"
    | "piece_cost_report"
    | "supplier_account",
  filters: Record<string, unknown> = {},
): Promise<unknown> {
  const { data, error } = await previewBackend.rpc(procedure, {
    ...filters,
    _company: previewCompanyId,
  });
  if (error) throw new Error("تعذّرت قراءة بيانات مكتبي التجريبية.");
  return data;
}

server.registerTool(
  "warsha_preview_status",
  {
    title: "حالة معاينة مكتبي",
    description:
      "Check the fixed loopback URL for the isolated Maktabi preview. Does not contact a deployed site.",
    inputSchema: z.strictObject({}),
    annotations,
  },
  async () => {
    let online = false;
    try {
      const response = await fetch(`${previewOrigin}/healthz`, {
        redirect: "error",
        signal: AbortSignal.timeout(2200),
      });
      const isolated = response.headers
        .get("content-security-policy")
        ?.split(";")
        .some((directive) => directive.trim() === "connect-src 'self'");
      if (
        response.ok &&
        isolated &&
        response.headers.get("content-type")?.includes("application/json")
      ) {
        const health = (await response.json()) as { status?: unknown };
        online = health?.status === "ok";
      } else {
        await response.body?.cancel();
      }
    } catch {
      // Connection errors only change the status. They do not change the destination or trigger another request.
    }
    return reply({ online, preview_url: `${previewOrigin}/owner-dashboard` });
  },
);

server.registerTool(
  "warsha_list_projects",
  {
    title: "قائمة المشاريع التجريبية",
    description:
      "List root projects or the direct subprojects of the supplied project, with saved totals in piastres.",
    inputSchema: z.strictObject({ parent_project_id: z.uuid().optional() }),
    annotations,
  },
  async ({ parent_project_id }) => {
    const data = await readPreview("list_project_scope", {
      _parent: parent_project_id ?? null,
    });
    if (!Array.isArray(data))
      throw new Error("قائمة المشاريع التجريبية غير صالحة.");
    const projects = data
      .map(parseSummary)
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((project) => ({
        id: project.id,
        name: project.name,
        version: project.version,
        line_count: project.line_count,
        cost_total_piastres: project.cost_total_piastres,
        selling_total_piastres: project.selling_total_piastres,
      }));
    return reply({ parent_project_id: parent_project_id ?? null, projects });
  },
);

server.registerTool(
  "warsha_get_project",
  {
    title: "تفاصيل مشروع تجريبي",
    description:
      "Read one project's latest saved sample revision, its pieces, quantities, prices and costs.",
    inputSchema: z.strictObject({ project_id: z.uuid() }),
    annotations,
  },
  async ({ project_id }) => {
    // Read the selected revision, including subprojects. The fixture returns an error for unknown IDs.
    let data: unknown;
    try {
      data = await readPreview("get_project_revision", {
        _project: project_id,
      });
    } catch {
      return missing("المشروع");
    }
    const project = parseRevision(data, previewCompanyId, project_id);
    return reply({
      project: {
        id: project.project_id,
        parent_project_id: project.parent_project_id ?? null,
        name: project.name,
        version: project.version,
        cost_total_piastres: project.cost_total_piastres,
        selling_total_piastres: project.selling_total_piastres,
        lines: project.lines.map((line) => ({
          item_key: line.item_key,
          name: line.name,
          quantity: line.quantity,
          cost_source: line.cost_source,
          unit_cost_piastres: line.unit_cost_piastres,
          unit_selling_piastres: line.unit_selling_piastres,
        })),
      },
    });
  },
);

server.registerTool(
  "warsha_search_pieces",
  {
    title: "بحث في قطع وأسعار مكتبي",
    description:
      "Search the synthetic catalog by piece name. Returns sample sale price, its basis (saved override, fictional default, or missing), known cost, and cost source separately.",
    inputSchema: z.strictObject({
      query: z.string().trim().min(1).max(100),
      limit: z.number().int().min(1).max(15).default(5),
    }),
    annotations,
  },
  async ({ query, limit }) => {
    const catalog = z
      .object({
        pieces: z.array(
          z.object({ item_key: z.number().int().positive(), name: z.string() }),
        ),
      })
      .parse(await readPreview("list_pdf_piece_catalog"));
    const names = [
      ...PRICE_LIST.map((piece, index) => ({
        item_key: index + 1,
        name: piece.name,
      })),
      ...catalog.pieces,
    ];
    const queryLower = query.toLowerCase();
    const matches = names
      .filter((piece) => piece.name.toLowerCase().includes(queryLower))
      .slice(0, limit);
    const pieces = await Promise.all(
      matches.map(async (match) => {
        const data = await readPreview("piece_cost_report", {
          _item_key: match.item_key,
        });
        const report = parsePieceReport(data, previewCompanyId, match.item_key);
        return {
          item_key: report.item_key,
          name: report.name,
          selling_piastres: report.selling_piastres,
          selling_basis: report.selling_basis,
          cost_piastres:
            report.recipe?.current_total_piastres ??
            report.declared?.cost_piastres ??
            null,
          cost_source: report.recipe
            ? "recipe"
            : report.declared
              ? "declared_pdf"
              : "unknown",
        };
      }),
    );
    return reply({ pieces });
  },
);

server.registerTool(
  "warsha_jotun_balance",
  {
    title: "حالة رصيد جوتن التجريبي",
    description:
      "Read the balance from the synthetic Jotun account. It remains null when the account has not been initialized.",
    inputSchema: z.strictObject({}),
    annotations,
  },
  async () => {
    const account = parseAccount(
      await readPreview("supplier_account"),
      previewCompanyId,
    );
    return reply({
      initialized: account.initialized,
      balance_piastres: account.balance_piastres,
      opening_date: account.opening_date,
    });
  },
);

await server.connect(new StdioServerTransport());
