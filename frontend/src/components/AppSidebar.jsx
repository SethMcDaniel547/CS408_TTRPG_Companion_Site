import { useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { useCharacters } from "../context/CharacterContext.jsx";
import { noteSnippet, searchNotes } from "../search.js";

// Search icon button placed inside a <summary>. preventDefault stops the click
// from also toggling the surrounding <details>.
function SearchToggle({ label, active, onToggle }) {
  return (
    <button
      type="button"
      className="sidebar-search-toggle"
      aria-label={label}
      aria-pressed={active}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onToggle();
      }}
    >
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
        <circle cx="10" cy="10" r="6" fill="none" stroke="currentColor" strokeWidth="2" />
        <line x1="15" y1="15" x2="21" y2="21" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
    </button>
  );
}

// Search box plus results, limited to the notes it is given.
function NoteSearch({ label, notes }) {
  const [query, setQuery] = useState("");
  const results = searchNotes(notes, query);
  return (
    <div className="sidebar-search">
      <input
        type="search"
        autoFocus
        aria-label={label}
        placeholder="Search..."
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {query.trim() && (
        <ul className="note-results" aria-label="Search results">
          {results.length === 0 ? (
            <li className="sidebar-empty">No notes match.</li>
          ) : (
            results.map((note) => (
              <li key={note.id}>
                <Link to={`/notes?note=${note.id}`}>{note.title}</Link>
                {noteSnippet(note, query) && (
                  <span className="room-meta note-snippet"> {noteSnippet(note, query)}</span>
                )}
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}

// The one sidebar shared by the Characters and Notes pages. It is rendered by
// SidebarLayout, which stays mounted when switching between those pages, so
// moving between them only swaps the main panel.
export default function AppSidebar() {
  const { characters, notes, activeCharacter, setActiveId, loading } = useCharacters();
  const location = useLocation();
  const [params] = useSearchParams();
  const onCharacters = location.pathname === "/characters";
  const onNotes = location.pathname === "/notes";
  const openNoteId = Number.parseInt(params.get("note"), 10);
  const newNoteFor = Number.parseInt(params.get("newFor"), 10);
  // Which search box is open: "all", a character id, or null.
  const [searchScope, setSearchScope] = useState(null);
  const toggleScope = (scope) => setSearchScope((current) => (current === scope ? null : scope));

  return (
    <aside className="sidebar" aria-label="Navigation">
      <h2 className="sidebar-title">Menu</h2>
      <nav className="sidebar-nav" aria-label="Personal pages">
        <Link to="/lobby">Lobby</Link>

        <details open className="sidebar-group">
          <summary className={onCharacters ? "is-current" : undefined}>Characters</summary>
          <div className="sidebar-sub">
            {loading && characters.length === 0 && <span className="sidebar-empty">Loading...</span>}
            {characters.map((character) => (
              <Link
                key={character.id}
                to="/characters"
                onClick={() => setActiveId(character.id)}
                aria-current={
                  onCharacters && !params.get("new") && activeCharacter?.id === character.id
                    ? "page"
                    : undefined
                }
              >
                {character.name || "Unnamed"}
                {activeCharacter?.id === character.id ? " (active)" : ""}
              </Link>
            ))}
            <Link
              to="/characters?new=1"
              aria-current={onCharacters && params.get("new") ? "page" : undefined}
            >
              + New character
            </Link>
          </div>
        </details>

        <details open className="sidebar-group">
          <summary className={onNotes ? "is-current" : undefined}>
            Notes
            <SearchToggle
              label="Search all notes"
              active={searchScope === "all"}
              onToggle={() => toggleScope("all")}
            />
          </summary>
          <div className="sidebar-sub">
            {searchScope === "all" && <NoteSearch label="Search all notes" notes={notes} />}
            {characters.length === 0 && (
              <span className="sidebar-empty">Create a character to add notes.</span>
            )}
            {characters.map((character) => {
              const own = notes.filter((note) => note.characterId === character.id);
              const holdsOpen =
                newNoteFor === character.id || own.some((note) => note.id === openNoteId);
              return (
                <details key={character.id} open={holdsOpen || undefined}>
                  <summary>
                    {character.name || "Unnamed"}
                    <SearchToggle
                      label={`Search notes for ${character.name || "Unnamed"}`}
                      active={searchScope === character.id}
                      onToggle={() => toggleScope(character.id)}
                    />
                  </summary>
                  <div className="sidebar-sub">
                    {searchScope === character.id && (
                      <NoteSearch label={`Search notes for ${character.name || "Unnamed"}`} notes={own} />
                    )}
                    {own.map((note) => (
                      <Link
                        key={note.id}
                        to={`/notes?note=${note.id}`}
                        aria-current={onNotes && openNoteId === note.id ? "page" : undefined}
                      >
                        {note.title}
                      </Link>
                    ))}
                    {own.length === 0 && <span className="sidebar-empty">No notes yet.</span>}
                    <Link to={`/notes?newFor=${character.id}`}>+ New note</Link>
                  </div>
                </details>
              );
            })}
          </div>
        </details>
      </nav>
    </aside>
  );
}
