// Pure search/sort helpers for the Notes and Lobby pages. Both operate on data
// already loaded through api.js, so no backend change is needed.

function keywords(query) {
  return query.toLowerCase().split(/\s+/).filter(Boolean);
}

// Notes whose title or body contains every keyword (case-insensitive).
export function searchNotes(notes, query) {
  const terms = keywords(query);
  if (terms.length === 0) return [];
  return notes.filter((note) => {
    const text = `${note.title}\n${note.body}`.toLowerCase();
    return terms.every((term) => text.includes(term));
  });
}

// Short excerpt of the note body around the first matching keyword, or "" when
// the match is only in the title.
export function noteSnippet(note, query, radius = 40) {
  const body = note.body || "";
  const lower = body.toLowerCase();
  const hits = keywords(query)
    .map((term) => lower.indexOf(term))
    .filter((index) => index >= 0);
  if (hits.length === 0) return "";
  const first = Math.min(...hits);
  const start = Math.max(0, first - radius);
  const end = Math.min(body.length, first + radius);
  const excerpt = body.slice(start, end).replace(/\s+/g, " ").trim();
  return `${start > 0 ? "…" : ""}${excerpt}${end < body.length ? "…" : ""}`;
}

// Rooms matching the query by name or room code, sorted alphabetically
// ("name") or by active player count, highest first ("players"), ties by name.
export function filterAndSortRooms(rooms, query, sortMode) {
  const q = query.trim().toLowerCase();
  const filtered = rooms.filter(
    (room) => room.roomname.toLowerCase().includes(q) || room.roomCode.toLowerCase().includes(q),
  );
  const byName = (a, b) => a.roomname.localeCompare(b.roomname);
  return filtered.sort(
    sortMode === "players" ? (a, b) => (b.activeCount || 0) - (a.activeCount || 0) || byName(a, b) : byName,
  );
}
