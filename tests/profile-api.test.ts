import { describe, expect, it, vi } from "vitest";
import { createApiHandler } from "../src/http-api.js";
import type { Db } from "../src/booking-service.js";

const userId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

function handler(dbOverrides: Record<string, unknown> = {}, authenticated = true) {
  const db = {
    user: { findUnique: vi.fn() },
    avatar: { findMany: vi.fn().mockResolvedValue([]) },
    ...dbOverrides,
  } as unknown as Db;
  const handle = createApiHandler({
    db,
    getSession: vi.fn(async () => authenticated ? { userId } : null),
  });
  return { handle, db };
}

describe("passenger profile API", () => {
  it("requires authentication to read the current profile", async () => {
    const { handle } = handler({}, false);
    await expect(handle({ method: "GET", url: "/api/me/profile" }))
      .resolves.toMatchObject({ status: 401 });
  });

  it("returns only the current user's profile fields and active avatars", async () => {
    const { handle, db } = handler({
      user: {
        findUnique: vi.fn().mockResolvedValue({
          status: "ACTIVE",
          username: "road_captain",
          displayName: "Road Captain",
          avatarId: null,
          profileCompletedAt: null,
          email: "private@example.com",
          id: userId,
        }),
      },
      avatar: { findMany: vi.fn().mockResolvedValue([{ id: "avatar-id", name: "Road Captain", imageUrl: "/avatars/passenger-01.webp" }]) },
    });
    const result = await handle({ method: "GET", url: "/api/me/profile" });
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({
      profile: { username: "road_captain", displayName: "Road Captain", avatarId: null, profileCompletedAt: null },
      avatars: [{ name: "Road Captain", imageUrl: "/avatars/passenger-01.webp" }],
    });
    expect(JSON.stringify(result.body)).not.toContain("private@example.com");
    expect(db.user.findUnique).toHaveBeenCalledOnce();
  });

  it("rejects overposted fields instead of silently accepting them", async () => {
    const { handle } = handler();
    const result = await handle({
      method: "PATCH",
      url: "/api/me/profile",
      body: {
        username: "road_captain",
        avatarId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        role: "ADMIN",
      },
    });
    expect(result.status).toBe(400);
    expect(result.body).toMatchObject({ error: { code: "INVALID_BODY" } });
  });

  it("blocks authenticated booking actions until the profile is complete", async () => {
    const { handle, db } = handler({
      user: {
        findUnique: vi.fn().mockResolvedValue({ status: "ACTIVE", profileCompletedAt: null }),
      },
    });
    const result = await handle({
      method: "POST",
      url: "/api/journeys/11111111-1111-4111-8111-111111111111/tickets",
      body: {},
    });
    expect(result.status).toBe(403);
    expect(result.body).toMatchObject({ error: { code: "PROFILE_INCOMPLETE" } });
    expect(db.user.findUnique).toHaveBeenCalledOnce();
  });
});
