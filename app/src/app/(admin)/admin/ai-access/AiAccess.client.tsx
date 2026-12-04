// SPDX-License-Identifier: LicenseRef-PolyForm-Shield-1.0.0
// SPDX-FileCopyrightText: 2026 Cogni-DAO

/**
 * Module: `@app/(admin)/admin/ai-access/AiAccess.client`
 * Purpose: Client mount for the published `AgentAccessSection` (`@cogni/knowledge-base-ui`) over the admin AI-access route.
 * Scope: Renders the section only. Does not decide who is an admin.
 * Invariants: NON_ADMIN_SEES_NOTHING (the section renders nothing unless the route confirms `canManage`).
 * Side-effects: IO (the section's fetches to the roles route)
 * Links: src/app/api/v1/admin/ai-access/route.ts
 * @internal
 */

"use client";

import {
	AgentAccessSection,
	useApprovalFragment,
} from "@cogni/knowledge-base-ui";
import type { ReactElement } from "react";

const ENDPOINTS = {
	roles: "/api/v1/admin/ai-access",
	preview: "/api/v1/admin/ai-access/preview",
} as const;

export function AiAccessClient(): ReactElement {
	// An AI's one-time link (`/admin/ai-access#agent-request=<token>`): read once, removed from the address bar, and used to highlight the ask.
	const token = useApprovalFragment();
	return <AgentAccessSection endpoints={ENDPOINTS} token={token} />;
}
