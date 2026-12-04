// SPDX-License-Identifier: LicenseRef-PolyForm-Shield-1.0.0
// SPDX-FileCopyrightText: 2026 Cogni-DAO

/**
 * Module: `@tests/component/db/agent-authority-migration`
 * Purpose: The adoption gate for `@cogni/agent-grants`: the package conformance suites run over LevelUp's real migrations and real SQL store, as the app role.
 * Scope: Applies LevelUp's migration history up to `0034_agent_authority`, then the real `0034` as the app role (the role `scripts/db/migrate.mjs` uses), on isolated
 *   app/service roles with their own database per case. Runs `runGrantConformance` and `runCredentialConformance` over `createPostgresAgentGrantsStore` /
 *   `createPostgresCredentialStore` on the BYPASSRLS service role, plus rows only the adopted SQL can prove (seed, FORCE RLS, credential wall, trigger).
 * Invariants: No capability bootstrap (the seed adds principals, never a role row); FORCE RLS holds; the app role sees no credential row.
 * Side-effects: Task-owned test databases and roles, removed in teardown.
 * Links: https://node-template.cognidao.org/knowledge/agent-run-authority, task.0238
 * @internal
 */

import { randomUUID } from "node:crypto";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  createPostgresAgentGrantsStore,
  type SqlTag,
} from "@cogni/agent-grants";
import { runCredentialConformance } from "@cogni/agent-grants/conformance";
import {
  agentRolesHasRoles,
  assertV1NotSuperseded,
  confirmCredential,
  type CredentialSql,
  createPostgresCredentialStore,
  upgradeSignedKey,
  verifyBearer,
} from "@cogni/agent-grants/credentials";
import { runGrantConformance } from "@cogni/agent-grants/grants-conformance";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const migrations = path.resolve(
  import.meta.dirname,
  "../../../src/adapters/server/db/migrations"
);
const AUTHORITY_TAG = "0034_agent_authority";
const nodeAi = "00000000-0000-4000-a000-0000000a0001";
const prioritizer = "00000000-0000-4000-a000-0000000a0002";
const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
const roles = {
  app: `app_authority_${suffix}`,
  service: `service_authority_${suffix}`,
};
const password = "isolated_authority_fixture";
let admin: postgres.Sql;
let baseline: string;

function urlFor(database: string, role?: string) {
  const adminUrl = process.env.TEST_POSTGRES_ADMIN_URL;
  if (!adminUrl)
    throw new Error(
      "Component setup must provide its isolated Postgres admin URL"
    );
  const url = new URL(adminUrl);
  url.pathname = `/${database}`;
  if (role) {
    url.username = role;
    url.password = password;
  }
  return url.toString();
}

beforeAll(async () => {
  admin = postgres(urlFor("postgres"), { max: 1, onnotice: () => {} });
  await admin.unsafe(
    `CREATE ROLE ${roles.app} LOGIN PASSWORD '${password}' NOBYPASSRLS`
  );
  await admin.unsafe(
    `CREATE ROLE ${roles.service} LOGIN PASSWORD '${password}' BYPASSRLS`
  );
  // The exact immutable pre-adoption history: every migration before 0034, copied from the real folder.
  baseline = await mkdtemp(path.join(tmpdir(), "levelup-authority-baseline-"));
  await mkdir(path.join(baseline, "meta"));
  const journal = JSON.parse(
    await readFile(path.join(migrations, "meta/_journal.json"), "utf8")
  );
  const cut = journal.entries.findIndex(
    (e: { tag: string }) => e.tag === AUTHORITY_TAG
  );
  if (cut < 1) throw new Error(`${AUTHORITY_TAG} missing from the journal`);
  journal.entries = journal.entries.slice(0, cut);
  await writeFile(
    path.join(baseline, "meta/_journal.json"),
    JSON.stringify(journal)
  );
  for (const e of journal.entries)
    await copyFile(
      path.join(migrations, `${e.tag}.sql`),
      path.join(baseline, `${e.tag}.sql`)
    );
}, 30_000);

afterAll(async () => {
  for (const name of [roles.service, roles.app])
    await admin.unsafe(`DROP ROLE ${name}`);
  await admin.end();
  await rm(baseline, { recursive: true, force: true });
});

async function fixture(
  run: (h: {
    app: postgres.Sql;
    service: postgres.Sql;
    adopt: () => Promise<void>;
  }) => Promise<void>
) {
  const database = `authority_${randomUUID().replaceAll("-", "")}`;
  await admin.unsafe(`CREATE DATABASE ${database} OWNER ${roles.app}`);
  const app = postgres(urlFor(database, roles.app), {
    max: 1,
    onnotice: () => {},
  });
  const service = postgres(urlFor(database, roles.service), {
    max: 1,
    onnotice: () => {},
  });
  try {
    await app.unsafe(
      `ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${roles.service}`
    );
    await migrate(drizzle(app), { migrationsFolder: baseline });
    await run({
      app,
      service,
      // The real migration folder, as the app role: `scripts/db/migrate.mjs` migrates with DATABASE_URL, the app role.
      adopt: () => migrate(drizzle(app), { migrationsFolder: migrations }),
    });
  } finally {
    await Promise.all([app.end(), service.end()]);
    await admin.unsafe(`DROP DATABASE ${database}`);
  }
}

