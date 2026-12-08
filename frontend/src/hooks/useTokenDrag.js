import { useCallback, useEffect, useRef, useState } from "react";

// A card shown on the board keeps this natural width and is scaled with a CSS
// transform, so its text and layout stay intact at every token size.
export const TOKEN_BASE_REM = 8.5;
const DRAG_THRESHOLD_PX = 5;

export function rootFontPx() {
  return Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
}

// How much to scale a card of natural width so it spans `tokenScale` of a board
// that is `boardWidthPx` wide.
export function tokenScaleFactor(tokenScale, boardWidthPx) {
  return (tokenScale * boardWidthPx) / (TOKEN_BASE_REM * rootFontPx());
}

const clamp01 = (value) => Math.min(1, Math.max(0, value));

// Drags a player card between the Players list and the whiteboard.
//
// While the pointer is over the board the token follows it live (positions are
// fractions of the board, so they hold at any window size or scroll position).
// Outside the board a floating copy follows the pointer. Releasing over the
// element marked [data-player-dock] docks the card; releasing anywhere else
// off the board puts it back where the drag began.
//
// `drag` is null when idle, else { accountId, x, y, outside, factor } for
// rendering the floating copy (`outside`) and hiding the board token.
export function useTokenDrag({ boardRef, tokenScale, onMove, onDock }) {
  const [drag, setDrag] = useState(null);
  const live = useRef({});
  live.current = { tokenScale, onMove, onDock };
  const cleanup = useRef(null);

  useEffect(() => () => cleanup.current?.(), []);

  // `origin` is the token's board position before the drag (null if docked).
  // `offset` is how far the pointer sat from the card's center when grabbed.
  const start = useCallback(
    (accountId, event, { origin = null, offset = { dx: 0, dy: 0 } } = {}) => {
      if (event.button > 0 || event.target.closest?.("input, button, a, textarea, select")) return;
      event.preventDefault();
      cleanup.current?.();

      const from = { x: event.clientX, y: event.clientY };
      let active = false;

      const place = (e, final) => {
        const board = boardRef.current;
        if (!board) return { inside: false };
        const rect = board.getBoundingClientRect();
        const inside = e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
        if (inside) {
          const x = clamp01((e.clientX - offset.dx - rect.left) / rect.width);
          const y = clamp01((e.clientY - offset.dy - rect.top) / rect.height);
          live.current.onMove(accountId, x, y, final);
        }
        return { inside, rect };
      };

      const finish = () => {
        window.removeEventListener("pointermove", handleMove);
        window.removeEventListener("pointerup", handleUp);
        window.removeEventListener("pointercancel", handleCancel);
        document.body.classList.remove("token-dragging");
        cleanup.current = null;
        setDrag(null);
      };

      const revert = () => {
        if (origin) live.current.onMove(accountId, origin.x, origin.y, true);
        else live.current.onDock(accountId);
      };

      function handleMove(e) {
        if (!active) {
          if (Math.hypot(e.clientX - from.x, e.clientY - from.y) < DRAG_THRESHOLD_PX) return;
          active = true;
          document.body.classList.add("token-dragging");
        }
        const { inside, rect } = place(e, false);
        setDrag((prev) => {
          if (inside) return prev && !prev.outside && prev.accountId === accountId ? prev : { accountId, outside: false };
          return {
            accountId,
            outside: true,
            x: e.clientX - offset.dx,
            y: e.clientY - offset.dy,
            factor: rect ? tokenScaleFactor(live.current.tokenScale, rect.width) : 1,
          };
        });
      }

      function handleUp(e) {
        const wasActive = active;
        if (!wasActive) return finish();
        const { inside } = place(e, true);
        if (!inside) {
          const overDock = document.elementsFromPoint(e.clientX, e.clientY).some((el) => el.closest("[data-player-dock]"));
          if (overDock) live.current.onDock(accountId);
          else revert();
        }
        finish();
      }

      function handleCancel() {
        if (active) revert();
        finish();
      }

      window.addEventListener("pointermove", handleMove);
      window.addEventListener("pointerup", handleUp);
      window.addEventListener("pointercancel", handleCancel);
      cleanup.current = () => {
        window.removeEventListener("pointermove", handleMove);
        window.removeEventListener("pointerup", handleUp);
        window.removeEventListener("pointercancel", handleCancel);
        document.body.classList.remove("token-dragging");
      };
    },
    [boardRef],
  );

  return { drag, start };
}
