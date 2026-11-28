import { describe, expect, it, vi } from "vitest";
import { BookingError } from "../src/errors.js";
import { completePassengerProfile, normalizeUsername } from "../src/profile-service.js";
import type { Db } from "../src/booking-service.js";

const userId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const avatarId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function makeDb({
  existingUsername = null as null | { id: string },
  activeAvatar = true,
} = {}) {
  const updatedProfile = {
    username: "road_captain",
    displayName: "Road Captain",
    profileCompletedAt: new Date("2026-11-29T00:00:00.000Z"),
    avatar: { id: avatarId, name: "Road Captain", imageUrl: "/avatars/passenger-01.webp" },
  };
  const tx = {
    user: {
      findUnique: vi.fn().mockResolvedValue({ id: userId, status: "ACTIVE" }),
      findFirst: vi.fn().mockResolvedValue(existingUsername),
      update: vi.fn().mockResolvedValue(updatedProfile),
    },
    avatar: {
      findFirst: vi.fn().mockResolvedValue(activeAvatar ? { id: avatarId } : null),
    },
  };
  const db = {
    $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
  } as unknown as Db;
  return { db, tx, updatedProfile };
}

describe("passenger profile service", () => {
  it("normalizes usernames to lowercase and trims whitespace", () => {
    expect(normalizeUsername("  Road_Captain  ")).toBe("road_captain");
  });

  it.each(["ab", "bad name", "_starts_wrong", "ends_wrong_", "contains-hyphen", "a".repeat(25)])(
    "rejects invalid username %s",
    (username) => {
      expect(() => normalizeUsername(username)).toThrow(BookingError);
    },
  );

  it("saves a normalized username and an active curated avatar", async () => {
    const { db, tx, updatedProfile } = makeDb();
    await expect(completePassengerProfile(db, userId, {
      username: " Road_Captain ",
      avatarId,
    })).resolves.toEqual(updatedProfile);

    expect(tx.user.findFirst).toHaveBeenCalledWith({
      where: { username: { equals: "road_captain", mode: "insensitive" }, NOT: { id: userId } },
      select: { id: true },
    });
    expect(tx.user.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: userId },
      data: expect.objectContaining({
        username: "road_captain",
        avatarId,
        profileCompletedAt: expect.any(Date),
      }),
    }));
  });

  it("rejects a username already owned by another account, case-insensitively", async () => {
    const { db, tx } = makeDb({ existingUsername: { id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" } });
    await expect(completePassengerProfile(db, userId, { username: "Road_Captain", avatarId }))
      .rejects.toMatchObject({ code: "USERNAME_TAKEN" });
    expect(tx.user.update).not.toHaveBeenCalled();
  });

  it("rejects an inactive or missing avatar", async () => {
    const { db, tx } = makeDb({ activeAvatar: false });
    await expect(completePassengerProfile(db, userId, { username: "road_captain", avatarId }))
      .rejects.toMatchObject({ code: "AVATAR_UNAVAILABLE" });
    expect(tx.user.update).not.toHaveBeenCalled();
  });

  it("rejects malformed avatar IDs before opening a transaction", async () => {
    const { db } = makeDb();
    await expect(completePassengerProfile(db, userId, {
      username: "road_captain",
      avatarId: "not-a-uuid",
    })).rejects.toMatchObject({ code: "AVATAR_UNAVAILABLE" });
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});
