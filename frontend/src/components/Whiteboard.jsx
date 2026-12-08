import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { emitWithAck } from "../socket.js";
import { TOKEN_BASE_REM, rootFontPx } from "../hooks/useTokenDrag.js";
import PlayerCard from "./PlayerCard.jsx";

const FLUSH_INTERVAL_MS = 40;
const MAX_POINTS_PER_MESSAGE = 200;
const MIN_POINT_GAP = 0.0005; // fraction of the board; skips jitter-level moves

const round = (value) => Math.round(Math.min(1, Math.max(0, value)) * 10000) / 10000;

function newStrokeId() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

// Draws a stroke (or only its newer points, from `fromIndex`) onto a canvas of
// w x h pixels. Strokes are vectors in 0..1 board coordinates, sized as a
// fraction of the board width, so any canvas size renders the same picture.
// The eraser cuts through earlier strokes with destination-out compositing.
function drawStroke(ctx, stroke, w, h, fromIndex = 0) {
  const points = stroke.points;
  if (points.length === 0) return;
  const first = Math.max(0, fromIndex - 1);
  ctx.save();
  ctx.globalCompositeOperation = stroke.tool === "erase" ? "destination-out" : "source-over";
  ctx.strokeStyle = stroke.color;
  ctx.lineWidth = stroke.size * w;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(points[first][0] * w, points[first][1] * h);
  if (points.length - 1 === first) ctx.lineTo(points[first][0] * w, points[first][1] * h); // a single dot
  for (let i = first + 1; i < points.length; i += 1) ctx.lineTo(points[i][0] * w, points[i][1] * h);
  ctx.stroke();
  ctx.restore();
}

