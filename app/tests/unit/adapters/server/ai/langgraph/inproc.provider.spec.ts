// SPDX-License-Identifier: LicenseRef-PolyForm-Shield-1.0.0
// SPDX-FileCopyrightText: 2025 Cogni-DAO

/**
 * Module: `@tests/unit/adapters/server/ai/langgraph/inproc.provider`
 * Purpose: Wiring tests for LevelUp's adapter over the shared in-process provider (`@cogni-dao/langgraph-graphs/inproc`).
 * Scope: Verifies adapter.executeCompletionUnit is called correctly and events reflect adapter stream; that the published `cogni` graph answers through the
 *   package provider; that the sandbox shell is never offered; and that LevelUp's own graphs stay in the composed catalog. Does NOT call an LLM.
 * Invariants:
 *   - Valid graphId: events reflect adapter stream
 *   - Invalid graphId: emits client error (not_found), done is last
 *   - NO_SHELL: `core__sandbox_shell` is in no catalog entry and no run is given a coding policy
 * Side-effects: none (all mocked)
 * Links: inproc.provider.ts, https://node-template.cognidao.org/knowledge/graph-execution-invariants
 * @internal
 */

import type { AiEvent, ToolSourcePort } from "@cogni/ai-core";
import { toBoundToolRuntime } from "@cogni/ai-tools";
import {
  LANGGRAPH_CATALOG,
  resolveNodeSourceContext,
} from "@cogni/langgraph-graphs";
import { toBoundToolRuntime as toSharedBoundToolRuntime } from "@cogni/shared-ai-tools";
import { describe, expect, it, vi } from "vitest";

import { runInScope } from "@/adapters/server/ai/execution-scope";
import type {
  CompletionUnitAdapter,
  LevelupProviderWiring,
} from "@/adapters/server/ai/langgraph/inproc.provider";
import { LangGraphInProcProvider } from "@/adapters/server/ai/langgraph/inproc.provider";
import {
  LEVELUP_CORE_TOOL_BUNDLE,
  LEVELUP_LOCAL_TOOL_BUNDLE,
  LEVELUP_SHARED_TOOL_BUNDLE,
} from "@/bootstrap/ai/evaluation-baseline";
import type { GraphRunRequest } from "@/ports";

// The package provider reads `requires`, `effect` and `secretArgs` from the bundle's contracts.
const TOOL_BUNDLE =
  LEVELUP_CORE_TOOL_BUNDLE as unknown as LevelupProviderWiring["toolBundle"];

/** An authority whose store holds no role rows: a principal resolves, no `requires` tool opens. */
const EMPTY_AUTHORITY: NonNullable<LevelupProviderWiring["authority"]> = {
  resolvePrincipal: async (slug) => `principal-${slug}`,
  guardDeps: {
    withStore: async (fn: (store: unknown) => unknown) =>
      fn({
        hasLiveRole: async () => false,
        liveScopes: async () => [],
        hasLiveAccountGrant: async () => false,
        liveAccountScopes: async () => [],
      }),
    adminCheck: async () => "denied",
  } as unknown as NonNullable<
    LevelupProviderWiring["authority"]
  >["guardDeps"],
};

/** A signed-in chat caller: the run's subject. Without one the provider treats a run as unattended. */
const CHAT_USER = "user-1";

const TEST_SCOPE = {
  billing: {
    billingAccountId: "test-billing",
    virtualKeyId: "test-vkey",
  },
  usageSource: "litellm" as const,
};

// ─────────────────────────────────────────────────────────────────────────────
// Test Helpers
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Collect all events from stream into array.
 */
async function collectEvents(
  stream: AsyncIterable<AiEvent>,
  scope: { actorUserId?: string } = {}
): Promise<AiEvent[]> {
  return runInScope({ ...TEST_SCOPE, ...scope }, async () => {
    const events: AiEvent[] = [];
    for await (const event of stream) {
      events.push(event);
    }
    return events;
  });
}

/**
 * Create a mock CompletionUnitAdapter with controlled event stream.
 */
function createMockAdapter(options?: {
  events?: AiEvent[];
  finalResult?: {
    ok: boolean;
    content?: string;
    requestId?: string;
    usage?: { promptTokens: number; completionTokens: number };
    finishReason?: string;
    error?: string;
  };
}): CompletionUnitAdapter {
  const events = options?.events ?? [
    { type: "text_delta" as const, delta: "Test" },
  ];

  const finalResult = options?.finalResult ?? {
    ok: true,
    requestId: "test-req",
    usage: { promptTokens: 10, completionTokens: 5 },
    finishReason: "stop",
  };

  return {
    executeCompletionUnit: vi.fn().mockReturnValue({
      stream: (async function* () {
        for (const event of events) {
          yield event;
        }
      })(),
      final: Promise.resolve(finalResult),
    }),
  };
}

/**
 * Create a mock ToolSourcePort over the node's tool bundle with stub implementations.
 *
 * NOTE: This uses stub bindings over the node bundle intentionally for unit test isolation.
 * The stack test (tests/stack/ai/metrics-tool.stack.test.ts) validates real
 * capability bindings via container.toolSource with injected MetricsCapability.
 */
