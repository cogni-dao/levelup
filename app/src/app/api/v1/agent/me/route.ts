// SPDX-License-Identifier: LicenseRef-PolyForm-Shield-1.0.0
// SPDX-FileCopyrightText: 2026 Cogni-DAO

/**
 * Module: `@app/api/v1/agent/me`
 * Purpose: The self-check. Any caller, session or bearer, reads who it is: its bound wallets, whether the node-admin
 *   check passes, and its live grants.
 * Scope: Read-only, own data. Delegates every decision to the agent authority; decides nothing itself.
 * Invariants:
 *   - ONE_ADMIN_CHECK: `isAdmin` uses the container's `agentAuthority` on the caller's bound wallets.
 *   - OWN_DATA_ONLY: the caller's own user id is the only input; the response names no other principal.
 *   - FAIL_CLOSED_NON_DISCLOSING: a store or admin outage is 503 `authz_unavailable`, never a partial answer.
 * Side-effects: IO (service-role database reads)
 * Links: https://node-template.cognidao.org/knowledge/identity-north-star-design
 * @public
 */

import { agentMeHttp } from "@cogni/agent-grants/http";
import { NextResponse } from "next/server";
import { getSessionUser } from "@/app/_lib/auth/session";
import { getContainer } from "@/bootstrap/container";
import { wrapRouteHandlerWithLogging } from "@/bootstrap/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const GET = wrapRouteHandlerWithLogging(
	{ routeId: "agent.me", auth: { mode: "required", getSessionUser } },
	async (ctx, request, sessionUser) => {
		const authz = request.headers.get("authorization") ?? "";
		const via = authz.toLowerCase().startsWith("bearer ")
			? "bearer"
			: "session";
		const result = await agentMeHttp(
			{
				onUnavailable: (routeId, error) =>
					ctx.log.error(
						{
							event: "agent.roles.unavailable",
							routeId,
							errorName: error instanceof Error ? error.name : "unknown",
						},
						"agent.roles.unavailable",
					),
			},
			{
				userId: sessionUser.id,
				via,
				authority: getContainer().agentAuthority,
			},
		);
		return NextResponse.json(result.body, {
			status: result.status,
			headers: result.headers,
		});
	},
);
