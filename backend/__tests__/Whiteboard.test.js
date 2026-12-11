"use strict";

const http = require("node:http");
const { io: connect } = require("socket.io-client");
const { BoardState, MAX_POINTS_PER_STROKE } = require("../services/BoardState");
const { attachRoomSocket } = require("../realtime/roomSocket");
const { validateStrokeBatch, validateTokenPosition, validateTokenScale, validateUndoColor } = require("../validation/validators");

const stroke = (overrides = {}) => ({
  id: "s1",
  tool: "pen",
  color: "#FFAA00",
  size: 0.01,
  points: [[0.1, 0.2], [0.3, 0.4]],
  ...overrides,
});

describe("whiteboard validators", () => {
  it("accepts a normalized stroke batch and lower-cases the color", () => {
    expect(validateStrokeBatch(stroke()).color).toBe("#ffaa00");
  });

  it("rejects out-of-range points, bad tools, colors, sizes, and ids", () => {
    expect(() => validateStrokeBatch(stroke({ points: [[1.5, 0]] }))).toThrow();
    expect(() => validateStrokeBatch(stroke({ points: [] }))).toThrow();
    expect(() => validateStrokeBatch(stroke({ points: Array(201).fill([0, 0]) }))).toThrow();
    expect(() => validateStrokeBatch(stroke({ tool: "line" }))).toThrow();
    expect(() => validateStrokeBatch(stroke({ color: "red" }))).toThrow();
    expect(() => validateStrokeBatch(stroke({ size: 5 }))).toThrow();
    expect(() => validateStrokeBatch(stroke({ id: "bad id!" }))).toThrow();
  });

  it("validates token positions, docking, and scale", () => {
    expect(validateTokenPosition({ accountId: "2", x: 0.5, y: 1 })).toEqual({ accountId: 2, x: 0.5, y: 1 });
    expect(validateTokenPosition({ accountId: 2, x: null, y: null })).toEqual({ accountId: 2, x: null, y: null });
    expect(() => validateTokenPosition({ accountId: 2, x: 0.5, y: null })).toThrow();
    expect(() => validateTokenPosition({ accountId: 2, x: -0.1, y: 0.5 })).toThrow();
    expect(validateTokenScale({ scale: 0.1 })).toBe(0.1);
    expect(() => validateTokenScale({ scale: 2 })).toThrow();
  });
});

describe("BoardState", () => {
  it("appends batches to one stroke and returns them to late joiners", () => {
    const board = new BoardState();
    board.addStroke(1, validateStrokeBatch(stroke()));
    board.addStroke(1, validateStrokeBatch(stroke({ points: [[0.5, 0.5]] })));
    const { strokes } = board.getState(1);
    expect(strokes).toHaveLength(1);
    expect(strokes[0].points).toHaveLength(3);
  });

  it("caps the points kept in one stroke", () => {
    const board = new BoardState();
    for (let i = 0; i < 30; i += 1) {
      board.addStroke(1, validateStrokeBatch(stroke({ points: Array(200).fill([0.5, 0.5]) })));
    }
    expect(board.getState(1).strokes[0].points).toHaveLength(MAX_POINTS_PER_STROKE);
  });

  it("undoes the last stroke and clears all strokes but keeps tokens", () => {
    const board = new BoardState();
    board.addStroke(1, validateStrokeBatch(stroke({ id: "a" })));
    board.addStroke(1, validateStrokeBatch(stroke({ id: "b" })));
    board.setToken(1, 2, 0.5, 0.5);
    expect(board.undo(1)).toBe("b");
    expect(board.getState(1).strokes.map((s) => s.id)).toEqual(["a"]);
    board.clearStrokes(1);
    expect(board.getState(1).strokes).toEqual([]);
    expect(board.getState(1).tokens).toEqual({ 2: { x: 0.5, y: 0.5 } });
    expect(board.undo(1)).toBeNull();
    expect(board.undo(99)).toBeNull();
  });

  it("undoes only the latest pen stroke of a given color", () => {
    const board = new BoardState();
    board.addStroke(1, validateStrokeBatch(stroke({ id: "r1", color: "#e53935" })));
    board.addStroke(1, validateStrokeBatch(stroke({ id: "w1", color: "#ffffff" })));
    board.addStroke(1, validateStrokeBatch(stroke({ id: "r2", color: "#e53935" })));
    board.addStroke(1, validateStrokeBatch(stroke({ id: "e1", tool: "erase", color: "#e53935" })));
    expect(board.undo(1, "#e53935")).toBe("r2");
    expect(board.undo(1, "#e53935")).toBe("r1");
    expect(board.undo(1, "#e53935")).toBeNull();
    expect(board.getState(1).strokes.map((s) => s.id)).toEqual(["w1", "e1"]);
  });

  it("validates the optional undo color", () => {
    expect(validateUndoColor({})).toBeNull();
    expect(validateUndoColor({ color: "#E53935" })).toBe("#e53935");
    expect(() => validateUndoColor({ color: "red" })).toThrow("Invalid color.");
  });

  it("tracks token positions and docking per room", () => {
    const board = new BoardState();
    board.setToken(1, 2, 0.25, 0.75);
    expect(board.getState(1).tokens).toEqual({ 2: { x: 0.25, y: 0.75 } });
    board.setToken(1, 2, null, null);
    expect(board.getState(1).tokens).toEqual({});
    expect(board.getState(2).tokens).toEqual({});
  });
});

