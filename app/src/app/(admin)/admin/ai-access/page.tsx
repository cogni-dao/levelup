// SPDX-License-Identifier: LicenseRef-PolyForm-Shield-1.0.0
// SPDX-FileCopyrightText: 2026 Cogni-DAO

/**
 * Module: `@app/(admin)/admin/ai-access/page`
 * Purpose: Node-wide AI permission approvals in the admin area.
 * Scope: Server component. Access gated upstream by `(admin)/layout.tsx` (non-approver wallets redirect to /dashboard); the shared section still renders nothing unless the roles route confirms `canManage`. Adds no authority logic.
 * Side-effects: none (server render only)
 * Links: src/app/api/v1/admin/ai-access/route.ts
 * @public
 */

import type { ReactElement } from "react";

import { AiAccessClient } from "./AiAccess.client";

export default function AiAccessPage(): ReactElement {
	return (
		<div className="mx-auto w-full max-w-4xl space-y-4 p-6">
			<h1 className="font-bold text-3xl tracking-tight">AI access</h1>
			<p className="max-w-prose text-muted-foreground">
				Permissions you approve here apply to the whole node. Nothing is on until you turn it on.
			</p>
			<AiAccessClient />
		</div>
	);
}
