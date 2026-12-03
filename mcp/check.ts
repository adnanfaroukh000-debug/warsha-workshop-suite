import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { CallToolResultSchema } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

const client = new Client({ name: "warsha-mcp-check", version: "1.0.0" });
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [
    "--no-env-file",
    fileURLToPath(new URL("./server.ts", import.meta.url)),
  ],
  cwd: fileURLToPath(new URL("../", import.meta.url)),
});
const previewReply = z.looseObject({
  source: z.literal("warsha_isolated_preview"),
  currency: z.literal("EGP"),
});

async function call(name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool(
    { name, arguments: args },
    CallToolResultSchema,
  );
  assert.notEqual(result.isError, true, JSON.stringify(result.content));
  return previewReply.parse(result.structuredContent);
}

try {
  await client.connect(transport);
  const { tools } = await client.listTools();
  assert.equal(client.getServerVersion()?.name, "warsha-preview");
  assert.deepEqual(tools.map((tool) => tool.name).sort(), [
    "warsha_get_project",
    "warsha_jotun_balance",
    "warsha_list_projects",
    "warsha_preview_status",
    "warsha_search_pieces",
  ]);
  for (const tool of tools) {
    assert.equal(tool.annotations?.readOnlyHint, true);
    assert.equal(tool.annotations?.destructiveHint, false);
    assert.equal(tool.annotations?.openWorldHint, false);
  }

  const status = await call("warsha_preview_status");
  assert.equal(typeof status["online"], "boolean");
  if (process.argv.includes("--expect-online"))
    assert.equal(status["online"], true);

  const root = await call("warsha_list_projects");
  const projectList = z.array(z.object({ id: z.uuid(), name: z.string() }));
  const projects = projectList.parse(root["projects"]);
  assert.deepEqual(
    projects.map((project) => project.name),
    ["تجهيز معرض الأثاث", "تجديد الاستقبال"],
  );
  const first = projects[0];
  assert.ok(first);
  const children = await call("warsha_list_projects", {
    parent_project_id: first.id,
  });
  assert.deepEqual(
    projectList.parse(children["projects"]).map((project) => project.name),
    ["ركن العرض"],
  );

  const project = await call("warsha_get_project", { project_id: first.id });
  const full = z
    .object({
      cost_total_piastres: z.number(),
      lines: z.array(z.object({ quantity: z.number() })),
    })
    .parse(project["project"]);
  assert.equal(full.cost_total_piastres, 37650);
  assert.equal(full.lines[0]?.quantity, 3);

  const price = await call("warsha_search_pieces", {
    query: "وحدة عرض",
    limit: 1,
  });
  assert.deepEqual(price["pieces"], [
    {
      item_key: 27,
      name: "وحدة عرض تجريبية",
      selling_piastres: 21001,
      selling_basis: "override",
      cost_piastres: 12550,
      cost_source: "declared_pdf",
    },
  ]);
  const noCost = await call("warsha_search_pieces", {
    query: "Pendant Lamp",
    limit: 1,
  });
  const catalogItem = z
    .array(
      z.object({
        selling_basis: z.literal("fictional_default"),
        cost_piastres: z.null(),
        cost_source: z.literal("unknown"),
      }),
    )
    .parse(noCost["pieces"]);
  assert.equal(catalogItem.length, 1);
  const balance = await call("warsha_jotun_balance");
  assert.equal(balance["initialized"], false);
  assert.equal(balance["balance_piastres"], null);

  const badInput = await client.callTool(
    { name: "warsha_get_project", arguments: { project_id: "not-an-id" } },
    CallToolResultSchema,
  );
  assert.equal(badInput.isError, true);
  const missing = await client.callTool(
    {
      name: "warsha_get_project",
      arguments: { project_id: "99999999-9999-4999-8999-999999999999" },
    },
    CallToolResultSchema,
  );
  assert.equal(missing.isError, true);
  const arbitraryUrl = await client.callTool(
    {
      name: "warsha_preview_status",
      arguments: { url: "https://example.invalid/" },
    },
    CallToolResultSchema,
  );
  assert.equal(arbitraryUrl.isError, true);

  console.log(
    "PASS MCP initialization, five read-only tools, project hierarchy, exact prices, unknown balance, and input validation.",
  );
  if (process.argv.includes("--show"))
    console.log(
      JSON.stringify(
        { status, root, children, project, price, balance },
        null,
        2,
      ),
    );
} finally {
  await client.close();
}
