// SPDX-License-Identifier: LicenseRef-PolyForm-Shield-1.0.0
// SPDX-FileCopyrightText: 2026 Cogni-DAO

/**
 * Module: `@app/api/v1/admin/ai-access/preview`
 * Purpose: ADMIN area. An admin who opened an AI's one-time link on `/admin/ai-access` sends its token (from the URL fragment) and gets the waiting ask back as a table row, so the page highlights it.
 * Scope: Looks the ask up; decides nothing and writes nothing. NON_DISCLOSING: a wrong-kind, used, expired or unknown token is one 404.
 * Side-effects: IO (service-role database read)
 * Links: src/app/api/v1/admin/_lib/ai-access-route.ts
 * @public
 */

import { adminRoute } from "@/app/api/v1/admin/_lib/ai-access-route";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const POST = adminRoute("admin.ai-access.preview", "preview", true);
