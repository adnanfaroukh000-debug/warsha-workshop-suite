import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const port = Number(process.env.WARSHA_TEST_PG_PORT);
if (!Number.isInteger(port) || port < 1024 || port > 65535) {
  throw new Error(
    "Set WARSHA_TEST_PG_PORT to the dedicated loopback PostgreSQL test instance port.",
  );
}

const controlDatabase = "warsha_ci";
const suffix = randomBytes(6).toString("hex");
const source = `warsha_ci_source_${suffix}`;
const restored = `warsha_ci_restore_${suffix}`;
const env = {
  PATH: process.env.PATH,
  ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
  PGPASSWORD: process.env.WARSHA_TEST_PG_PASSWORD || "warsha-ci-fixture",
  PGCONNECT_TIMEOUT: "5",
  PGCLIENTENCODING: "UTF8",
  PGOPTIONS: "-c timezone=UTC",
};
const root = fileURLToPath(new URL("../", import.meta.url));
const scratch = mkdtempSync(join(tmpdir(), "warsha-backup-rehearsal-"));
const archive = join(scratch, "fixture.dump");
const created = [];

function execute(command, database, args) {
  return execFileSync(
    command,
    [
      "--host",
      "127.0.0.1",
      "--port",
      String(port),
      "--username",
      "warsha_ci",
      "--dbname",
      database,
      "--no-password",
      ...args,
    ],
    { env, cwd: root, encoding: "utf8", timeout: 90000 },
  );
}
function sql(database, ...args) {
  return execute("psql", database, [
    "-X",
    "-qAt",
    "--set",
    "ON_ERROR_STOP=1",
    ...args,
  ]).trim();
}
function apply(database, file) {
  sql(database, "--file", file);
  console.log(`PASS ${file}`);
}
function create(database) {
  sql(
    controlDatabase,
    "--command",
    `CREATE DATABASE ${database} TEMPLATE template0`,
  );
  created.push(database);
}

const references = [
  ...[
    "schema-draft",
    "price-list-prices",
    "costing-standalone",
    "fictional-selling-prices",
    "price-notifications",
    "material-deletion",
    "team-management-activity",
    "pdf-price-import",
  ].map((name) => `docs/db/${name}.sql`),
  ...[
    "projects-cost-reports",
    "jotun-supplier-account",
    "team-admin-role",
    "team-admin-roster",
    "team-invite-only",
    "project-hierarchy",
  ].map((name) => `docs/architecture/${name}.sql`),
];
const suites = [
  "projects-cost-reports",
  "project-hierarchy",
  "team-invite-only",
];

try {
  const identity = sql(
    controlDatabase,
    "--command",
    "SELECT current_database() || ':' || current_user",
  );
  assert.equal(identity, "warsha_ci:warsha_ci");
  create(source);
  apply(source, "scripts/fixtures/database-bootstrap.sql");
  for (const file of references) apply(source, file);
  for (const name of suites)
    apply(source, `docs/architecture/${name}.test.sql`);
  apply(source, "scripts/fixtures/backup-seed.sql");
  const snapshot = (database) =>
    sql(database, "--file", "scripts/fixtures/backup-check.sql");
  const expected = "Recovery fixture|1|251100|125550|17500|2";
  assert.equal(snapshot(source), expected);

  execute("pg_dump", source, ["--format", "custom", "--file", archive]);
  create(restored);
  execute("pg_restore", restored, [
    "--exit-on-error",
    "--single-transaction",
    archive,
  ]);
  assert.equal(snapshot(restored), expected);
  console.log(
    "PASS backup restored into a new database with the expected project, price, and Jotun ledger.",
  );
  if (process.env.WARSHA_PREVIOUS_BACKUP_CHECK) {
    const prior = (database) =>
      sql(
        database,
        "--single-transaction",
        "--command",
        "SET TRANSACTION READ ONLY",
        "--file",
        process.env.WARSHA_PREVIOUS_BACKUP_CHECK,
      );
    const before = prior(source);
    assert.ok(
      before.length,
      "Previous release must return a verification result",
    );
    assert.equal(prior(restored), before);
    console.log(
      "PASS previous snapshot's read-only checks against the current and restored fixture schema.",
    );
  }
} finally {
  for (const database of created.reverse()) {
    try {
      sql(controlDatabase, "--command", `DROP DATABASE ${database}`);
    } catch {
      console.error(
        "Could not remove a fixture database from the dedicated test instance.",
      );
      process.exitCode = 1;
    }
  }
  rmSync(archive, { force: true });
  rmdirSync(scratch);
}
