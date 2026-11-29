// SPDX-License-Identifier: LicenseRef-PolyForm-Shield-1.0.0
// SPDX-FileCopyrightText: 2026 Cogni-DAO

/**
 * Module: `@bootstrap/graph-knowledge-store`
 * Purpose: Bind this host's checked run facts to raw graph knowledge commits.
 * Scope: Composition only; the released adapter owns admission and durable writes.
 * Invariants: Graph-only instance; shares the existing writer session and read client.
 * Side-effects: Delegates writes to the published adapter; reads need no attribution.
 * Links: hub activity-attribution, agent-run-authority; task.0213
 * @internal
 */

import {
	attributedCommitMessage,
	type KnowledgeWriteSession,
} from "@cogni/knowledge-store";
import { DoltgresKnowledgeStoreAdapter } from "@cogni/knowledge-store/adapters/doltgres";
import { runAttribution } from "@/bootstrap/run-attribution";

export class GraphKnowledgeStore extends DoltgresKnowledgeStoreAdapter {
	override withWrite<T>(
		input: { operationId: string; message: string },
		run: (write: KnowledgeWriteSession) => Promise<T>,
	): Promise<T> {
		return super.withWrite(
			{
				...input,
				message: attributedCommitMessage(input.message, runAttribution()),
			},
			run,
		);
	}
}
