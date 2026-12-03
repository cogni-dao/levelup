// SPDX-License-Identifier: LicenseRef-PolyForm-Shield-1.0.0
// SPDX-FileCopyrightText: 2026 Cogni-DAO

/**
 * Module: `@app/api/v1/admin/ai-access`
 * Purpose: ADMIN area. A node admin, signed in, lists this node's AI (GET) and turns a permission On (POST) or Off (DELETE: revoke, or `deny: true` to dismiss an ask) from `/admin/ai-access`.
 * Scope: HTTP wiring only; node-admin gate plus the `@cogni/agent-grants/http` core. No authority logic.
 * Invariants: ADMIN_GATE, FAIL_CLOSED (non-admin 403 `authz_denied`), NODE_DECLARED_SCOPES (an undeclared scope is 400 before any write), NO_SEED_APPROVAL.
 * Side-effects: IO (service-role database read and write)
 * Links: src/app/api/v1/admin/_lib/ai-access-route.ts, https://cognidao.org/knowledge/node-capability-grants-standard
 * @public
 */

import { adminRoute } from "@/app/api/v1/admin/_lib/ai-access-route";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const GET = adminRoute("admin.ai-access.list", "list", false);
export const POST = adminRoute("admin.ai-access.on", "on", true);
export const DELETE = adminRoute("admin.ai-access.off", "off", true);
