"use strict";

const DEFAULT_TOKEN_SCALE = 0.12;
const MAX_STROKES = 1500;
const MAX_POINTS_PER_STROKE = 5000;
const MAX_POINTS_PER_ROOM = 100000;

// In-memory whiteboard state per room: the ordered list of vector strokes,
// where each player's token sits, and the GM's token scale. Every coordinate is
// normalized (0..1 of the board's width/height) and sizes are a fraction of the
// board width, so any screen size renders the same picture. State is lost on
// server restart. Single-process only, like PresenceTracker.
class BoardState {
  constructor() {
    this.rooms = new Map(); // roomId -> { strokes, byId, pointCount, tokens, tokenScale }
  }

  room(roomId) {
    let room = this.rooms.get(roomId);
    if (!room) {
      room = { strokes: [], byId: new Map(), pointCount: 0, tokens: new Map(), tokenScale: DEFAULT_TOKEN_SCALE };
      this.rooms.set(roomId, room);
    }
    return room;
  }

  // Snapshot sent to someone who just joined.
  getState(roomId) {
    const room = this.rooms.get(roomId);
    if (!room) return { strokes: [], tokens: {}, tokenScale: DEFAULT_TOKEN_SCALE };
    return {
      strokes: room.strokes,
      tokens: Object.fromEntries(room.tokens),
      tokenScale: room.tokenScale,
    };
  }

  // Adds a batch of points to a stroke, creating the stroke on its first batch.
  // Returns the points that were actually kept (empty once a limit is hit).
  addStroke(roomId, { id, tool, color, size, points }) {
    const room = this.room(roomId);
    let stroke = room.byId.get(id);
    if (!stroke) {
      stroke = { id, tool, color, size, points: [] };
      room.strokes.push(stroke);
      room.byId.set(id, stroke);
    }
    const space = Math.max(0, MAX_POINTS_PER_STROKE - stroke.points.length);
    const kept = points.slice(0, space);
    stroke.points.push(...kept);
    room.pointCount += kept.length;
    this.trim(room);
    return kept;
  }

  // Drops the oldest strokes while the room is over its limits.
  trim(room) {
    while (room.strokes.length > 1 && (room.strokes.length > MAX_STROKES || room.pointCount > MAX_POINTS_PER_ROOM)) {
      const oldest = room.strokes.shift();
      room.byId.delete(oldest.id);
      room.pointCount -= oldest.points.length;
    }
  }

  // Removes the most recently added stroke. With a color, removes the latest pen
  // stroke of that color instead, so one color can be undone independently of the
  // others. Returns the removed stroke's id, or null if there was nothing to undo.
  undo(roomId, color = null) {
    const room = this.rooms.get(roomId);
    if (!room) return null;
    let index = room.strokes.length - 1;
    if (color) {
      index = -1;
      for (let i = room.strokes.length - 1; i >= 0; i -= 1) {
        if (room.strokes[i].tool === "pen" && room.strokes[i].color === color) {
          index = i;
          break;
        }
      }
    }
    if (index < 0) return null;
    const [removed] = room.strokes.splice(index, 1);
    room.byId.delete(removed.id);
    room.pointCount -= removed.points.length;
    return removed.id;
  }
  // Removes every stroke. Tokens and token size are kept.
  clearStrokes(roomId) {
    const room = this.rooms.get(roomId);
    if (!room) return;
    room.strokes = [];
    room.byId = new Map();
    room.pointCount = 0;
  }

  // x and y both null docks the token (removes it from the board).
  setToken(roomId, accountId, x, y) {
    const room = this.room(roomId);
    if (x === null || y === null) room.tokens.delete(accountId);
    else room.tokens.set(accountId, { x, y });
  }

  setTokenScale(roomId, scale) {
    this.room(roomId).tokenScale = scale;
  }

  clearRoom(roomId) {
    this.rooms.delete(roomId);
  }
}

module.exports = { BoardState, DEFAULT_TOKEN_SCALE, MAX_POINTS_PER_STROKE };
