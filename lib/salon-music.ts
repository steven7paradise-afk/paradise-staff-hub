export const playlists = [
  ["37i9dQZF1DXcBWIGoYBM5M", "Today’s Top Hits"],
  ["37i9dQZF1DX4WYpdgoIcn6", "Chill Hits"],
  ["37i9dQZF1DX0BcQWzuB7ZO", "Dance Hits"],
  ["37i9dQZF1DX2TRYkJECvfC", "Deep House Relax"],
  ["7ljPoI9WNE2bfioKlR14iG", "Zara Music"],
  ["37i9dQZF1DX6VdMW310YC7", "Chill Tracks"],
].map(([id, title]) => ({ id, title }));
export const suggestions = [
  ["37i9dQZF1DX4dyzvuaRJ0n", "mint"],
  ["37i9dQZF1DXaXB8fQg7xif", "Dance Party"],
  ["37i9dQZF1DX4sWSpwq3LiO", "Peaceful Piano"],
  ["37i9dQZF1DX6J5NfMJS675", "Techno Bunker"],
].map(([id, title]) => ({ id, title }));
export type Playlist = { id: string; title: string };
export type Proposal = Playlist & {
  key: string;
  name: string;
  user: string;
  date: string;
  status: "pending" | "approved" | "rejected";
  by?: string;
};
export type Playback = {
  title: string;
  artist: string;
  position: number;
  duration: number;
  playing: boolean;
  rooms: number;
  playlist: string;
  online: boolean;
};
export function playlistId(link: unknown) {
  if (typeof link !== "string" || link.length > 512) return null;
  return (
    link
      .trim()
      .match(
        /^https:\/\/open\.spotify\.com\/(?:intl-[a-z]{2}\/)?playlist\/([a-zA-Z0-9]{22})(?:\?[^#\s]*)?$/,
      )?.[1] ?? null
  );
}
export function allowed(list: Playlist[], action: unknown, id: unknown) {
  if (action === "select") return list.some((p) => p.id === id);
  return ["play", "pause", "next", "previous"].some((k) => k === action);
}
export function approved(requests: Proposal[]) {
  return [
    ...playlists,
    ...requests
      .filter((x) => x.status === "approved")
      .map((x) => ({ id: x.id, title: x.title })),
  ];
}