describe("agent authority migration", () => {
  it("seeds node-ai and prioritizer with no wallet and no role row, forces RLS, and a re-run is a no-op", async () => {
    await fixture(async ({ service, adopt }) => {
      await adopt();
      const store = createPostgresAgentGrantsStore(service as unknown as SqlTag);
      expect(await store.findInternalPrincipal("node-ai")).toEqual({
        userId: nodeAi,
      });
      expect(await store.findInternalPrincipal("prioritizer")).toEqual({
        userId: prioritizer,
      });
      expect(await service`SELECT * FROM agent_roles`).toHaveLength(0);
      expect(
        await service`SELECT wallet_address, email FROM users WHERE id = ${nodeAi}`
      ).toEqual([{ wallet_address: null, email: null }]);
      expect(
        await service`SELECT c.relname FROM pg_class c WHERE c.oid IN ('agent_roles'::regclass,'agent_principals'::regclass,'agent_credentials'::regclass) AND c.relrowsecurity AND c.relforcerowsecurity`
      ).toHaveLength(3);
      await adopt();
      expect(await service`SELECT * FROM agent_roles`).toHaveLength(0);
      expect(await service`SELECT * FROM agent_principals`).toHaveLength(2);
    });
  });
});

// Reuse the released behavioral contract over the actual adopted SQL store.
// Every case gets its own complete database and real separated roles.
let conformanceService: postgres.Sql;
runGrantConformance({
  describe,
  it: (name, run) =>
    it(name, () =>
      fixture(async ({ service, adopt }) => {
        await adopt();
        conformanceService = service;
        await run();
      })
    ),
  expect,
  async setup(spec) {
    const ids: Record<string, string> = {};
    const accounts: Record<string, string> = {};
    for (const name of [...spec.owners, ...spec.agents, ...spec.internal]) {
      const id = name === "node-ai" ? nodeAi : randomUUID();
      ids[name] = id;
      await conformanceService`INSERT INTO users(id,name) VALUES (${id},${name}) ON CONFLICT(id) DO NOTHING`;
      if (spec.internal.includes(name)) {
        await conformanceService`INSERT INTO agent_principals(kind,slug,user_id) VALUES ('internal',${name},${id}) ON CONFLICT(user_id) DO NOTHING`;
      } else if (spec.agents.includes(name)) {
        await conformanceService`INSERT INTO agent_principals(kind,user_id) VALUES ('external',${id})`;
      }
      if (spec.owners.includes(name)) {
        accounts[name] = randomUUID();
        await conformanceService`INSERT INTO billing_accounts(id,owner_user_id,balance_credits) VALUES (${accounts[name]},${id},0)`;
      }
    }
    return {
      ids,
      accounts,
      store: createPostgresAgentGrantsStore(
        conformanceService as unknown as SqlTag
      ),
    };
  },
  async expireGrant(id, scope) {
    await conformanceService`UPDATE agent_roles SET granted_at = now() - interval '2 days', expires_at = now() - interval '1 day' WHERE principal_user_id = ${id} AND scope = ${scope} AND revoked_at IS NULL`;
  },
  async expireLink(id, scope) {
    await conformanceService`UPDATE agent_roles SET link_expires_at = now() - interval '1 day' WHERE principal_user_id = ${id} AND scope = ${scope} AND revoked_at IS NULL`;
  },
  broken: () =>
    createPostgresAgentGrantsStore(() => {
      throw new Error("isolated test outage");
    }),
});

// The credential adoption gate: the package's own rows over the adopted SQL store, on the BYPASSRLS service role (the store's role);
// the rows below prove the app role is walled off and a store on the wrong role is unavailable, never "never confirmed".
let credService: postgres.Sql;
const credentialStore = (sql: postgres.Sql) =>
  createPostgresCredentialStore(sql as unknown as CredentialSql, {
    hasRoles: agentRolesHasRoles(sql as unknown as CredentialSql),
  });
