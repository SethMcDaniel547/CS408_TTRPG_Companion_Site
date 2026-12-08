import PlayerCard from "./PlayerCard.jsx";

// Grid of the players' cards that are docked (not placed on the whiteboard).
// Pressing and dragging a card the viewer may move starts an undock; see
// useTokenDrag. `emptyText` explains an empty grid.
export default function PlayerGrid({
  players,
  onStatusChange,
  noteSentTo = null,
  canMove = () => false,
  onCardPointerDown,
  emptyText = "No players yet.",
}) {
  if (!players || players.length === 0) {
    return <p className="room-empty">{emptyText}</p>;
  }

  return (
    <ul className="player-grid">
      {players.map((player) => {
        const movable = canMove(player);
        return (
          <li key={player.accountId} onPointerDown={movable ? (event) => onCardPointerDown(player, event) : undefined}>
            <PlayerCard
              player={player}
              onStatusChange={onStatusChange}
              noteSentTo={noteSentTo}
              draggable={movable}
            />
          </li>
        );
      })}
    </ul>
  );
}