// The shared whiteboard: a fixed-shape board whose size follows the page. The
// GM draws vector strokes on a canvas, sent to everyone in small batches while
// drawing. Players' undocked cards sit above the canvas as tokens, positioned
// and sized as fractions of the board, so they stay put on resize and scroll.
export default function Whiteboard({
  socket,
  roomId,
  isGm,
  brush,
  boardRef,
  tokenPlayers,
  tokens,
  tokenScale,
  drag,
  canMove,
  onTokenPointerDown,
  onStatusChange,
  noteSentTo,
  onError,
}) {
  const canvasRef = useRef(null);
  const strokesRef = useRef([]);
  const strokeById = useRef(new Map());
  const drawing = useRef(null); // { stroke, pending: [], timer }
  const brushRef = useRef(brush);
  brushRef.current = brush;

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    strokesRef.current.forEach((stroke) => drawStroke(ctx, stroke, canvas.width, canvas.height));
  }, []);

  // Adds points to a stroke (creating it on first sight) and draws just those.
  const applyBatch = useCallback((batch) => {
    let stroke = strokeById.current.get(batch.id);
    if (!stroke) {
      stroke = { id: batch.id, tool: batch.tool, color: batch.color, size: batch.size, points: [] };
      strokeById.current.set(stroke.id, stroke);
      strokesRef.current.push(stroke);
    }
    const from = stroke.points.length;
    stroke.points.push(...batch.points);
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (ctx) drawStroke(ctx, stroke, canvas.width, canvas.height, from);
  }, []);

  // Keep the canvas pixel size and the token scaling inputs in step with the
  // board's rendered size (window resize, sidebar changes, browser zoom).
  useLayoutEffect(() => {
    const board = boardRef.current;
    const canvas = canvasRef.current;
    if (!board || !canvas) return undefined;
    const sync = () => {
      const dpr = window.devicePixelRatio || 1;
      const width = board.clientWidth;
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(board.clientHeight * dpr));
      board.style.setProperty("--board-w", String(width));
      board.style.setProperty("--token-base-px", String(TOKEN_BASE_REM * rootFontPx()));
      redraw();
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(board);
    window.addEventListener("resize", sync);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", sync);
    };
  }, [boardRef, redraw]);

  // Incoming strokes: the full picture on join, then batches from the GM.
  useEffect(() => {
    if (!socket) return undefined;
    const onState = (state) => {
      strokesRef.current = [];
      strokeById.current = new Map();
      (state?.strokes ?? []).forEach((stroke) => {
        const copy = { ...stroke, points: [...stroke.points] };
        strokesRef.current.push(copy);
        strokeById.current.set(copy.id, copy);
      });
      redraw();
    };
    socket.on("board:state", onState);
    const onRemove = ({ id }) => {
      strokeById.current.delete(id);
      strokesRef.current = strokesRef.current.filter((stroke) => stroke.id !== id);
      redraw();
    };
    const onClear = () => {
      strokesRef.current = [];
      strokeById.current = new Map();
      redraw();
    };
    socket.on("board:stroke", applyBatch);
    socket.on("board:remove", onRemove);
    socket.on("board:clear", onClear);
    return () => {
      socket.off("board:state", onState);
      socket.off("board:stroke", applyBatch);
      socket.off("board:remove", onRemove);
      socket.off("board:clear", onClear);
    };
  }, [socket, redraw, applyBatch]);

  // --- GM drawing ---------------------------------------------------------

  const flush = useCallback(() => {
    const current = drawing.current;
    if (!current) return;
    clearTimeout(current.timer);
    current.timer = null;
    const { stroke } = current;
    while (current.pending.length > 0) {
      const points = current.pending.splice(0, MAX_POINTS_PER_MESSAGE);
      emitWithAck(socket, "board:stroke", {
        roomId,
        id: stroke.id,
        tool: stroke.tool,
        color: stroke.color,
        size: stroke.size,
        points,
      }).catch((error) => onError?.(error.message));
    }
  }, [socket, roomId, onError]);

  useEffect(() => () => clearTimeout(drawing.current?.timer), []);

  function pointFrom(event) {
    const rect = canvasRef.current.getBoundingClientRect();
    return [round((event.clientX - rect.left) / rect.width), round((event.clientY - rect.top) / rect.height)];
  }

  function addPoint(point) {
    const current = drawing.current;
    const last = current.stroke.points[current.stroke.points.length - 1];
    if (last && Math.hypot(point[0] - last[0], point[1] - last[1]) < MIN_POINT_GAP) return;
    applyBatch({ ...current.stroke, points: [point] });
    current.pending.push(point);
    if (!current.timer) current.timer = setTimeout(flush, FLUSH_INTERVAL_MS);
  }

  function handlePointerDown(event) {
    if (!isGm || !socket || event.button > 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const { tool, color, size } = brushRef.current;
    // Brush size is stored as a fraction of the board width.
    const stroke = { id: newStrokeId(), tool, color, size: size / 1000, points: [] };
    const point = pointFrom(event);
    applyBatch({ ...stroke, points: [point] });
    drawing.current = {
      stroke: strokeById.current.get(stroke.id),
      pending: [point],
      timer: setTimeout(flush, FLUSH_INTERVAL_MS),
    };
  }
  function handlePointerMove(event) {
    if (!drawing.current) return;
    const events = event.nativeEvent.getCoalescedEvents?.() ?? [];
    (events.length > 0 ? events : [event]).forEach((e) => addPoint(pointFrom(e)));
  }

  function handlePointerUp() {
    if (!drawing.current) return;
    flush();
    drawing.current = null;
  }

  return (
    <div
      className="whiteboard"
      ref={boardRef}
      style={{ "--token-scale": tokenScale }}
      role="group"
      aria-label="Shared whiteboard"
    >
      <canvas
        ref={canvasRef}
        className={`whiteboard-canvas${isGm ? " whiteboard-canvas-draw" : ""}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      />
      {tokenPlayers.map((player) => {
        const position = tokens[player.accountId];
        const movable = canMove(player);
        const hidden = drag?.accountId === player.accountId && drag.outside;
        return (
          <div
            className={`board-token${hidden ? " board-token-hidden" : ""}`}
            key={player.accountId}
            style={{ left: `${position.x * 100}%`, top: `${position.y * 100}%` }}
            onPointerDown={
              movable
                ? (event) => {
                    const rect = event.currentTarget.getBoundingClientRect();
                    onTokenPointerDown(player, event, {
                      origin: position,
                      offset: {
                        dx: event.clientX - (rect.left + rect.width / 2),
                        dy: event.clientY - (rect.top + rect.height / 2),
                      },
                    });
                  }
                : undefined
            }
          >
            <PlayerCard player={player} onStatusChange={onStatusChange} noteSentTo={noteSentTo} draggable={movable} />
          </div>
        );
      })}
    </div>
  );
}