async function makeCredUser(opts: { human?: boolean; internal?: boolean } = {}) {
  const id = randomUUID();
  await credService`INSERT INTO users(id,name) VALUES (${id}, ${`cred-${id.slice(0, 6)}`})`;
  if (opts.internal)
    await credService`INSERT INTO agent_principals(kind,slug,user_id) VALUES ('internal', ${`conf-${id}`}, ${id})`;
  else if (!opts.human)
    await credService`INSERT INTO agent_principals(kind,user_id) VALUES ('external', ${id})`;
  return id;
}
runCredentialConformance({
  describe,
  it: (name, run) =>
    it(name, () =>
      fixture(async ({ service, adopt }) => {
        await adopt();
        credService = service;
        await run();
      })
    ),
  expect,
  async setup(facts) {
    const ids: Record<string, string> = {};
    for (const [name, f] of Object.entries(facts)) {
      const id = await makeCredUser({
        human: f.human === true,
        internal: f.internal === true,
      });
      ids[name] = id;
      const approver = f.roles ? await makeCredUser() : null;
      if (f.wallet) {
        const wallet = `0x${randomUUID().replaceAll("-", "").padEnd(40, "0").slice(0, 40)}`;
        await credService`INSERT INTO user_bindings(id,user_id,provider,external_id) VALUES (${randomUUID()}, ${id}, 'wallet', ${wallet})`;
        if (f.human)
          await credService`UPDATE users SET wallet_address = ${wallet} WHERE id = ${id}`;
      }
      if (f.roles)
        await credService`INSERT INTO agent_roles(principal_user_id,scope,approved_by,granted_at) VALUES (${id}, 'probe:scope', ${approver}, now())`;
      if (f.github)
        await credService`INSERT INTO user_bindings(id,user_id,provider,external_id) VALUES (${randomUUID()}, ${id}, 'github', ${`gh-${randomUUID()}`})`;
    }
    return { store: credentialStore(credService), ids };
  },
  async age(credentialId, to) {
    if (to === "pending_expired")
      await credService`UPDATE agent_credentials SET pending_expires_at = now() - interval '1 second' WHERE id = ${credentialId}`;
    else if (to === "renew_only")
      await credService`UPDATE agent_credentials SET expires_at = now() - interval '1 hour', renew_until = now() + interval '1 day' WHERE id = ${credentialId}`;
    else
      await credService`UPDATE agent_credentials SET expires_at = now() - interval '2 hour', renew_until = now() - interval '1 minute' WHERE id = ${credentialId}`;
  },
  async addRoles(userId) {
    const approver = await makeCredUser();
    await credService`INSERT INTO agent_roles(principal_user_id,scope,approved_by,granted_at) VALUES (${userId}, 'probe:scope', ${approver}, now())`;
  },
  broken: () =>
    createPostgresCredentialStore(
      (async () => {
        throw new Error("db down");
      }) as unknown as CredentialSql,
      { hasRoles: async () => false }
    ),
  storedHash: async (credentialId) =>
    (
      await credService`SELECT token_hash FROM agent_credentials WHERE id = ${credentialId}`
    )[0]?.token_hash ?? null,
  liveSuccessors: async (predecessorId) =>
    (
      await credService`SELECT count(*)::int AS n FROM agent_credentials WHERE predecessor_id = ${predecessorId} AND confirmed_at IS NULL AND revoked_at IS NULL`
    )[0]?.n ?? 0,
});

describe("agent credentials: rows only the adopted SQL can prove", () => {
  it("the app role sees no credential row (FORCE RLS, no policy), cannot write one, and a store on that role is unavailable, never 'never confirmed'", async () => {
    await fixture(async ({ app, service, adopt }) => {
      await adopt();
      credService = service;
      const user = await makeCredUser();
      const key = await upgradeSignedKey(credentialStore(service), {
        userId: user,
      });
      if (!key.ok) throw new Error(`refused: ${key.reason}`);
      await confirmCredential(credentialStore(service), {
        credentialId: key.credentialId,
      });
      expect(await app`SELECT 1 FROM agent_credentials`).toHaveLength(0);
      await expect(
        app`INSERT INTO agent_credentials(user_id,token_hash,created_from,expires_at,renew_until) VALUES (${user}, 'x', 'rotation', now(), now() + interval '1 day')`
      ).rejects.toThrow();
      const wrongRole = createPostgresCredentialStore(
        app as unknown as CredentialSql,
        { hasRoles: async () => false }
      );
      await expect(assertV1NotSuperseded(wrongRole, user)).rejects.toMatchObject({
        code: "authz_unavailable",
      });
      expect(await verifyBearer(wrongRole, key.apiKey)).toEqual({
        ok: false,
        reason: "unavailable",
      });
      await expect(
        assertV1NotSuperseded(credentialStore(service), user)
      ).rejects.toMatchObject({ code: "v1_superseded" });
    });
  });

  it("only a user with an EXTERNAL agent principal may hold a credential (trigger)", async () => {
    await fixture(async ({ service, adopt }) => {
      await adopt();
      credService = service;
      const plain = await makeCredUser({ human: true });
      const insert = (userId: string) =>
        service`INSERT INTO agent_credentials(user_id,token_hash,created_from,expires_at,renew_until) VALUES (${userId}, ${randomUUID()}, 'key_upgrade', now() + interval '1 day', now() + interval '2 day')`;
      await expect(insert(plain)).rejects.toThrow(
        /requires an external agent principal/
      );
      await expect(insert(nodeAi)).rejects.toThrow(
        /requires an external agent principal/
      );
    });
  });
});
