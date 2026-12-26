import test from "node:test";
import assert from "node:assert/strict";
import {
  playlistId,
  allowed,
  approved,
  suggestions,
  playlists,
} from "../lib/salon-music";
test("Only approved IDs reach Sonos", () => {
  const p = { ...suggestions[0], name: "A", date: "", user: "1", key: "2" };
  assert.equal(playlists.length, 6);
  for (const status of ["pending", "rejected", "approved"] as const) {
    assert.equal(
      allowed(approved([{ ...p, status }]), "select", p.id),
      status === "approved",
    );
  }
  for (const action of ["play", "pause", "previous", "next"])
    assert.ok(allowed(playlists, action, ""));
  for (const action of ["volume", "group", "stop", "select", "__proto__"])
    assert.equal(allowed(playlists, action, ""), false);
});
test("Accept only Spotify playlist links", () => {
  const id = playlists[0].id;
  assert.equal(
    playlistId(
      "https://open.spotify.com/intl-it/playlist/" + id + "?si=example",
    ),
    id,
  );
  for (const url of [
    "https://example.org/playlist/" + id,
    "https://open.spotify.com/track/" + id,
    "https://open.spotify.com/playlist/" + id + "/x",
    "bad",
    null,
  ])
    assert.equal(playlistId(url), null);
});
