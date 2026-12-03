// SPDX-License-Identifier: LicenseRef-PolyForm-Shield-1.0.0
// SPDX-FileCopyrightText: 2025 Cogni-DAO

/**
 * Module: `@scripts/db/migrate`
 * Purpose: Per-node Postgres migrator entry (Deployment initContainer). Runs the shared @cogni-dao/node-migrator CLI.
 * Scope: Entry shim only. All behavior (advisory lock, divergence refuse/report, explicit candidate-a reset, receipt) lives in the package.
 * Invariants: NODE_NAME + DATABASE_URL from env; argv[2] migrations dir.
 * Side-effects: IO (via the package).
 * Links: https://cognidao.org/knowledge/candidate-database-divergence, https://cognidao.org/work/items/task.5507
 * @internal
 */

import "@cogni-dao/node-migrator/cli";