function createMockToolSource(): ToolSourcePort {
  // The node's real tool surface: local contracts plus the published ones, each with its own runtime compiler (Zod 3 / Zod 4).
  const runtimeMap = new Map([
    ...LEVELUP_LOCAL_TOOL_BUNDLE.map(
      (tool) => [tool.contract.name, toBoundToolRuntime(tool)] as const
    ),
    ...LEVELUP_SHARED_TOOL_BUNDLE.map(
      (tool) => [tool.contract.name, toSharedBoundToolRuntime(tool)] as const
    ),
  ]);

  return {
    getBoundTool: (toolId: string) => runtimeMap.get(toolId),
    listToolSpecs: () => Array.from(runtimeMap.values()).map((t) => t.spec),
    hasToolId: (toolId: string) => runtimeMap.has(toolId),
  };
}

/**
 * Create a minimal GraphRunRequest for testing.
 */
function createTestRequest(
  overrides?: Partial<GraphRunRequest>
): GraphRunRequest {
  return {
    runId: "test-run-id",
    messages: [{ role: "user", content: "Hello" }],
    modelRef: { providerKey: "platform", modelId: "test-model" },
    graphId: "langgraph:poet",
    ...overrides,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Wiring Tests
// ─────────────────────────────────────────────────────────────────────────────

describe("LangGraphInProcProvider", () => {
  describe("valid graphId", () => {
    it("calls adapter.executeCompletionUnit and emits events reflecting adapter stream", async () => {
      await runInScope(TEST_SCOPE, async () => {
        const adapterEvents: AiEvent[] = [
          { type: "text_delta", delta: "Hello " },
          { type: "text_delta", delta: "World" },
        ];
        const mockAdapter = createMockAdapter({ events: adapterEvents });
        const mockToolSource = createMockToolSource();
        const provider = new LangGraphInProcProvider({
          completion: mockAdapter,
          tools: mockToolSource,
          toolBundle: TOOL_BUNDLE,
          authority: EMPTY_AUTHORITY,
        });

        const request = createTestRequest({ graphId: "langgraph:poet" });
        const { stream, final } = provider.runGraph(request);

        const events = await collectEvents(stream);
        const result = await final;

        // Adapter should be called
        expect(mockAdapter.executeCompletionUnit).toHaveBeenCalled();

        // Events should flow from adapter through runner
        // Note: runner adds assistant_final and done
        const textDeltas = events.filter((e) => e.type === "text_delta");
        expect(textDeltas.length).toBeGreaterThan(0);

        // Terminal events present
        const assistantFinals = events.filter(
          (e) => e.type === "assistant_final"
        );
        const dones = events.filter((e) => e.type === "done");
        expect(assistantFinals).toHaveLength(1);
        expect(dones).toHaveLength(1);

        // done is last
        expect(events[events.length - 1]).toEqual({ type: "done" });

        // Result reflects success
        expect(result.ok).toBe(true);
      });
    });
  });

  describe("invalid graphId", () => {
    it("emits not_found error then done for unknown graph (REQ1)", async () => {
      await runInScope(TEST_SCOPE, async () => {
        const mockAdapter = createMockAdapter();
        const mockToolSource = createMockToolSource();
        const provider = new LangGraphInProcProvider({
          completion: mockAdapter,
          tools: mockToolSource,
          toolBundle: TOOL_BUNDLE,
          authority: EMPTY_AUTHORITY,
        });

        // Request with graph not in catalog
        const request = createTestRequest({
          graphId: "langgraph:nonexistent_graph",
        });
        const { stream, final } = provider.runGraph(request);

        const events = await collectEvents(stream);
        const result = await final;

        // Should NOT call adapter
        expect(mockAdapter.executeCompletionUnit).not.toHaveBeenCalled();

        // Should emit error (client error, not 'internal')
        const errors = events.filter((e) => e.type === "error");
        expect(errors).toHaveLength(1);
        // Per REQ1: assert client error code, not 'internal'
        expect(errors[0]).toEqual({ type: "error", error: "not_found" });

        // done must be last
        const dones = events.filter((e) => e.type === "done");
        expect(dones).toHaveLength(1);
        expect(events[events.length - 1]).toEqual({ type: "done" });

        // Result reflects failure
        expect(result.ok).toBe(false);
        expect(result.error).toBe("not_found");
      });
    });

    it("emits invalid_request error for malformed graphId", async () => {
      await runInScope(TEST_SCOPE, async () => {
        const mockAdapter = createMockAdapter();
        const mockToolSource = createMockToolSource();
        const provider = new LangGraphInProcProvider({
          completion: mockAdapter,
          tools: mockToolSource,
          toolBundle: TOOL_BUNDLE,
          authority: EMPTY_AUTHORITY,
        });

        // Request with wrong provider prefix
        const request = createTestRequest({
          graphId: "wrong_provider:poet",
        });
        const { stream, final } = provider.runGraph(request);

        const events = await collectEvents(stream);
        const result = await final;

        // Should NOT call adapter
        expect(mockAdapter.executeCompletionUnit).not.toHaveBeenCalled();

        // Should emit error
        const errors = events.filter((e) => e.type === "error");
        expect(errors).toHaveLength(1);
        // Per REQ1: client error for malformed input
        expect(errors[0]).toEqual({ type: "error", error: "invalid_request" });

        // done must be last
        expect(events[events.length - 1]).toEqual({ type: "done" });

        // Result reflects failure
        expect(result.ok).toBe(false);
      });
    });
  });

  describe("the published cogni graph", () => {
    it("answers a chat through the package provider with the node-ai principal resolved", async () => {
      await runInScope({ ...TEST_SCOPE, actorUserId: CHAT_USER }, async () => {
        const resolvePrincipal = vi.fn(EMPTY_AUTHORITY.resolvePrincipal);
        const mockAdapter = createMockAdapter({
          events: [{ type: "text_delta", delta: "Hi from cogni" }],
          finalResult: {
            ok: true,
            content: "Hi from cogni",
            usage: { promptTokens: 10, completionTokens: 5 },
            finishReason: "stop",
          },
        });
        const provider = new LangGraphInProcProvider({
          completion: mockAdapter,
          tools: createMockToolSource(),
          toolBundle: TOOL_BUNDLE,
          authority: { ...EMPTY_AUTHORITY, resolvePrincipal },
          sourceContext: (required) =>
            resolveNodeSourceContext(
              required,
              "levelup-test",
              "https://levelup.example",
              "Test mission",
              "sha",
              { listGoverningIndex: async () => [] }
            ),
        });

        const { stream, final } = provider.runGraph(
          createTestRequest({ graphId: "langgraph:cogni" })
        );
        const events = await collectEvents(stream, { actorUserId: CHAT_USER });
        const result = await final;

        expect(resolvePrincipal).toHaveBeenCalledWith("node-ai");
        expect(mockAdapter.executeCompletionUnit).toHaveBeenCalled();
        expect(events.filter((e) => e.type === "error")).toEqual([]);
        expect(events[events.length - 1]).toEqual({ type: "done" });
        expect(result.ok).toBe(true);
      });
    });

    it("is denied cleanly, with no model call, when no authority is wired", async () => {
      await runInScope(TEST_SCOPE, async () => {
        const mockAdapter = createMockAdapter();
        const provider = new LangGraphInProcProvider({
          completion: mockAdapter,
          tools: createMockToolSource(),
          toolBundle: TOOL_BUNDLE,
        });
        const { stream, final } = provider.runGraph(
          createTestRequest({ graphId: "langgraph:cogni" })
        );
        await collectEvents(stream).catch(() => []);
        const result = await final;
        expect(mockAdapter.executeCompletionUnit).not.toHaveBeenCalled();
        expect(result.ok).toBe(false);
      });
    });
  });

  describe("the composed catalog", () => {
    it("is fully backed by the node's tool bundle: every native tool id of every graph exists", () => {
      const bundled = new Set(
        LEVELUP_CORE_TOOL_BUNDLE.map((tool) => tool.contract.name)
      );
      const missing = Object.entries(LANGGRAPH_CATALOG).flatMap(
        ([name, entry]) =>
          entry.toolIds
            .filter((id) => !bundled.has(id))
            .map((id) => `${name}: ${id}`)
      );
      expect(missing).toEqual([]);
    });

    it("never offers the sandbox shell or the account-credit read to any graph", () => {
      for (const [name, entry] of Object.entries(LANGGRAPH_CATALOG)) {
        expect(entry.toolIds, name).not.toContain("core__sandbox_shell");
        expect(entry.toolIds, name).not.toContain("core__account_credits_read");
      }
    });

    it("gives every graph that carries a scoped or write tool a principal, so an admin grant can open it", () => {
      const scoped = new Set(
        LEVELUP_CORE_TOOL_BUNDLE.filter(
          (tool) =>
            (tool.contract as { requires?: unknown }).requires !== undefined ||
            tool.contract.effect !== "read_only"
        ).map((tool) => tool.contract.name)
      );
      const without = Object.entries(LANGGRAPH_CATALOG)
        .filter(
          ([, entry]) =>
            entry.toolIds.some((id) => scoped.has(id)) && !entry.principal
        )
        .map(([name]) => name);
      expect(without).toEqual([]);
      for (const name of [
        "brain",
        "operating-review",
        "autoresearch-single-lane",
        "autoresearch-syntropy-loop",
        "autoresearch-registry-swarm",
      ])
        expect(LANGGRAPH_CATALOG[name]?.principal, name).toBe("node-ai");
    });

    it("keeps LevelUp's own graphs beside the published cogni and work-prioritizer", () => {
      const names = Object.keys(LANGGRAPH_CATALOG);
      expect(names).toEqual(
        expect.arrayContaining([
          "cogni",
          "work-prioritizer",
          "poet",
          "ponderer",
          "brain",
          "research",
          "pr-review",
          "operating-review",
        ])
      );
      expect(names).not.toContain("work-closeout");
    });
  });
});
