// SPDX-License-Identifier: LicenseRef-PolyForm-Shield-1.0.0
// SPDX-FileCopyrightText: 2026 Cogni-DAO

/** Published evaluation behavior composed with LevelUp's existing product policy. */
import { type CatalogBoundTool, CORE_TOOL_BUNDLE } from "@cogni/ai-tools";
import { CORE_TOOL_BUNDLE as SHARED_TOOL_BUNDLE,
  type CatalogBoundTool as SharedCatalogBoundTool,
} from "@cogni/shared-ai-tools";

const baselineIds = new Set([
  "core__goal_list", "core__work_item_query", "core__work_item_read",
  "core__knowledge_search",
  "core__knowledge_read",
  "core__knowledge_write",
  "core__edo_hypothesize",
  "core__edo_decide",
  "core__edo_record_outcome", "core__get_current_time",
  // Goal KPIs: contracts and bindings come from the published ai-tools and metrics releases.
  "core__goal_progress", "core__metric_list", "core__metric_read",
  "core__metric_history", "core__metric_compute",
]);
const localById = new Map(CORE_TOOL_BUNDLE.map((tool) => [tool.contract.name, tool]));
export const LEVELUP_SHARED_TOOL_BUNDLE = SHARED_TOOL_BUNDLE.filter((tool) => baselineIds.has(tool.contract.name)).map((shared) => {
  const local = localById.get(shared.contract.name);
  return local ? { ...shared, contract: { ...local.contract, ...shared.contract } } : shared;
});
// The local work-item transition writes state. The package guard excludes every write tool that declares no `requires`, so it declares the
// scope the published `core__work_item_update` uses: a graph acting as `node-ai` runs it once a node admin turns `work_item:transition` On.
const TRANSITION_REQUIRES = {
  scope: "work_item:transition",
  kind: "node",
  subject: "member",
  label: "Move work items between statuses",
  description: "Lets the AI change a work item's status or fields.",
} as const;
export const LEVELUP_LOCAL_TOOL_BUNDLE = CORE_TOOL_BUNDLE.filter((tool) => !baselineIds.has(tool.contract.name)).map((tool) =>
  tool.contract.name === "core__work_item_transition"
    ? ({ ...tool, contract: { ...tool.contract, requires: TRANSITION_REQUIRES } } as typeof tool)
    : tool
);
export type LevelupCatalogBoundTool = CatalogBoundTool | SharedCatalogBoundTool;
export const LEVELUP_CORE_TOOL_BUNDLE: readonly LevelupCatalogBoundTool[] = [
  ...LEVELUP_LOCAL_TOOL_BUNDLE, ...LEVELUP_SHARED_TOOL_BUNDLE,
];
