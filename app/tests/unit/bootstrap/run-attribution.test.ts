// SPDX-License-Identifier: LicenseRef-PolyForm-Shield-1.0.0
// SPDX-FileCopyrightText: 2026 Cogni-DAO

/**
 * Module: `@tests/unit/bootstrap/run-attribution`
 * Purpose: A graph-tool write records the run's acting identity (`principalId`) and the run; a run with no acting identity writes nothing.
 * Scope: Host bindings over real execution scope; superclass spies are local seams, not durable Dolt proof.
 * Side-effects: none
 * Links: src/bootstrap/run-attribution.ts, task.0175
 * @internal
 */

import { bindEdoToolCapability } from "@cogni/knowledge-store";
import { DoltgresKnowledgeStoreAdapter } from "@cogni/knowledge-store/adapters/doltgres";
import {
	createWorkItemWriters,
	type WorkItemArtifactDeps,
	type WorkItemQueryPort,
} from "@cogni/work-items";
import type { Sql } from "postgres";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	type ExecutionScope,
	runInScope,
} from "@/adapters/server/ai/execution-scope";
import { createWorkItemCapability } from "@/bootstrap/capabilities/work-item";
import { GraphKnowledgeStore } from "@/bootstrap/graph-knowledge-store";
import * as runBinding from "@/bootstrap/run-attribution";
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

// The released formatter is real. Only the public superclass write boundary is
// spied: candidate validation must still inspect the actual durable Dolt commit.
describe("raw graph knowledge attribution at public superclass seam", () => {
	afterEach(() => vi.restoreAllMocks());
	const makeStore = () => {
		const unsafe = vi.fn().mockResolvedValue([]);
		return {
			store: new GraphKnowledgeStore({ sql: { unsafe } as unknown as Sql }),
			unsafe,
		};
	};
	const input = {
		operationId: "opaque-operation",
		message: "knowledge: update",
	};

	it.each([
		{ subjectUserId: "S", kind: "system_scheduled" as const },
		{ subjectUserId: undefined, kind: "system_webhook" as const },
	])("forwards actor P, requester and run facts %j", async (facts) => {
		const admitted = vi
			.spyOn(DoltgresKnowledgeStoreAdapter.prototype, "withWrite")
			.mockResolvedValue("commit-result");
		const { store } = makeStore();
		const callback = vi.fn();
		const result = await runInScope(
			scope({
				principalId: "P",
				subjectUserId: facts.subjectUserId,
				runId: "run-213",
				runKind: facts.kind,
			}),
			() => store.withWrite(input, callback),
		);
		expect(result).toBe("commit-result");
		expect(admitted).toHaveBeenCalledExactlyOnceWith(
			{
				operationId: "opaque-operation",
				message: facts.subjectUserId
					? "knowledge: update by actor:P\nRequested-by: S\nRun: run-213 system_scheduled"
					: "knowledge: update by actor:P\nRun: run-213 system_webhook",
			},
			callback,
		);
		expect(admitted.mock.contexts[0]).toBe(store);
		expect(input).toEqual({
			operationId: "opaque-operation",
			message: "knowledge: update",
		});
	});

	it.each([
		{ principalId: undefined },
		{ runId: undefined },
		{ runKind: undefined },
		{ principalId: "forged\nactor" },
	])(
		"refuses incomplete or invalid host facts before admission %j",
		(missing) => {
			const admitted = vi.spyOn(
				DoltgresKnowledgeStoreAdapter.prototype,
				"withWrite",
			);
			const { store } = makeStore();
			const callback = vi.fn();
			expect(() =>
				runInScope(
					scope({
						principalId: "P",
						subjectUserId: "S",
						runId: "run-213",
						runKind: "user_immediate",
						...missing,
					}),
					() => store.withWrite(input, callback),
				),
			).toThrow();
			expect(admitted).not.toHaveBeenCalled();
			expect(callback).not.toHaveBeenCalled();
		},
	);

	it("keeps inherited reads available without requesting attribution", async () => {
		const attribution = vi.spyOn(runBinding, "runAttribution");
		const admitted = vi.spyOn(
			DoltgresKnowledgeStoreAdapter.prototype,
			"withWrite",
		);
		const { store, unsafe } = makeStore();
		expect(await store.getKnowledge("entry-213")).toBeNull();
		expect(unsafe).toHaveBeenCalledOnce();
		expect(attribution).not.toHaveBeenCalled();
		expect(admitted).not.toHaveBeenCalled();
	});
});
