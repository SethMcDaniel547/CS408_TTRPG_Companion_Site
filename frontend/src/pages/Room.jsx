import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate } from "react-router-dom";
import { Api } from "../api.js";
import { connectRoomSocket, emitWithAck } from "../socket.js";
import { useRoom } from "../context/RoomContext.jsx";
import PlayerGrid from "../components/PlayerGrid.jsx";
import PlayerCard from "../components/PlayerCard.jsx";
import Whiteboard from "../components/Whiteboard.jsx";
import DrawingTools, { DEFAULT_BRUSH } from "../components/DrawingTools.jsx";
import { useBoardTokens } from "../hooks/useBoardTokens.js";
import { TOKEN_BASE_REM, useTokenDrag } from "../hooks/useTokenDrag.js";
import PassingNotes from "../components/PassingNotes.jsx";

// Game room, player + GM view (views 5 & 7). Shows the shared whiteboard and the
// players' cards (token, character name, status). Dragging a card onto the
// whiteboard undocks it as a map token; dragging it back to the Players list
// docks it again. The GM can move any card, a player only their own. Adding and
// removing players lives in Room settings (GM only). GM-only controls (drawing
// tools, token size, settings link, delete) are shown conditionally.
export default function Room() {
  const { activeRoom, clearActiveRoom } = useRoom();
  const navigate = useNavigate();

  const [players, setPlayers] = useState([]);
  const [rosterMessage, setRosterMessage] = useState("");

  const socketRef = useRef(null);
  const [socket, setSocket] = useState(null);
  const [noteSentTo, setNoteSentTo] = useState(null);
  const [brush, setBrush] = useState(DEFAULT_BRUSH);
  const boardRef = useRef(null);
  const sentTimer = useRef(null);
  const [fullscreen, setFullscreen] = useState(false);

  // Briefly labels the recipient's card "Note sent".
  const handleNoteSent = useCallback((accountId) => {
    clearTimeout(sentTimer.current);
    setNoteSentTo(accountId);
    sentTimer.current = setTimeout(() => setNoteSentTo(null), 1600);
  }, []);
  useEffect(() => () => clearTimeout(sentTimer.current), []);

  const isGm = Boolean(activeRoom?.isGm);

  const loadRoster = useCallback(async () => {
    if (!activeRoom) return;
    try {
      const result = await Api.getRoster(activeRoom.id);
      setPlayers(result.players);
      setRosterMessage("");
    } catch (error) {
      setRosterMessage(error.message);
    }
  }, [activeRoom]);

  // Load the roster, then keep it fresh so joins and character changes appear.
  useEffect(() => {
    loadRoster();
    const timer = setInterval(loadRoster, 10000);
    return () => clearInterval(timer);
  }, [loadRoster]);

  // Live updates: join the room channel (marks this player present), reload the
  // roster once joined, and merge per-player changes pushed by the server.
  useEffect(() => {
    if (!activeRoom) return undefined;
    const socket = connectRoomSocket();
    socketRef.current = socket;
    setSocket(socket);

    const join = () => {
      emitWithAck(socket, "room:join", { roomId: activeRoom.id })
        .then(loadRoster)
        .catch((error) => setRosterMessage(error.message));
    };
    const onUpdate = ({ accountId, ...changes }) => {
      setPlayers((current) =>
        current.map((player) => (player.accountId === accountId ? { ...player, ...changes } : player)),
      );
    };

    socket.on("connect", join);
    socket.on("player:update", onUpdate);
    return () => {
      socketRef.current = null;
      setSocket(null);
      socket.disconnect();
    };
  }, [activeRoom, loadRoster]);

  // Saves the player's own status; shown immediately, then confirmed by the server.
  const handleStatusChange = useCallback(
    (changes) => {
      const socket = socketRef.current;
      if (!socket || !activeRoom) return;
      setPlayers((current) =>
        current.map((player) => (player.isSelf ? { ...player, ...changes } : player)),
      );
      emitWithAck(socket, "status:update", { roomId: activeRoom.id, ...changes })
        .then(() => setRosterMessage(""))
        .catch((error) => setRosterMessage(error.message));
    },
    [activeRoom],
  );

  const { tokens, tokenScale, moveToken, dockToken, setTokenScale } = useBoardTokens(socket, activeRoom?.id, setRosterMessage);

  const canMove = useCallback((player) => isGm || player.isSelf, [isGm]);
  const { drag, start: startDrag } = useTokenDrag({ boardRef, tokenScale, onMove: moveToken, onDock: dockToken });
  const dragFromList = useCallback((player, event) => startDrag(player.accountId, event), [startDrag]);
  const dragFromBoard = useCallback((player, event, options) => startDrag(player.accountId, event, options), [startDrag]);

  const boardPlayers = players.filter((player) => tokens[player.accountId]);
  const dockedPlayers = players.filter((player) => !tokens[player.accountId]);
  const draggedPlayer = drag?.outside ? players.find((player) => player.accountId === drag.accountId) : null;

  // Undo removes the last stroke and clear removes them all, for everyone. The
  // board updates when the server echoes the change back.
  const sendBoardCommand = useCallback(
    (event, extra = {}) => {
      if (!socketRef.current || !activeRoom) return;
      emitWithAck(socketRef.current, event, { roomId: activeRoom.id, ...extra }).catch((error) => setRosterMessage(error.message));
    },
    [activeRoom],
  );
  // With the pen selected, undo only removes the latest stroke of that color.
  const handleUndo = useCallback(
    () => sendBoardCommand("board:undo", brush.tool === "pen" ? { color: brush.color } : {}),
    [sendBoardCommand, brush.tool, brush.color],
  );
  const handleClear = useCallback(() => {
    if (window.confirm("Clear the whole whiteboard for everyone? This cannot be undone.")) sendBoardCommand("board:clear");
  }, [sendBoardCommand]);

  // "Full screen" fills the viewport with the board. It is a CSS overlay (below the
  // note layer, so passed notes still drop in); the browser Fullscreen API is also
  // requested where supported to hide the browser chrome.
  const toggleFullscreen = useCallback(() => {
    setFullscreen((value) => {
      const next = !value;
      if (next) document.documentElement.requestFullscreen?.().catch(() => {});
      else if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
      return next;
    });
  }, []);
  useEffect(() => {
    if (!fullscreen) return undefined;
    document.body.classList.add("board-fullscreen-lock");
    const onKey = (event) => {
      if (event.key === "Escape") setFullscreen(false);
    };
    // Leaving browser fullscreen (e.g. the Esc key) also leaves the overlay.
    const onFullscreenChange = () => {
      if (!document.fullscreenElement) setFullscreen(false);
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => {
      document.body.classList.remove("board-fullscreen-lock");
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
    };
  }, [fullscreen]);

  async function handleDeleteRoom() {
    if (!activeRoom) return;
    try {
      await Api.deleteRoom(activeRoom.id);
      clearActiveRoom();
      navigate("/lobby");
    } catch (error) {
      setRosterMessage(error.message);
    }
  }

  if (!activeRoom) return null;

  return (
    <section className="view split-view room-board-view" aria-labelledby="room-title">
      <div className={`board-panel${fullscreen ? " board-panel-fullscreen" : ""}`}>
        <div className="split-header room-header">
          <h1 id="room-title">
            <span>{activeRoom.roomname}</span>
          </h1>
          <p className="room-subtitle">
            <span>{isGm ? "Game Master" : "Player"}</span>
            {isGm && (
              <>
                {" "}
                <code>{activeRoom.roomCode}</code>
              </>
            )}
          </p>
        </div>
        <button
          className="button button-small button-secondary board-fullscreen-toggle"
          type="button"
          aria-pressed={fullscreen}
          onClick={toggleFullscreen}
        >
          {fullscreen ? "Exit full screen" : "Full screen"}
        </button>
        <Whiteboard
          socket={socket}
          roomId={activeRoom.id}
          isGm={isGm}
          brush={brush}
          boardRef={boardRef}
          tokenPlayers={boardPlayers}
          tokens={tokens}
          tokenScale={tokenScale}
          drag={drag}
          canMove={canMove}
          onTokenPointerDown={dragFromBoard}
          onStatusChange={handleStatusChange}
          noteSentTo={noteSentTo}
          onError={setRosterMessage}
        />
        {isGm && (
          <DrawingTools
            brush={brush}
            onBrushChange={setBrush}
            tokenScale={tokenScale}
            onTokenScaleChange={setTokenScale}
            onUndo={handleUndo}
            onClear={handleClear}
            floating={fullscreen}
          />
        )}
      </div>

      <aside className="board-sidebar" aria-label="Room tools">
        <div className={`sidebar-box${drag ? " dock-target" : ""}`} data-player-dock>
          <h2>Players</h2>
          <PlayerGrid
            players={dockedPlayers}
            onStatusChange={handleStatusChange}
            noteSentTo={noteSentTo}
            canMove={canMove}
            onCardPointerDown={dragFromList}
            emptyText={players.length === 0 ? "No players yet." : "All players are on the board. Drag a card here to dock it."}
          />
          <p className="form-message" role="status" aria-live="polite">
            {rosterMessage}
          </p>
        </div>
        <PassingNotes socket={socket} roomId={activeRoom.id} players={players} onNoteSent={handleNoteSent} />

        {isGm && (
          <div className="sidebar-box">
            <h2>Room settings</h2>
            <p className="sidebar-help">Add or remove players in settings.</p>
            <Link className="button button-small button-secondary" to="/room-settings">
              Open settings
            </Link>
            <button
              className="button button-small button-danger"
              type="button"
              onClick={handleDeleteRoom}
            >
              Delete room
            </button>
          </div>
        )}

        <Link className="button button-small button-secondary" to="/lobby">
          Back to lobby
        </Link>
      </aside>
      {draggedPlayer &&
        createPortal(
          <div
            className="token-ghost"
            style={{
              width: `${TOKEN_BASE_REM}rem`,
              transform: `translate(${drag.x}px, ${drag.y}px) translate(-50%, -50%) scale(${drag.factor})`,
            }}
          >
            <PlayerCard player={draggedPlayer} onStatusChange={handleStatusChange} />
          </div>,
          document.body,
        )}
    </section>
  );
}

