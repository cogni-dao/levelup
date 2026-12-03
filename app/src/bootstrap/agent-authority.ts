// SPDX-License-Identifier: LicenseRef-PolyForm-Shield-1.0.0
// SPDX-FileCopyrightText: 2026 Cogni-DAO

/**
 * Module: `@bootstrap/agent-authority`
 * Purpose: This node's authority object: `createAgentToolAuthority` from `@cogni/agent-grants/host` (the guard store, decision log and admin check) over this
 *   node's tool bundle and graph catalog.
 * Scope: Composition only. Takes the service-role (BYPASSRLS) postgres.js client from the container: `agent_roles` and `agent_principals` are deny-all for the app
 *   role. Decides nothing itself (ONE_AUTHORIZE_FN lives in the package).
 * Invariants:
 *   - ADMIN_FROM_USER_BINDINGS, DECLARED_SCOPES_FROM_CONTRACTS, NO_SECRETS_IN_LOGS: owned by the package host; see `@cogni/agent-grants/host`.
 *   - FAIL_CLOSED: a tool that declares `requires` opens only for a principal holding a live role row; this node ships no role rows, so those tools stay closed
 *     until a node admin grants one.
 * Side-effects: IO (service-role database reads and writes)
 * Links: https://cognidao.org/knowledge/node-capability-grants-standard
 * @internal
 */

import {
  type AgentAuthoritySql,
  type AgentToolAuthority,
  createAgentToolAuthority as createHostAuthority,
} from "@cogni/agent-grants/host";
import type { NodeAdminAuthority } from "@cogni/knowledge-store";
import { LANGGRAPH_CATALOG } from "@cogni/langgraph-graphs";
import { COGNI_SYSTEM_PRINCIPAL_USER_ID } from "@cogni/node-shared";
import type { Logger } from "pino";

export type { AgentAuthoritySql, AgentToolAuthority };

export function createAgentToolAuthority(deps: {
  sql: AgentAuthoritySql;
  nodeAdmin: NodeAdminAuthority;
  log: Logger;
  /** The node's tool contracts; the host reads each contract's id and `requires`. */
  toolBundle: readonly {
    readonly contract: {
      readonly name: string;
      readonly requires?: Parameters<
        typeof createHostAuthority
      >[0]["tools"][number]["requires"];
    };
  }[];
  ensureBillingAccount?: (userId: string) => Promise<string>;
}): AgentToolAuthority {
  return createHostAuthority({
    sql: deps.sql,
    nodeAdmin: deps.nodeAdmin,
    log: deps.log,
    tools: deps.toolBundle.map((tool) => ({
      id: tool.contract.name,
      requires: tool.contract.requires,
    })),
    graphs: Object.values(LANGGRAPH_CATALOG),
    systemUserIds: [COGNI_SYSTEM_PRINCIPAL_USER_ID],
    ensureBillingAccount: deps.ensureBillingAccount,
  });
}
