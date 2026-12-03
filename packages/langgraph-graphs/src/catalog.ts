// SPDX-License-Identifier: LicenseRef-PolyForm-Shield-1.0.0
// SPDX-FileCopyrightText: 2025 Cogni-DAO

/**
 * Module: `@cogni/langgraph-graphs/catalog`
 * Purpose: LevelUp's one composed graph catalog: the published node catalog plus LevelUp's own graphs, with one omission.
 * Scope: Composition only, through `createNodeCatalog` (`@cogni-dao/langgraph-graphs/inproc`). Does NOT import from src/.
 * Invariants:
 *   - CATALOG_SINGLE_SOURCE_OF_TRUTH: every consumer (the provider, discovery, the access table, the dev routing) reads this one composed catalog
 *   - EXPLICIT_COMPOSITION: `add`, `narrow` and `omit` are the only ways LevelUp changes the published catalog; no spread decides which entry wins
 *   - PACKAGES_NO_SRC_IMPORTS: No imports from src/**
 * Side-effects: none
 * Links: https://node-template.cognidao.org/knowledge/graph-execution-invariants
 * @public
 */

import {
  AUTORESEARCH_REGISTRY_SWARM_GRAPH_NAME,
  AUTORESEARCH_SINGLE_LANE_GRAPH_NAME,
  AUTORESEARCH_SYNTROPY_LOOP_GRAPH_NAME,
  createAutoresearchGraph,
} from "./graphs/autoresearch/graph";
import {
  AUTORESEARCH_REGISTRY_SWARM_PROMPT,
  AUTORESEARCH_SINGLE_LANE_PROMPT,
  AUTORESEARCH_SYNTROPY_LOOP_PROMPT,
} from "./graphs/autoresearch/prompts";
import { AUTORESEARCH_TOOL_IDS } from "./graphs/autoresearch/tools";
import { BRAIN_GRAPH_NAME, createBrainGraph } from "./graphs/brain/graph";
import { BRAIN_TOOL_IDS } from "./graphs/brain/tools";
import { BROWSER_GRAPH_NAME, createBrowserGraph } from "./graphs/browser/graph";
import {
  createFrontendTesterGraph,
  FRONTEND_TESTER_GRAPH_NAME,
} from "./graphs/frontend-tester/graph";
import {
  createOperatorGraph,
  GIT_REVIEWER_GRAPH_NAME,
  OPERATING_REVIEW_GRAPH_NAME,
} from "./graphs/operator/graph";
import {
  GIT_REVIEWER_PROMPT,
  OPERATING_REVIEW_PROMPT,
} from "./graphs/operator/prompts";
import {
  GIT_REVIEWER_TOOL_IDS,
  OPERATING_REVIEW_TOOL_IDS,
} from "./graphs/operator/tools";
import { createPoetGraph, POET_GRAPH_NAME } from "./graphs/poet/graph";
import { POET_TOOL_IDS } from "./graphs/poet/tools";
import {
  createPondererGraph,
  PONDERER_GRAPH_NAME,
} from "./graphs/ponderer/graph";
import { PONDERER_TOOL_IDS } from "./graphs/ponderer/tools";
import {
  createPrReviewGraph,
  PR_REVIEW_GRAPH_NAME,
} from "./graphs/pr-review/graph";
import {
  createResearchGraph,
  RESEARCH_GRAPH_NAME,
} from "./graphs/research/graph";
import { RESEARCH_TOOL_IDS } from "./graphs/research/tools";
import {
  type CatalogEntry,
  LANGGRAPH_CATALOG as SHARED_CATALOG,
} from "@cogni/shared-langgraph-graphs";
import { createNodeCatalog } from "@cogni/shared-langgraph-graphs/inproc";

/** LevelUp's work-prioritizer reads and reports; it writes nothing (no update, no artifact record). */
const READ_ONLY_NOTE =
  "READ-ONLY ON THIS NODE: triage writes are off, so core__work_item_update and core__work_item_artifact_record are not available. Do not try to change any item. Read as above, then report in your final answer the routes, scores and cancels you would make, one line per item, with the reason for each. Reporting them satisfies the run; ignore the instruction to write.";

/**
 * Graphs that carry `requires` tools (knowledge write, EDO, schedule manage, work-item transition) act as the node's own AI: the package guard
 * opens a scoped tool only for a seeded principal that holds a live role row, which a node admin turns On at `/admin/ai-access`.
 */
const NODE_AI_PRINCIPAL = "node-ai";

const createAutoresearchCatalogEntry = (
  displayName: string,
  description: string,
  systemPrompt: string
): CatalogEntry => ({
  displayName,
  description,
  toolIds: AUTORESEARCH_TOOL_IDS as readonly string[],
  principal: NODE_AI_PRINCIPAL,
  graphFactory: createAutoresearchGraph,
  systemPrompt,
});

