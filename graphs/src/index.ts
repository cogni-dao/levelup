// SPDX-License-Identifier: LicenseRef-PolyForm-Shield-1.0.0
// SPDX-FileCopyrightText: 2026 Cogni-DAO

/** Node-owned catalog composition lives in `@cogni/langgraph-graphs`; this barrel re-exports it for the app. */
export {
  DEFAULT_LANGGRAPH_GRAPH_ID,
  LANGGRAPH_CATALOG,
  LANGGRAPH_GRAPH_IDS,
} from "@cogni/langgraph-graphs";
export * from "@cogni/langgraph-graphs/graphs";
