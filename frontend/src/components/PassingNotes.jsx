import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { createPortal } from "react-dom";
import { Api } from "../api.js";
import { emitWithAck } from "../socket.js";
import { useCharacters } from "../context/CharacterContext.jsx";
import { BALL_RADIUS, useNoteBalls } from "../hooks/useNoteBalls.js";

const NOTE_MAX_LENGTH = 1000;
const TITLE_MAX_LENGTH = 120;

// What a released ball landed on, from the data-note-drop attributes:
//   "player" (a player card, with data-account-id), "editor", or "save".
function dropTargetAt(point) {
  const el = document
    .elementsFromPoint(point.x, point.y)
    .find((candidate) => candidate.closest("[data-note-drop]"));
  const target = el?.closest("[data-note-drop]");
  if (!target) return null;
  return { kind: target.dataset.noteDrop, accountId: Number.parseInt(target.dataset.accountId, 10) };
}

// Note passing for the game room. Type a note and press Done to crumple it into
// a physics ball. Drag a ball onto another player's card to send it (it falls in
// from the top of their screen), onto the note area to read or edit it, or onto
// the Save zone to keep it on the notes page. Passed notes go over the room
// socket to the recipient only; only players receive them.
export default function PassingNotes({ socket, roomId, players, onNoteSent }) {
  const { notes, setNotes, activeCharacter } = useCharacters();
  const [draft, setDraft] = useState("");
  const [writing, setWriting] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [message, setMessage] = useState("");
  // A ball dropped on the Save zone waits here until the player names it.
  const [pendingSave, setPendingSave] = useState(null); // { text }
  const [saveTitle, setSaveTitle] = useState("");
  const [saving, setSaving] = useState(false);

  // The character being played here (the GM has none, so their active one).
  const characterId = players.find((p) => p.isSelf)?.characterId ?? activeCharacter?.id ?? null;
  const characterNotes = notes.filter((note) => note.characterId === characterId);
  const selected = characterNotes.find((note) => note.id === selectedId) ?? null;

  const physics = useNoteBalls({ onDrop: handleDrop });
  const { addBall } = physics;

  // Notes passed to this player fall in from the top.
  useEffect(() => {
    if (!socket) return undefined;
    const onReceived = ({ text }) => {
      if (typeof text === "string") addBall(text, { fromTop: true });
    };
    socket.on("note:received", onReceived);
    return () => socket.off("note:received", onReceived);
  }, [socket, addBall]);

  function handleDone() {
    if (!draft.trim()) {
      setMessage("Write something first.");
      return;
    }
    addBall(draft);
    setDraft("");
    setMessage("");
    setWriting(false);
  }

  async function sendNote(ball, player) {
    try {
      await emitWithAck(socket, "note:pass", { roomId, toAccountId: player.accountId, text: ball.text });
      onNoteSent?.(player.accountId);
    } catch (error) {
      setMessage(error.message);
      addBall(ball.text);
    }
  }

  async function handleSaveSubmit(event) {
    event.preventDefault();
    const title = saveTitle.trim();
    if (!title) {
      setMessage("Give the note a title.");
      return;
    }
    setSaving(true);
    try {
      const { note } = await Api.createNote({ characterId, title, body: pendingSave.text });
      setNotes((current) => [...current, note]);
      setPendingSave(null);
      setSaveTitle("");
      setMessage("Note saved to your notes page.");
    } catch (error) {
      setMessage(error.message);
    } finally {
      setSaving(false);
    }
  }

  // Cancelling returns the note to the floor as a ball.
  function handleSaveCancel() {
    addBall(pendingSave.text);
    setPendingSave(null);
    setSaveTitle("");
    setMessage("");
  }

  // Returns true when the drop consumed the ball.
  function handleDrop(ball, point) {
    const target = dropTargetAt(point);
    if (!target) return false;

    if (target.kind === "editor") {
      if (draft.trim()) addBall(draft); // keep whatever was being written
      setDraft(ball.text);
      setWriting(true);
      setSelectedId(null);
      setMessage("");
      return true;
    }

    if (target.kind === "player") {
      const player = players.find((p) => p.accountId === target.accountId && !p.isSelf);
      if (!player) return false;
      if (!player.present) {
        setMessage(`${player.name || "That player"} is away and cannot receive notes.`);
        return false;
      }
      if (!socket) {
        setMessage("Not connected to the room.");
        return false;
      }
      sendNote(ball, player);
      return true;
    }

    if (target.kind === "trash") return true;

    if (target.kind === "save") {
      if (!characterId) {
        setMessage("Choose a character before saving notes.");
        return false;
      }
      if (pendingSave) addBall(pendingSave.text); // one title prompt at a time
      setPendingSave({ text: ball.text });
      setSaveTitle("");
      setWriting(false);
      setSelectedId(null);
      setMessage("");
      return true;
    }

    return false;
  }

  const dragging = physics.draggingId !== null;

  // Lets CSS highlight the valid player cards while a ball is being dragged.
  useEffect(() => {
    document.body.classList.toggle("note-dragging", dragging);
    return () => document.body.classList.remove("note-dragging");
  }, [dragging]);

  return (
    <div className={`sidebar-box note-box${dragging ? " note-drop-target" : ""}`} data-note-drop="editor">
      {dragging && <div className="note-open-overlay">Open note</div>}
      <div className="sidebar-box-header">
        <h2>{pendingSave ? "Name your note" : writing ? "Pass a note" : "Notes"}</h2>
        <button
          className="icon-button"
          type="button"
          aria-label={writing ? "Back to notes" : "Write a note to pass"}
          title={writing ? "Back to notes" : "Write a note to pass"}
          disabled={Boolean(pendingSave)}
          onClick={() => {
            setWriting((current) => !current);
            setSelectedId(null);
            setMessage("");
          }}
        >
          {writing ? "\u00d7" : "+"}
        </button>
      </div>

      <div className="note-box-body">
        {pendingSave ? (
          <form className="note-title-form" onSubmit={handleSaveSubmit}>
            <input
              className="note-title-input"
              required
              autoFocus
              maxLength={TITLE_MAX_LENGTH}
              placeholder="Note title"
              aria-label="Note title"
              value={saveTitle}
              onChange={(event) => setSaveTitle(event.target.value)}
              disabled={saving}
            />
            <p className="note-title-preview">{pendingSave.text}</p>
            <div className="form-actions">
              <button className="button button-small" type="submit" disabled={saving}>
                Save
              </button>
              <button
                className="button button-small button-secondary"
                type="button"
                onClick={handleSaveCancel}
                disabled={saving}
              >
                Cancel
              </button>
            </div>
          </form>
        ) : writing ? (
          <div className="note-write">
            <textarea
              className="note-input"
              maxLength={NOTE_MAX_LENGTH}
              placeholder="Pass a note..."
              aria-label="Note to pass"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
            <button className="button button-small" type="button" onClick={handleDone}>
              Done
            </button>
          </div>
        ) : selected ? (
          <div className="note-read">
            <button className="button button-small button-secondary" type="button" onClick={() => setSelectedId(null)}>
              Back
            </button>
            <h3>{selected.title}</h3>
            <p className="note-read-body">{selected.body}</p>
          </div>
        ) : characterNotes.length === 0 ? (
          <p className="room-empty">
            {characterId ? "No notes for this character yet." : "Choose a character to see its notes."}
          </p>
        ) : (
          <ul className="note-list">
            {characterNotes.map((note) => (
              <li key={note.id}>
                <button className="note-list-item" type="button" onClick={() => setSelectedId(note.id)}>
                  {note.title}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <p className="form-message note-box-message" role="status" aria-live="polite">
        {message}
      </p>
      <Link className="button button-small button-secondary" to="/notes" state={{ fromRoom: true }}>
        Notes page
      </Link>
      {createPortal(
        <>
          <div className="note-ball-layer">
            {physics.balls.map((ball) => (
              <div
                key={ball.id}
                ref={(el) => physics.registerElement(ball.id, el)}
                className={`note-ball${physics.draggingId === ball.id ? " note-ball-dragging" : ""}`}
                style={{ width: BALL_RADIUS * 2, height: BALL_RADIUS * 2 }}
                role="img"
                aria-label="Crumpled note"
                onPointerDown={(event) => physics.startDrag(ball.id, event)}
                onPointerMove={physics.moveDrag}
                onPointerUp={physics.endDrag}
                onPointerCancel={physics.endDrag}
              />
            ))}
          </div>
          <div
            className={`note-save-zone${dragging ? " note-save-zone-active" : ""}`}
            data-note-drop="save"
            aria-hidden={!dragging}
          >
            <span>Save note</span>
          </div>
          <div
            className={`note-save-zone note-trash-zone${dragging ? " note-save-zone-active" : ""}`}
            data-note-drop="trash"
            aria-hidden={!dragging}
          >
            <svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor" aria-hidden="true">
              <path d="M9 3h6l1 1h4v2H4V4h4l1-1Zm-3 5h12l-1 12a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L6 8Zm4 2v9h1.5v-9H10Zm3.5 0v9H15v-9h-1.5Z" />
            </svg>
            <span>Delete</span>
          </div>
        </>,
        document.body,
      )}
    </div>
  );
}