/**
 * LangGraph catalog - single source of truth for graph definitions.
 *
 * To add a new graph:
 * 1. Create graph factory in graphs/<name>/graph.ts
 * 2. Add entry here with boundTools and graphFactory
 * 3. Bootstrap automatically picks it up (no changes needed there)
 *
 * Per CATALOG_SINGLE_SOURCE_OF_TRUTH: graphs are defined here, not in bootstrap.
 */
const LEVELUP_GRAPHS: Readonly<Record<string, CatalogEntry>> = {
  [AUTORESEARCH_SINGLE_LANE_GRAPH_NAME]: createAutoresearchCatalogEntry(
    "Autoresearch Single Lane",
    "Karpathy-style single-lane experiment loop with Thinker, Flasher, Eval, and Judge",
    AUTORESEARCH_SINGLE_LANE_PROMPT
  ),

  [AUTORESEARCH_SYNTROPY_LOOP_GRAPH_NAME]: createAutoresearchCatalogEntry(
    "Autoresearch Syntropy Loop",
    "Knowledge-syntropy autoresearch loop with Librarian, Archivist, Curator, Thinker, Flasher, and Judge",
    AUTORESEARCH_SYNTROPY_LOOP_PROMPT
  ),

  [AUTORESEARCH_REGISTRY_SWARM_GRAPH_NAME]: createAutoresearchCatalogEntry(
    "Autoresearch Registry Swarm",
    "Registry-aware autoresearch tournament across conservative, retrieval, and topology lanes",
    AUTORESEARCH_REGISTRY_SWARM_PROMPT
  ),

  /**
   * Brain graph - code-aware assistant with repository access.
   * Uses createReactAgent with repo search and file open tools.
   */
  [BRAIN_GRAPH_NAME]: {
    displayName: "Brain",
    description: "Code-aware assistant with repository search and file access",
    principal: NODE_AI_PRINCIPAL,
    toolIds: BRAIN_TOOL_IDS,
    graphFactory: createBrainGraph,
  },

  /**
   * Poet graph - poetic AI assistant.
   * Uses createReactAgent with tool-calling loop.
   */
  [POET_GRAPH_NAME]: {
    displayName: "Poet",
    description: "Poetic AI assistant with structured verse responses",
    toolIds: POET_TOOL_IDS,
    graphFactory: createPoetGraph,
  },

  /**
   * Ponderer graph - philosophical thinker agent.
   * Same tools as poet, but with philosophical system prompt.
   */
  [PONDERER_GRAPH_NAME]: {
    displayName: "Ponderer",
    description: "Philosophical thinker with concise, profound responses",
    toolIds: PONDERER_TOOL_IDS,
    graphFactory: createPondererGraph,
  },

  /**
   * Research graph - deep research agent with web search.
   * Conducts thorough research and produces structured reports.
   */
  [RESEARCH_GRAPH_NAME]: {
    displayName: "Research",
    description: "Deep research agent with web search and report generation",
    toolIds: RESEARCH_TOOL_IDS,
    graphFactory: createResearchGraph,
  },

  /**
   * PR Review graph - single-call structured output for PR evaluation.
   * No tools — evidence is pre-fetched and passed as message content.
   */
  [PR_REVIEW_GRAPH_NAME]: {
    displayName: "PR Review",
    description:
      "Evaluates pull requests against declarative rules with structured scoring",
    toolIds: [],
    graphFactory: createPrReviewGraph,
  },

  /**
   * Browser graph - web browsing agent via Playwright MCP.
   * No native tools — all tools come from MCP servers.
   */
  [BROWSER_GRAPH_NAME]: {
    displayName: "Browser",
    description: "Web browsing agent with Playwright MCP browser access",
    toolIds: [],
    mcpServerIds: ["playwright"],
    graphFactory: createBrowserGraph,
  },

  /**
   * Frontend tester graph - QA agent that drives Playwright to verify UI behavior.
   * Navigates, interacts, screenshots, and reports pass/fail per test case.
   */
  [FRONTEND_TESTER_GRAPH_NAME]: {
    displayName: "Frontend Tester",
    description:
      "QA agent that tests web UIs via Playwright and monitors system health via Grafana",
    toolIds: [],
    mcpServerIds: ["playwright", "grafana"],
    graphFactory: createFrontendTesterGraph,
  },

  /**
   * Operating Review — periodic planner-of-record for backlog health.
   * Runs every 12h to triage, flag stuck items, and produce structured briefs.
   */
  [OPERATING_REVIEW_GRAPH_NAME]: {
    displayName: "Operating Review",
    description:
      "Periodic review — triages backlog, flags risks, produces structured briefs",
    principal: NODE_AI_PRINCIPAL,
    toolIds: OPERATING_REVIEW_TOOL_IDS as readonly string[],
    graphFactory: createOperatorGraph,
    systemPrompt: OPERATING_REVIEW_PROMPT,
  },

  /**
   * Git Reviewer — queue observer for merge-ready items.
   * Reports status based on work item metadata (no GitHub API access).
   */
  [GIT_REVIEWER_GRAPH_NAME]: {
    displayName: "Git Reviewer",
    description:
      "Queue observer — reports merge-ready item status from metadata",
    toolIds: GIT_REVIEWER_TOOL_IDS as readonly string[],
    graphFactory: createOperatorGraph,
    systemPrompt: GIT_REVIEWER_PROMPT,
  },
};

