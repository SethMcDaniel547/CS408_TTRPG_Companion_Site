"use strict";

const { Server } = require("socket.io");
const { parseCookies } = require("../middleware/cookies");
const { BoardState } = require("../services/BoardState");
const {
  validateStatusUpdate,
  validateNotePass,
  validateStrokeBatch,
  validateUndoColor,
  validateTokenPosition,
  validateTokenScale,
} = require("../validation/validators");

const channel = (roomId) => `room:${roomId}`;
const accountChannel = (roomId, accountId) => `room:${roomId}:account:${accountId}`;

// Socket.IO adapter for live room updates. Like a controller it only
// authenticates, validates, and delegates to services; rules live in
// RoomService. Events:
//   client -> server  "room:join"    { roomId }                      (ack)
//                     "status:update" { roomId, statusText, grayedOut } (ack)
//                     "note:pass"     { roomId, toAccountId, text }   (ack)
//                     "board:stroke"  { roomId, id, tool, color, size, points } (GM only, ack)
//                     "board:scale"   { roomId, scale }               (GM only, ack)
//                     "board:undo"    { roomId, color? }              (GM only, ack)
//                     "board:clear"   { roomId }                      (GM only, ack)
//                     "token:set"     { roomId, accountId, x, y }     (GM: any player, player: self; ack)
//   server -> client  "note:received" { text }  (recipient only)
//                     "player:update" { accountId, present?, statusText?, grayedOut? }
//                     "board:state"   { strokes, tokens, tokenScale } (to the joiner)
//                     "board:stroke" / "board:scale" / "token:update"  (to everyone else)
//                     "board:remove"  { id } / "board:clear"          (to everyone, GM included)
function attachRoomSocket(httpServer, { authService, roomService, presence, cookieName, board = new BoardState(), logger = console }) {
  const io = new Server(httpServer, { serveClient: false });

  // Resolve the session cookie to an account id once per connection.
  io.use(async (socket, next) => {
    try {
      const session = authService.session(parseCookies(socket.request)[cookieName]);
      if (!session) return next(new Error("You must be signed in."));
      socket.data.accountId = await roomService.requireAccountId(session.username);
      next();
    } catch (error) {
      next(new Error(error.message || "Unable to authenticate."));
    }
  });

  io.on("connection", (socket) => {
    const { accountId } = socket.data;
    let joinedRoomId = null;
    let isPlayer = false;

    function leave() {
      if (joinedRoomId === null) return;
      const roomId = joinedRoomId;
      joinedRoomId = null;
      socket.leave(channel(roomId));
      socket.leave(accountChannel(roomId, accountId));
      if (!isPlayer) presence.disconnectGm(roomId);
      if (isPlayer && presence.disconnect(roomId, accountId)) {
        io.to(channel(roomId)).emit("player:update", { accountId, present: false });
      }
    }

    async function handle(ack, work) {
      try {
        await work();
        ack?.({ ok: true });
      } catch (error) {
        if (!error.statusCode) logger.error?.("Socket error:", error.message);
        ack?.({ ok: false, error: error.statusCode ? error.message : "Request failed." });
      }
    }

    socket.on("room:join", (payload, ack) =>
      handle(ack, async () => {
        const roomId = Number.parseInt(payload?.roomId, 10);
        if (!Number.isInteger(roomId) || roomId < 1) throw Object.assign(new Error("Invalid room id."), { statusCode: 400 });
        const access = await roomService.getAccess(roomId, accountId);
        leave();
        joinedRoomId = roomId;
        isPlayer = !access.isGm;
        socket.join(channel(roomId));
        socket.join(accountChannel(roomId, accountId));
        if (!isPlayer) presence.connectGm(roomId);
        if (isPlayer && presence.connect(roomId, accountId)) {
          socket.to(channel(roomId)).emit("player:update", { accountId, present: true });
        }
        socket.emit("board:state", board.getState(roomId));
      }),
    );

    socket.on("status:update", (payload, ack) =>
      handle(ack, async () => {
        const roomId = Number.parseInt(payload?.roomId, 10);
        if (roomId !== joinedRoomId) throw Object.assign(new Error("Join the room first."), { statusCode: 403 });
        const status = await roomService.updateStatus(roomId, accountId, validateStatusUpdate(payload));
        if (status) io.to(channel(roomId)).emit("player:update", { accountId, ...status });
      }),
    );

    // Delivered only to the recipient's own channel, never the room channel,
    // so the GM and other players never see it.
    socket.on("note:pass", (payload, ack) =>
      handle(ack, async () => {
        const roomId = Number.parseInt(payload?.roomId, 10);
        if (roomId !== joinedRoomId) throw Object.assign(new Error("Join the room first."), { statusCode: 403 });
        const { toAccountId, text } = validateNotePass(payload);
        await roomService.requireNotePassage(roomId, accountId, toAccountId);
        io.to(accountChannel(roomId, toAccountId)).emit("note:received", { text });
      }),
    );

    function requireJoined(payload) {
      const roomId = Number.parseInt(payload?.roomId, 10);
      if (roomId !== joinedRoomId) throw Object.assign(new Error("Join the room first."), { statusCode: 403 });
      return roomId;
    }

    function requireGm() {
      if (isPlayer) throw Object.assign(new Error("Only the GM can do that."), { statusCode: 403 });
    }

    // Vector stroke batches from the GM; relayed to everyone else as received.
    socket.on("board:stroke", (payload, ack) =>
      handle(ack, async () => {
        const roomId = requireJoined(payload);
        requireGm();
        const batch = validateStrokeBatch(payload);
        batch.points = board.addStroke(roomId, batch);
        if (batch.points.length > 0) socket.to(channel(roomId)).emit("board:stroke", batch);
      }),
    );

    // Undo removes the most recent stroke; clear removes all strokes. Both are
    // broadcast to the whole room, including the GM, who then updates the same
    // way everyone else does.
    socket.on("board:undo", (payload, ack) =>
      handle(ack, async () => {
        const roomId = requireJoined(payload);
        requireGm();
        const id = board.undo(roomId, validateUndoColor(payload));
        if (id) io.to(channel(roomId)).emit("board:remove", { id });
      }),
    );

    socket.on("board:clear", (payload, ack) =>
      handle(ack, async () => {
        const roomId = requireJoined(payload);
        requireGm();
        board.clearStrokes(roomId);
        io.to(channel(roomId)).emit("board:clear");
      }),
    );

    socket.on("board:scale", (payload, ack) =>
      handle(ack, async () => {
        const roomId = requireJoined(payload);
        requireGm();
        const scale = validateTokenScale(payload);
        board.setTokenScale(roomId, scale);
        socket.to(channel(roomId)).emit("board:scale", { scale });
      }),
    );

    // Moves or docks a player's token. The GM may move any player's; a player
    // only their own.
    socket.on("token:set", (payload, ack) =>
      handle(ack, async () => {
        const roomId = requireJoined(payload);
        const position = validateTokenPosition(payload);
        if (isPlayer && position.accountId !== accountId) {
          throw Object.assign(new Error("You can only move your own token."), { statusCode: 403 });
        }
        if (!isPlayer) await roomService.requireMember(roomId, position.accountId);
        board.setToken(roomId, position.accountId, position.x, position.y);
        socket.to(channel(roomId)).emit("token:update", position);
      }),
    );
    socket.on("room:leave", () => leave());
    socket.on("disconnect", () => leave());
  });

  return io;
}

module.exports = { attachRoomSocket };
