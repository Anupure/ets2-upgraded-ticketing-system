import { redirect } from "next/navigation";
import { prisma } from "./prisma.js";

/** Server-rendered page guard. Anonymous visitors retain each page's existing behavior. */
export async function redirectIfProfileIncomplete(userId: string | null | undefined) {
  if (!userId) return;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { status: true, profileCompletedAt: true },
  });
  if (user?.status === "ACTIVE" && !user.profileCompletedAt) redirect("/profile");
}
