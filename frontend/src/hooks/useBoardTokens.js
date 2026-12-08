import { useCallback, useEffect, useRef, useState } from "react";
import { emitWithAck } from "../socket.js";

const DEFAULT_TOKEN_SCALE = 0.12;
const SEND_INTERVAL_MS = 50;
const SCALE_DEBOUNCE_MS = 60;

function withToken(tokens, accountId, x, y) {
  const next = { ...tokens };
  if (x === null || y === null) delete next[accountId];
  else next[accountId] = { x, y };
  return next;
}

// Shared board state for player tokens: which players' cards are undocked onto
// the whiteboard (and where, as fractions of the board) and the GM's token
// size (also a fraction of the board width). Changes apply locally at once and
// are sent to the room; position updates during a drag are rate limited.
export function useBoardTokens(socket, roomId, onError) {
  const [tokens, setTokens] = useState({}); // accountId -> { x, y }
  const [tokenScale, setTokenScaleState] = useState(DEFAULT_TOKEN_SCALE);
  const lastSent = useRef(0);
  const scaleTimer = useRef(null);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useEffect(() => {
    if (!socket) return undefined;
    const onState = (state) => {
      setTokens(state?.tokens ?? {});
      if (typeof state?.tokenScale === "number") setTokenScaleState(state.tokenScale);
    };
    const onToken = ({ accountId, x, y }) => setTokens((current) => withToken(current, accountId, x, y));
    const onScale = ({ scale }) => setTokenScaleState(scale);
    socket.on("board:state", onState);
    socket.on("token:update", onToken);
    socket.on("board:scale", onScale);
    return () => {
      socket.off("board:state", onState);
      socket.off("token:update", onToken);
      socket.off("board:scale", onScale);
    };
  }, [socket]);

  useEffect(() => () => clearTimeout(scaleTimer.current), []);

  const send = useCallback(
    (event, payload) => {
      if (!socket) return;
      emitWithAck(socket, event, { roomId, ...payload }).catch((error) => onErrorRef.current?.(error.message));
    },
    [socket, roomId],
  );

  // `final` is the last position of a drag and is always sent.
  const moveToken = useCallback(
    (accountId, x, y, final = true) => {
      setTokens((current) => withToken(current, accountId, x, y));
      const now = performance.now();
      if (final || now - lastSent.current >= SEND_INTERVAL_MS) {
        lastSent.current = now;
        send("token:set", { accountId, x, y });
      }
    },
    [send],
  );

  const dockToken = useCallback(
    (accountId) => {
      setTokens((current) => withToken(current, accountId, null, null));
      send("token:set", { accountId, x: null, y: null });
    },
    [send],
  );

  const setTokenScale = useCallback(
    (scale) => {
      setTokenScaleState(scale);
      clearTimeout(scaleTimer.current);
      scaleTimer.current = setTimeout(() => send("board:scale", { scale }), SCALE_DEBOUNCE_MS);
    },
    [send],
  );

  return { tokens, tokenScale, moveToken, dockToken, setTokenScale };
}
