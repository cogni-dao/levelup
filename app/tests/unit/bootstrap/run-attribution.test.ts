// SPDX-License-Identifier: LicenseRef-PolyForm-Shield-1.0.0
// SPDX-FileCopyrightText: 2026 Cogni-DAO

/**
 * Module: `@tests/unit/bootstrap/run-attribution`
 * Purpose: A graph-tool write records the run's acting identity (`principalId`) and the run; a run with no acting identity writes nothing.
 * Scope: This node's binding of the package builders over a real execution scope. Does not touch stores or routes.
 * Side-effects: none
 * Links: src/bootstrap/run-attribution.ts, task.0175
 * @internal
 */

import { bindEdoToolCapability } from "@cogni/knowledge-store";
import {
	createWorkItemWriters,
	type WorkItemArtifactDeps,
	type WorkItemQueryPort,
} from "@cogni/work-items";
import { describe, expect, it, vi } from "vitest";
import {
	type ExecutionScope,
	runInScope,
} from "@/adapters/server/ai/execution-scope";
import { createWorkItemCapability } from "@/bootstrap/capabilities/work-item";
import {
	runAttribution,
	runAttributionScope,
} from "@/bootstrap/run-attribution";

const scope = (extra: Partial<ExecutionScope>): ExecutionScope =>
	({
		billing: {},
		llmService: {},
		usageSource: "litellm",
		...extra,
	}) as ExecutionScope;

describe("run attribution binding", () => {
	it("names catalog actor separately from requester and scheduled run", () => {
		const attribution = runInScope(
			scope({
				principalId: "agent-1",
				actorUserId: "human-1",
				subjectUserId: "human-1",
				runId: "run-1",
				runKind: "system_scheduled",
			}),
			() => runAttribution(),
		);
		expect(attribution).toEqual({
			actor: "agent-1",
			requestedBy: "human-1",
			run: { id: "run-1", kind: "system_scheduled" },
		});
	});

	it("a run with no acting identity writes nothing", () => {
		expect(() =>
			runInScope(
				scope({
					actorUserId: "requester",
					subjectUserId: "requester",
					runId: "run-1",
					runKind: "user_immediate",
				}),
				() => runAttribution(),
			),
		).toThrow(/no acting principal/);
	});

	it.each([{ runId: "run-1" }, { runKind: "user_immediate" as const }, {}])(
		"refuses incomplete run facts %j across real writer bindings, preserving reads",
		async (run) => {
			const patch = vi.fn();
			const insert = vi.fn();
			const list = vi.fn().mockResolvedValue({ items: [] });
			const writers = createWorkItemWriters({
				log: { info: vi.fn(), warn: vi.fn() },
				scope: runAttributionScope,
				traceId: () => undefined,
				store: () => ({ patch }),
				artifacts: () =>
					({
						items: { get: vi.fn() },
						artifacts: { insert },
					}) as unknown as WorkItemArtifactDeps,
			});
			const work = createWorkItemCapability({
				workItemQuery: { list } as unknown as WorkItemQueryPort,
				backlogWriter: writers.backlogWriter,
				artifactWriter: writers.artifacts,
			});
			const edoStore = {
				hypothesize: vi.fn(),
				decide: vi.fn(),
				recordOutcome: vi.fn(),
				getChain: vi.fn().mockResolvedValue({ chain: [] }),
			};
			const edo = bindEdoToolCapability(edoStore, runAttribution);
			const entry = {
				id: "entry-1",
				domain: "mission",
				title: "Example",
				content: "Evidence",
				sourceType: "agent" as const,
			};
			await runInScope(
				scope({ principalId: "agent-1", subjectUserId: "requester", ...run }),
				async () => {
					await expect(
						work.patch({
							id: "task.9500",
							reason: "Exercise graph write",
							set: { summary: "Changed" },
						}),
					).rejects.toThrow(/run id and kind/);
					await expect(
						work.recordArtifact?.({
							id: "task.9500",
							body: {
								kind: "triage",
								verdict: "design",
								subject: "work:task.9500",
							},
						}),
					).rejects.toThrow(/run id and kind/);
					await expect(
						edo.hypothesize({ ...entry, evaluateAt: new Date("2026-12-01") }),
					).rejects.toThrow(/run id and kind/);
					await expect(
						edo.decide({
							...entry,
							derivesFromHypothesisId: "hypothesis-1",
							confidencePct: 70,
						}),
					).rejects.toThrow(/run id and kind/);
					await expect(
						edo.recordOutcome({
							...entry,
							hypothesisId: "hypothesis-1",
							edge: "validates",
						}),
					).rejects.toThrow(/run id and kind/);
					expect(await work.query({})).toEqual([]);
					expect(await edo.getChain({ rootId: "hypothesis-1" })).toEqual({
						chain: [],
					});
				},
			);
			for (const mutation of [
				patch,
				insert,
				edoStore.hypothesize,
				edoStore.decide,
				edoStore.recordOutcome,
			])
				expect(mutation).not.toHaveBeenCalled();
			expect(list).toHaveBeenCalledOnce();
			expect(edoStore.getChain).toHaveBeenCalledOnce();
		},
	);
});
