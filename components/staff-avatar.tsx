"use client";

import { useState } from "react";
import { resolveAuthenticatedPhotoUrl } from "@/lib/photo-url";
import ui from "./attendance.module.css";

function initials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}

export function Avatar({ worker }: { worker: { id: string; name: string; photoUrl?: string | null } }) {
  const [failedUrl, setFailedUrl] = useState("");
  const photo = resolveAuthenticatedPhotoUrl(worker.photoUrl?.trim());
  // Keep the illustration stable when filtering, sorting or switching views.
  let hash = 0;
  for (const char of worker.id) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0;
  const illustration = `/staff-avatars/team-${hash % 12}.svg`;
  const src = photo && photo !== failedUrl ? photo : illustration;

  return (
    <span className={ui.avatar}>
      {src === failedUrl ? initials(worker.name) : (
        <img key={src} src={src} loading="lazy" alt="" onError={() => setFailedUrl(src)} />
      )}
    </span>
  );
}
