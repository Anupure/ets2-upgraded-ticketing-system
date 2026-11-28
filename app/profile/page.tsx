import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/src/auth";
import { prisma } from "@/src/prisma";
import { ProfileSetupForm } from "./profile-form";

export const dynamic = "force-dynamic";

export default async function ProfilePage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      status: true,
      username: true,
      displayName: true,
      avatarId: true,
      profileCompletedAt: true,
    },
  });
  if (!user || user.status !== "ACTIVE") redirect("/sign-in");

  const avatars = await prisma.avatar.findMany({
    where: { isActive: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, name: true, imageUrl: true },
  });

  return (
    <main className="auth-shell profile-shell">
      <Link className="brand" href="/">ROGUE<span>RPM</span></Link>
      <section className="profile-card">
        <p className="eyebrow">PASSENGER PROFILE</p>
        <h1>{user.profileCompletedAt ? "Your profile." : "Make it yours."}</h1>
        <p className="muted">Welcome, {user.displayName}. Choose the username and avatar other passengers will see.</p>
        {avatars.length ? (
          <ProfileSetupForm initialUsername={user.username.slice(0, 24).replace(/_+$/, "").toLowerCase()} initialAvatarId={user.avatarId} avatars={avatars} />
        ) : (
          <p className="profile-error" role="alert">Passenger avatars are not available yet. Please try again later.</p>
        )}
      </section>
      <p className="profile-footer-note">Your Google sign-in remains private. Your passenger username is your public identity here.</p>
    </main>
  );
}
