"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

type AvatarOption = { id: string; name: string; imageUrl: string };

export function ProfileSetupForm({
  initialUsername,
  initialAvatarId,
  avatars,
}: {
  initialUsername: string;
  initialAvatarId: string | null;
  avatars: AvatarOption[];
}) {
  const router = useRouter();
  const [username, setUsername] = useState(initialUsername);
  const [avatarId, setAvatarId] = useState(initialAvatarId ?? avatars[0]?.id ?? "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSaving(true);
    try {
      const response = await fetch("/api/me/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, avatarId }),
      });
      const payload = await response.json() as { error?: { message?: string } };
      if (!response.ok) {
        setError(payload.error?.message || "Could not save your profile. Try again.");
        return;
      }
      router.replace("/");
      router.refresh();
    } catch {
      setError("Network error. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="profile-form" onSubmit={submit}>
      <div className="profile-field">
        <label htmlFor="passenger-username">Your username</label>
        <input
          id="passenger-username"
          name="username"
          autoComplete="username"
          minLength={3}
          maxLength={24}
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          placeholder="e.g. roadcaptain"
          required
        />
        <p>3–24 characters. Letters, numbers and underscores only. Your username is public to other passengers.</p>
      </div>

      <fieldset className="avatar-field">
        <legend>Choose your passenger avatar</legend>
        <p className="profile-hint">Pick the artwork that represents you on the journey.</p>
        <div className="avatar-grid">
          {avatars.map((avatar) => (
            <button
              className={avatarId === avatar.id ? "avatar-option avatar-selected" : "avatar-option"}
              type="button"
              key={avatar.id}
              onClick={() => setAvatarId(avatar.id)}
              aria-pressed={avatarId === avatar.id}
              aria-label={`Choose ${avatar.name} avatar`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={avatar.imageUrl} alt="" />
              <span>{avatar.name}</span>
            </button>
          ))}
        </div>
      </fieldset>

      {error ? <p className="profile-error" role="alert">{error}</p> : null}
      <button className="button button-primary button-full" type="submit" disabled={saving || !avatarId}>
        {saving ? "Saving profile…" : "Save and continue"}
      </button>
      <p className="profile-footnote">You can update your username and avatar later from your profile.</p>
    </form>
  );
}