describe("whiteboard socket events", () => {
  const GM = 1;
  const PLAYERS = [2, 3];
  const ids = { gm: GM, p2: 2, p3: 3 };
  let server;
  let io;
  let port;
  const clients = [];

  beforeAll(async () => {
    server = http.createServer();
    io = attachRoomSocket(server, {
      authService: { session: (cookie) => (ids[cookie] ? { username: cookie } : null) },
      roomService: {
        requireAccountId: async (username) => ids[username],
        getAccess: async (_room, accountId) => ({ isGm: accountId === GM }),
        requireMember: async (_room, accountId) => {
          if (!PLAYERS.includes(accountId)) throw Object.assign(new Error("not in room"), { statusCode: 404 });
        },
      },
      presence: { connect: () => true, disconnect: () => true, connectGm: () => {}, disconnectGm: () => {} },
      cookieName: "sid",
      logger: { error: () => {} },
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = server.address().port;
  });

  afterAll(async () => {
    clients.forEach((client) => client.disconnect());
    await io.close();
  });

  const emit = (socket, event, payload) =>
    new Promise((resolve) => socket.emit(event, payload, resolve));

  async function join(name) {
    const socket = connect(`http://127.0.0.1:${port}`, { extraHeaders: { cookie: `sid=${name}` }, forceNew: true });
    clients.push(socket);
    const state = new Promise((resolve) => socket.once("board:state", resolve));
    await new Promise((resolve) => socket.on("connect", resolve));
    expect((await emit(socket, "room:join", { roomId: 7 })).ok).toBe(true);
    await state;
    return socket;
  }

  it("lets only the GM draw and relays strokes to players", async () => {
    const gm = await join("gm");
    const player = await join("p2");
    const received = new Promise((resolve) => player.once("board:stroke", resolve));

    expect((await emit(player, "board:stroke", { roomId: 7, ...stroke() })).ok).toBe(false);
    expect((await emit(gm, "board:stroke", { roomId: 7, ...stroke() })).ok).toBe(true);
    expect((await received).points).toHaveLength(2);

    const late = new Promise((resolve) => {
      const socket = connect(`http://127.0.0.1:${port}`, { extraHeaders: { cookie: "sid=p3" }, forceNew: true });
      clients.push(socket);
      socket.once("board:state", resolve);
      socket.on("connect", () => socket.emit("room:join", { roomId: 7 }, () => {}));
    });
    expect((await late).strokes).toHaveLength(1);
  });

  it("lets a player move only their own token, and the GM move any player's", async () => {
    const gm = await join("gm");
    const player = await join("p2");
    const update = new Promise((resolve) => player.once("token:update", resolve));

    expect((await emit(player, "token:set", { roomId: 7, accountId: 3, x: 0.5, y: 0.5 })).ok).toBe(false);
    expect((await emit(player, "token:set", { roomId: 7, accountId: 2, x: 0.5, y: 0.5 })).ok).toBe(true);
    expect((await emit(gm, "token:set", { roomId: 7, accountId: 99, x: 0.5, y: 0.5 })).ok).toBe(false);
    expect((await emit(gm, "token:set", { roomId: 7, accountId: 2, x: 0.1, y: 0.9 })).ok).toBe(true);
    expect(await update).toEqual({ accountId: 2, x: 0.1, y: 0.9 });
  });

  it("lets only the GM undo and clear, broadcasting to everyone", async () => {
    const gm = await join("gm");
    const player = await join("p2");
    await emit(gm, "board:stroke", { roomId: 7, ...stroke({ id: "u1" }) });
    const removed = new Promise((resolve) => player.once("board:remove", resolve));
    const gmRemoved = new Promise((resolve) => gm.once("board:remove", resolve));

    expect((await emit(player, "board:undo", { roomId: 7 })).ok).toBe(false);
    expect((await emit(gm, "board:undo", { roomId: 7 })).ok).toBe(true);
    const { id } = await removed;
    expect((await gmRemoved).id).toBe(id);

    const cleared = new Promise((resolve) => player.once("board:clear", resolve));
    expect((await emit(player, "board:clear", { roomId: 7 })).ok).toBe(false);
    expect((await emit(gm, "board:clear", { roomId: 7 })).ok).toBe(true);
    await cleared;
  });

  it("lets only the GM change the token scale", async () => {
    const gm = await join("gm");
    const player = await join("p2");
    const scaled = new Promise((resolve) => player.once("board:scale", resolve));

    expect((await emit(player, "board:scale", { roomId: 7, scale: 0.2 })).ok).toBe(false);
    expect((await emit(gm, "board:scale", { roomId: 7, scale: 0.2 })).ok).toBe(true);
    expect(await scaled).toEqual({ scale: 0.2 });
  });
});
