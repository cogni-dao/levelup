// SPDX-License-Identifier: LicenseRef-PolyForm-Shield-1.0.0
// SPDX-FileCopyrightText: 2026 Cogni-DAO

/**
 * Module: `@app/api/v1/admin/_lib/ai-access-route`
 * Purpose: The route builder of the admin AI-access table and its preview: node-admin auth first, then one `@cogni/agent-grants/http` core over `container.agentAuthority`.
 * Scope: Next-side wiring only. Every status and body come from the package core; the decision is the package's `canApprove`.
 * Invariants:
 *   - ADMIN_GATE: a signed-in caller whose wallet is a ledger approver (the same gate as `(admin)/layout.tsx` and the attribution write routes); else 403.
 *   - COOKIE_WRITES_ARE_SAME_ORIGIN: a session write must carry an Origin whose host is the public host (`x-forwarded-host`, else `host`); a bearer is not a cookie.
 *   - NO_SEED_APPROVAL: roles are turned On only by an admin's click here; no migration approves one.
 * Side-effects: IO (service-role database read and write through the authority)
 * @internal
 */

import { adminAiAccessHttp } from "@cogni/agent-grants/http";
import { AGENT_HOST_EVENTS } from "@cogni/agent-grants/host";
import { NextResponse } from "next/server";

import { getSessionUser } from "@/app/_lib/auth/session";
import { getContainer } from "@/bootstrap/container";
import { wrapRouteHandlerWithLogging } from "@/bootstrap/http";
import { isLedgerApprover } from "@/shared/config";

const refuse = (error: string, status: number): NextResponse =>
	NextResponse.json(
		{ error },
		{ status, headers: { "cache-control": "no-store" } },
	);

function isPublicOrigin(request: Request): boolean {
	const origin = request.headers.get("origin");
	const host =
		request.headers.get("x-forwarded-host") ?? request.headers.get("host");
	if (!origin || !host) return false;
	try {
		return new URL(origin).host === host;
	} catch {
		return false;
	}
}

/** An admin AI-access route. */
export function adminRoute(
	routeId: string,
	call: "list" | "on" | "off" | "preview",
	withBody: boolean,
) {
	return wrapRouteHandlerWithLogging(
		{ routeId, auth: { mode: "required", getSessionUser } },
		async (ctx, request, sessionUser) => {
			if (!sessionUser?.walletAddress || !isLedgerApprover(sessionUser.walletAddress))
				return refuse("authz_denied", 403);
			const viaBearer = request.headers
				.get("authorization")
				?.toLowerCase()
				.startsWith("bearer ");
			if (!viaBearer && request.method !== "GET" && !isPublicOrigin(request))
				return refuse("authz_denied", 403);

			const authority = getContainer().agentAuthority;
			// The admin proof rides in `admin`: only this gate makes one.
			const me = {
				userId: sessionUser.id,
				admin: Object.freeze({ userId: sessionUser.id }),
			};
			const body = withBody
				? await request.json().catch(() => undefined)
				: undefined;
			const response = await adminAiAccessHttp(
				{
					onUnavailable: (id, error) =>
						ctx.log.error(
							{
								event: AGENT_HOST_EVENTS.rolesUnavailable,
								routeId: id,
								errorName: error instanceof Error ? error.name : "unknown",
							},
							AGENT_HOST_EVENTS.rolesUnavailable,
						),
				},
				call,
				{
					...(withBody ? { body } : {}),
					calls: {
						list: () => authority.listNodeAi(),
						on: async ({ ref, scope }) => {
							const r = await authority.grantRole({ ...ref, scope, me });
							return { principalUserId: r.principalUserId, changed: r.created };
						},
						off: async ({ ref, scope }) => {
							const r = await authority.revokeRole({ ...ref, scope, me });
							return { principalUserId: r.principalUserId, changed: r.revoked };
						},
						dismiss: async ({ ref, scope }) => {
							const r = await authority.denyRequest({ ...ref, scope, me });
							return { principalUserId: r.principalUserId, changed: r.denied };
						},
						preview: (token) => authority.previewAsk({ token, resource: "node" }),
					},
				},
			);
			return NextResponse.json(response.body, {
				status: response.status,
				headers: response.headers,
			});
		},
	);
}
