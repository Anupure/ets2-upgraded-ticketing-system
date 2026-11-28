import { Prisma, UserStatus } from "@prisma/client";
import type { Db } from "./booking-service.js";
import { BookingError } from "./errors.js";
import { withSerializableRetry } from "./transaction.js";

export const USERNAME_PATTERN = /^[a-z0-9](?:[a-z0-9_]{1,22}[a-z0-9])$/;

export function normalizeUsername(value: unknown): string {
  if (typeof value !== "string") {
    throw new BookingError("INVALID_USERNAME", "Choose a username using 3–24 letters, numbers or underscores.");
  }
  const username = value.trim().toLowerCase();
  if (username.length < 3 || username.length > 24 || !USERNAME_PATTERN.test(username)) {
    throw new BookingError("INVALID_USERNAME", "Choose a username using 3–24 letters, numbers or underscores. It must start and end with a letter or number.");
  }
  return username;
}

/** Completes the signed-in user's profile; the UUID remains the only internal identity. */
export async function completePassengerProfile(
  db: Db,
  userId: string,
  input: { username: unknown; avatarId: unknown },
) {
  const username = normalizeUsername(input.username);
  if (typeof input.avatarId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.avatarId)) {
    throw new BookingError("AVATAR_UNAVAILABLE", "Choose one of the available passenger avatars.");
  }

  try {
    return await withSerializableRetry(db, async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: userId },
        select: { id: true, status: true },
      });
      if (!user || user.status !== UserStatus.ACTIVE) {
        throw new BookingError("USER_UNAVAILABLE", "User is unavailable.");
      }

      const avatar = await tx.avatar.findFirst({
        where: { id: input.avatarId as string, isActive: true },
        select: { id: true },
      });
      if (!avatar) {
        throw new BookingError("AVATAR_UNAVAILABLE", "That avatar is no longer available. Choose another one.");
      }

      const existing = await tx.user.findFirst({
        where: {
          username: { equals: username, mode: "insensitive" },
          NOT: { id: userId },
        },
        select: { id: true },
      });
      if (existing) {
        throw new BookingError("USERNAME_TAKEN", "That username is already in use. Try another.");
      }

      return tx.user.update({
        where: { id: userId },
        data: {
          username,
          avatarId: avatar.id,
          profileCompletedAt: new Date(),
        },
        select: {
          username: true,
          displayName: true,
          profileCompletedAt: true,
          avatar: { select: { id: true, name: true, imageUrl: true } },
        },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    // The functional unique index is the final guard for concurrent username claims.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new BookingError("USERNAME_TAKEN", "That username is already in use. Try another.");
    }
    throw error;
  }
}
