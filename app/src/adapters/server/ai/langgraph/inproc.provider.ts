// SPDX-License-Identifier: LicenseRef-PolyForm-Shield-1.0.0
// SPDX-FileCopyrightText: 2025 Cogni-DAO

/**
 * Module: `@adapters/server/ai/langgraph/inproc.provider`
 * Purpose: LevelUp's adapter over the shared in-process LangGraph provider (`@cogni-dao/langgraph-graphs/inproc`, through `@cogni/langgraph-graphs`).
 * Scope: Binds LevelUp's ports (billed completion adapter, execution scope, logger, trace id, model allow-list) to the package provider. Holds no guard,
 *   audience, denial or catalog logic. LevelUp passes no coding policy, so the sandbox shell is never offered to a run.
 * Invariants:
 *   - NO_LOCAL_PROVIDER_LOGIC: the tool guard, principal lock, terminal denial, MCP resolution and run runner live in the package; this file only wires
 *   - GRAPH_ID_NAMESPACED: graphId format is "langgraph:${graphName}"
 *   - NO_LANGCHAIN_IN_SRC: no @langchain imports
 *   - NO_CODING_POLICY: no `coding` dependency is given to the package provider, so `core__sandbox_shell` can never open
 * Side-effects: none at import
 * Links: https://node-template.cognidao.org/knowledge/inproc-provider-package-design
 * @internal
 */

import type { ToolSourcePort } from "@cogni/ai-core";
import type { CatalogBoundTool } from "@cogni/shared-ai-tools";
import {
  type AgentAuthorityPort,
  type CompletionUnitPort,
  createLangGraphInProcProvider,
  LANGGRAPH_CATALOG,
  type LangGraphCatalog,
  type Persistence,
  type ProviderLogger,
  type RunScopePort,
  type SourceContext,
} from "@cogni/langgraph-graphs";
import { trace } from "@opentelemetry/api";
import {
  getExecutionScope,
  runInScope,
} from "@/adapters/server/ai/execution-scope";
import type {
  ExecutionContext,
  GraphExecutorPort,
  GraphRunRequest,
  GraphRunResult,
  LlmToolDefinition,
} from "@/ports";
import { isModelAllowed } from "@/shared/ai/model-catalog.server";
import { makeLogger } from "@/shared/observability";

export const LANGGRAPH_PROVIDER_ID = "langgraph" as const;

/** LevelUp's billed completion adapter (`InProcCompletionUnitAdapter`), seen as the package port. */
export type CompletionUnitAdapter = CompletionUnitPort<LlmToolDefinition>;

/** What LevelUp injects. Everything the provider needs from LevelUp arrives here. */
export interface LevelupProviderWiring {
  readonly completion: CompletionUnitAdapter;
  readonly tools: ToolSourcePort;
  readonly toolBundle: readonly CatalogBoundTool[];
  readonly mcpTools?: () => Promise<ToolSourcePort | null>;
  readonly authority?: AgentAuthorityPort;
  readonly sourceContext?: (required: boolean) => Promise<SourceContext>;
  readonly persistence?: () => Promise<Persistence>;
  /** LevelUp's composed catalog (`LANGGRAPH_CATALOG`). A test passes its own. */
  readonly catalog?: LangGraphCatalog;
  readonly log?: ProviderLogger;
}

/** LevelUp's run scope (`ExecutionScope`) seen as the package's `RunScopePort`. The launcher sets `actorUserId`; that caller is the run's subject. */
const levelupRunScope: RunScopePort = {
  current() {
    const scope = getExecutionScope();
    return {
      subjectUserId: scope.subjectUserId ?? scope.actorUserId,
      accountId: scope.billing.billingAccountId,
      abortSignal: scope.abortSignal,
      runAs: (identity, fn) =>
        runInScope(
          {
            ...scope,
            ...(identity.principalId
              ? { principalId: identity.principalId }
              : {}),
            ...(identity.subjectUserId
              ? { subjectUserId: identity.subjectUserId }
              : {}),
          },
          fn
        ),
    };
  },
};

export class LangGraphInProcProvider implements GraphExecutorPort {
  readonly providerId = LANGGRAPH_PROVIDER_ID;

  constructor(private readonly wiring: LevelupProviderWiring) {}

  runGraph(req: GraphRunRequest, ctx?: ExecutionContext): GraphRunResult {
    const w = this.wiring;
    return createLangGraphInProcProvider<LlmToolDefinition>({
      catalog: w.catalog ?? LANGGRAPH_CATALOG,
      completion: w.completion,
      tools: w.tools,
      toolBundle: w.toolBundle,
      scope: levelupRunScope,
      log: w.log ?? makeLogger({ component: "LangGraphInProcProvider" }),
      isChildModelAllowed: isModelAllowed,
      traceId: () => trace.getActiveSpan()?.spanContext().traceId,
      ...(w.mcpTools && { mcpTools: w.mcpTools }),
      ...(w.sourceContext && { sourceContext: w.sourceContext }),
      ...(w.persistence && { persistence: w.persistence }),
      ...(w.authority && { authority: w.authority }),
    }).runGraph(req, ctx);
  }
}
