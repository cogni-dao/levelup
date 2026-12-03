// SPDX-License-Identifier: LicenseRef-PolyForm-Shield-1.0.0
// SPDX-FileCopyrightText: 2026 Cogni-DAO

/**
 * Module: `@tests/unit/app/admin-ai-access-route`
 * Purpose: Handler-level authz for `/api/v1/admin/ai-access`, the route that turns this node's AI permissions On and Off.
 * Scope: The real route handlers and the real package `adminAiAccessHttp`; the session, the approver roster, the container and the route wrapper are the only fakes.
 * Invariants: ADMIN_GATE (a non-approver is 403 on read and write, with no authority call), COOKIE_WRITES_ARE_SAME_ORIGIN, a bearer needs no Origin.
 * Side-effects: none
 * Links: src/app/api/v1/admin/_lib/ai-access-route.ts
 * @internal
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const io = vi.hoisted(() => ({
  user: vi.fn(),
  isApprover: vi.fn(),
  grantRole: vi.fn(),
  revokeRole: vi.fn(),
  listNodeAi: vi.fn(),
}));

vi.mock("@/app/_lib/auth/session", () => ({
  getSessionUser: () => io.user(),
}));
vi.mock("@/shared/config", () => ({
  isLedgerApprover: (wallet: string) => io.isApprover(wallet),
}));
vi.mock("@/bootstrap/container", () => ({
  getContainer: () => ({
    agentAuthority: {
      listNodeAi: io.listNodeAi,
      grantRole: io.grantRole,
      revokeRole: io.revokeRole,
      denyRequest: vi.fn(),
      previewAsk: vi.fn(),
    },
  }),
}));
// The wrapper owns session resolution (401 when required and absent), logging and rate limits; the handler under test is the function it wraps.
vi.mock("@/bootstrap/http", () => ({
  wrapRouteHandlerWithLogging:
    (
      cfg: { auth: { getSessionUser: () => Promise<unknown> } },
      handler: (
        ctx: unknown,
        req: Request,
        user: unknown
      ) => Promise<Response>
    ) =>
    async (req: Request) => {
      const user = await cfg.auth.getSessionUser();
      if (!user)
        return Response.json({ error: "unauthorized" }, { status: 401 });
      return handler({ log: { error: vi.fn(), info: vi.fn() } }, req, user);
    },
}));

import { DELETE, GET, POST } from "@/app/api/v1/admin/ai-access/route";

const url = "http://0.0.0.0:3000/api/v1/admin/ai-access";
const body = JSON.stringify({ principal: "node-ai", scope: "knowledge:write" });
const post = (headers: Record<string, string> = {}) =>
  new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body,
  });
const PUBLIC = { origin: "https://levelup.example", host: "levelup.example" };

beforeEach(() => {
  vi.clearAllMocks();
  io.user.mockResolvedValue({ id: "admin-fixture", walletAddress: "0xadmin" });
  io.isApprover.mockReturnValue(true);
  io.listNodeAi.mockResolvedValue({ permissions: [], more: 0 });
  io.grantRole.mockResolvedValue({ principalUserId: "p", created: true });
  io.revokeRole.mockResolvedValue({ principalUserId: "p", revoked: true });
});

describe("/api/v1/admin/ai-access authz", () => {
  it("401s with no session, before any authority call", async () => {
    io.user.mockResolvedValue(null);
    expect((await GET(new Request(url))).status).toBe(401);
    expect(io.listNodeAi).not.toHaveBeenCalled();
  });

  it("403s a signed-in non-admin on read and on write, with no authority call", async () => {
    io.isApprover.mockReturnValue(false);
    const read = await GET(new Request(url));
    const write = await POST(post(PUBLIC));
    expect(read.status).toBe(403);
    expect(write.status).toBe(403);
    expect(await write.json()).toEqual({ error: "authz_denied" });
    expect(io.listNodeAi).not.toHaveBeenCalled();
    expect(io.grantRole).not.toHaveBeenCalled();
  });

  it("403s a signed-in caller with no wallet", async () => {
    io.user.mockResolvedValue({ id: "no-wallet", walletAddress: null });
    expect((await GET(new Request(url))).status).toBe(403);
    expect(io.listNodeAi).not.toHaveBeenCalled();
  });

  it.each([
    ["a foreign Origin", { origin: "https://evil.example", host: "levelup.example" }],
    ["no Origin", { host: "levelup.example" }],
  ])("refuses a cookie write with %s", async (_name, headers) => {
    expect((await POST(post(headers))).status).toBe(403);
    expect(io.grantRole).not.toHaveBeenCalled();
    const off = await DELETE(
      new Request(url, { method: "DELETE", headers, body })
    );
    expect(off.status).toBe(403);
    expect(io.revokeRole).not.toHaveBeenCalled();
  });

  it("lets an admin turn a permission On from the public origin, and a bearer admin write without an Origin", async () => {
    const session = await POST(
      post({
        origin: "https://levelup.example",
        "x-forwarded-host": "levelup.example",
        host: "0.0.0.0:3000",
      })
    );
    expect(session.status).toBe(200);
    expect(io.grantRole).toHaveBeenCalledWith(
      expect.objectContaining({
        principalSlug: "node-ai",
        scope: "knowledge:write",
        me: expect.objectContaining({ userId: "admin-fixture" }),
      })
    );
    const bearer = await POST(post({ authorization: "Bearer cogni_ag_sk_v1_x" }));
    expect(bearer.status).toBe(200);
    expect(io.grantRole).toHaveBeenCalledTimes(2);
  });
});
