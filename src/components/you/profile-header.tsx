"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { PhotoPrepareError, downscalePhoto } from "@/lib/photos/downscale";
import { UNAVAILABLE, photoErrorMessage, prepareErrorMessage } from "@/lib/domain/photo-post";
import { Face } from "../face";
import { Sheet } from "../sheet";

// The top of You (Nash, 7 Dec: "do the photo and name first"): your face and the name other members see, and
// "Edit profile" for both. The name rule is the database's; this only puts its answer into words.
export type MyProfile = { name: string; nickname: string | null; avatar: string | null };

export function nameProblemText(reason: unknown): string {
  switch (reason) {
    case "blocked": return "Please choose a different name.";
    case "too_long": return "Keep it to 24 characters or fewer.";
    case "too_short": return "Use at least 2 characters.";
    case "no_letters": return "Use at least one letter or number.";
    default: return UNAVAILABLE;
  }
}

export function ProfileHeader({ profile }: { profile: MyProfile }) {
  const [open, setOpen] = useState(false);
  return (
    <header className="page-heading you-heading">
      <Face className="you-face" initial={(profile.name[0] ?? "M").toUpperCase()} src={profile.avatar} />
      <h1>You, {profile.name}</h1>
      <button type="button" className="you-edit" onClick={() => setOpen(true)}>Edit profile</button>
      {open && <Sheet title="Edit profile" onClose={() => setOpen(false)}><EditProfile profile={profile} /></Sheet>}
    </header>
  );
}

type Note = { text: string; error?: boolean } | null;

function EditProfile({ profile }: { profile: MyProfile }) {
  const router = useRouter();
  const [name, setName] = useState(profile.nickname ?? "");
  const [nameNote, setNameNote] = useState<Note>(null);
  const [photoNote, setPhotoNote] = useState<Note>(null);
  const [busy, setBusy] = useState<"name" | "photo" | null>(null);
  const [avatar, setAvatar] = useState(profile.avatar);
  const picker = useRef<HTMLInputElement>(null);

  async function saveName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy("name");
    setNameNote(null);
    try {
      const response = await fetch("/api/profile/name", {
        method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ name }),
      });
      const body = await response.json().catch(() => ({})) as { name?: unknown; reason?: unknown };
      if (response.ok && typeof body.name === "string") {
        setNameNote({ text: `Saved. Others now see ${body.name}.` });
        router.refresh();
      } else setNameNote({ text: response.status === 400 ? nameProblemText(body.reason) : UNAVAILABLE, error: true });
    } catch {
      setNameNote({ text: UNAVAILABLE, error: true });
    }
    setBusy(null);
  }

  async function choose(file: File | undefined) {
    if (!file || busy) return;
    setBusy("photo");
    setPhotoNote(null);
    try {
      const blob = await downscalePhoto(file);
      const body = new FormData();
      body.set("photo", blob, "photo.jpg");
      const response = await fetch("/api/profile/photo", { method: "POST", body, headers: { Accept: "application/json" } });
      const answer = await response.json().catch(() => ({})) as { src?: unknown; error?: string; reason?: string };
      if (response.ok && typeof answer.src === "string") {
        setAvatar(answer.src);
        setPhotoNote({ text: "Photo saved." });
        router.refresh();
      } else setPhotoNote({ text: photoErrorMessage(response.status, answer), error: true });
    } catch (failure) {
      setPhotoNote({ text: failure instanceof PhotoPrepareError ? prepareErrorMessage(failure.code) : UNAVAILABLE, error: true });
    }
    setBusy(null);
    if (picker.current) picker.current.value = "";
  }

  async function removePhoto() {
    if (busy) return;
    setBusy("photo");
    setPhotoNote(null);
    try {
      const response = await fetch("/api/profile/photo", { method: "DELETE", headers: { Accept: "application/json" } });
      if (response.ok) {
        setAvatar(null);
        setPhotoNote({ text: "Photo removed." });
        router.refresh();
      } else setPhotoNote({ text: UNAVAILABLE, error: true });
    } catch {
      setPhotoNote({ text: UNAVAILABLE, error: true });
    }
    setBusy(null);
  }

  return (
    <div className="profile-edit">
      <section aria-labelledby="profile-photo-heading">
        <h3 id="profile-photo-heading">Photo</h3>
        <div className="profile-edit-photo">
          <Face className="you-face" initial={(profile.name[0] ?? "M").toUpperCase()} src={avatar} />
          <div className="profile-edit-actions">
            <button type="button" className="survivor-button" disabled={busy !== null} onClick={() => picker.current?.click()}>
              {busy === "photo" ? "Saving…" : avatar ? "Change photo" : "Add a photo"}
            </button>
            {avatar && <button type="button" className="profile-edit-remove" disabled={busy !== null} onClick={removePhoto}>Remove photo</button>}
          </div>
        </div>
        <input ref={picker} className="sr-only" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
          aria-label="Choose a photo" tabIndex={-1} onChange={(event) => void choose(event.target.files?.[0])} />
        <p className="profile-edit-help">Other members see it next to your name in Community and on the leaderboard.</p>
        {photoNote && <p role={photoNote.error ? "alert" : "status"} className={photoNote.error ? "auth-error" : "profile-edit-note"}>{photoNote.text}</p>}
      </section>
      <form onSubmit={saveName}>
        <label htmlFor="profile-name" className="profile-edit-label">Display name</label>
        <input id="profile-name" className="profile-edit-input" value={name} maxLength={24} autoComplete="nickname"
          placeholder="Your first name shows if you leave this empty" onChange={(event) => setName(event.target.value)}
          aria-invalid={nameNote?.error || undefined} aria-describedby="profile-name-help" />
        <p id="profile-name-help" className="profile-edit-help">Up to 24 characters. Shown in Community and on the leaderboard.</p>
        {nameNote && <p role={nameNote.error ? "alert" : "status"} className={nameNote.error ? "auth-error" : "profile-edit-note"}>{nameNote.text}</p>}
        <button type="submit" className="survivor-button" disabled={busy !== null}>{busy === "name" ? "Saving…" : "Save name"}</button>
      </form>
    </div>
  );
}