/**
 * LangGraph catalog - single source of truth for graph definitions.
 *
 * - `cogni`: the published entry, narrowed to drop the sandbox shell and the account-credit read; `createNodeCatalog` rebuilds its prompt and guidance over the composed set.
 * - `work-prioritizer`: narrowed to read-only (LevelUp does not bind the work-item write tools).
 * - `work-closeout`: omitted. It holds `core__work_item_update`, a writer LevelUp does not run.
 * - the rest: LevelUp's own graphs.
 */
export const LANGGRAPH_CATALOG = createNodeCatalog(SHARED_CATALOG, {
  add: LEVELUP_GRAPHS,
  narrow: {
    // LevelUp offers its AI no shell and binds no account-credit read: both leave the published `cogni` tool list.
    cogni: {
      removeToolIds: ["core__sandbox_shell", "core__account_credits_read"],
    },
    "work-prioritizer": {
      removeToolIds: [
        "core__work_item_update",
        "core__work_item_artifact_record",
      ],
      appendPrompt: READ_ONLY_NOTE,
    },
  },
  omit: ["work-closeout"],
});

/**
 * Type helper for catalog entry lookup (short names).
 */
export type LangGraphCatalogKeys = keyof typeof LANGGRAPH_CATALOG;

/**
 * LangGraph provider ID for namespacing.
 */
export const LANGGRAPH_PROVIDER_ID = "langgraph" as const;

/**
 * Fully-qualified graph IDs satisfying GraphId from @cogni/ai-core.
 * Per GRAPH_ID_NAMESPACED: format is ${providerId}:${graphName}
 */
export const LANGGRAPH_GRAPH_IDS = {
  cogni: `${LANGGRAPH_PROVIDER_ID}:cogni`,
  "work-prioritizer": `${LANGGRAPH_PROVIDER_ID}:work-prioritizer`,
  "autoresearch-single-lane": `${LANGGRAPH_PROVIDER_ID}:${AUTORESEARCH_SINGLE_LANE_GRAPH_NAME}`,
  "autoresearch-syntropy-loop": `${LANGGRAPH_PROVIDER_ID}:${AUTORESEARCH_SYNTROPY_LOOP_GRAPH_NAME}`,
  "autoresearch-registry-swarm": `${LANGGRAPH_PROVIDER_ID}:${AUTORESEARCH_REGISTRY_SWARM_GRAPH_NAME}`,
  brain: `${LANGGRAPH_PROVIDER_ID}:${BRAIN_GRAPH_NAME}`,
  poet: `${LANGGRAPH_PROVIDER_ID}:${POET_GRAPH_NAME}`,
  ponderer: `${LANGGRAPH_PROVIDER_ID}:${PONDERER_GRAPH_NAME}`,
  research: `${LANGGRAPH_PROVIDER_ID}:${RESEARCH_GRAPH_NAME}`,
  "pr-review": `${LANGGRAPH_PROVIDER_ID}:${PR_REVIEW_GRAPH_NAME}`,
  browser: `${LANGGRAPH_PROVIDER_ID}:${BROWSER_GRAPH_NAME}`,
  "frontend-tester": `${LANGGRAPH_PROVIDER_ID}:${FRONTEND_TESTER_GRAPH_NAME}`,
  "operating-review": `${LANGGRAPH_PROVIDER_ID}:${OPERATING_REVIEW_GRAPH_NAME}`,
  "git-reviewer": `${LANGGRAPH_PROVIDER_ID}:${GIT_REVIEWER_GRAPH_NAME}`,
} as const;

/**
 * Union type of all valid LangGraph graph IDs.
 */
export type LangGraphGraphId =
  (typeof LANGGRAPH_GRAPH_IDS)[keyof typeof LANGGRAPH_GRAPH_IDS];

/**
 * Default graph ID. Stays `poet` until a candidate chat on `langgraph:cogni` passes (task.0238); the flip is a separate change.
 */
export const DEFAULT_LANGGRAPH_GRAPH_ID = LANGGRAPH_GRAPH_IDS.poet;
