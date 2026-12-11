"use strict";

const { AppError } = require("../errors/AppError");

// Input validation used at the controller boundary (architecture guide, backend
// rule 3). Controllers validate raw req.body here and pass only clean, typed
// values into services. Invalid input is rejected with a 400 before it reaches
// any domain logic.

function asString(value) {
  return typeof value === "string" ? value : "";
}

function validateCredentials(body) {
  const username = asString(body.username).trim();
  const password = asString(body.password);
  const email = asString(body.email).trim() || null;

  if (
    !/^[A-Za-z0-9_]{3,32}$/.test(username) ||
    password.length < 8 ||
    password.length > 128
  ) {
    throw new AppError(
      "Username must be 3-32 letters, numbers, or underscores, and password must be 8-128 characters.",
      400,
    );
  }
  return { username, password, email };
}

function validateRoomName(body) {
  const roomname = asString(body.roomname).trim();
  if (roomname.length < 1 || roomname.length > 64) {
    throw new AppError("Room name must be 1-64 characters.", 400);
  }
  return roomname;
}

function validateRoomCode(body) {
  const roomCode = asString(body.roomCode).trim().toUpperCase();
  if (!/^[A-Z0-9]{8}$/.test(roomCode)) {
    throw new AppError("Room codes are 8 characters.", 400);
  }
  return roomCode;
}

function validateMemberUsername(body) {
  const username = asString(body.username).trim();
  if (!/^[A-Za-z0-9_]{3,32}$/.test(username)) {
    throw new AppError("Provide a valid username to add.", 400);
  }
  return username;
}

function validateId(raw, label = "id") {
  const id = Number.parseInt(raw, 10);
  if (!Number.isInteger(id) || id < 1) {
    throw new AppError(`Invalid ${label}.`, 400);
  }
  return id;
}

function validateCharacter(body) {
  const name = asString(body.name).trim();
  const info = asString(body.info);
  if (name.length < 1 || name.length > 80) {
    throw new AppError("Character name must be 1-80 characters.", 400);
  }
  if (info.length > 10000) {
    throw new AppError("Character information must be 10000 characters or fewer.", 400);
  }
  return { name, info };
}

function validateNote(body) {
  const title = asString(body.title).trim();
  const text = asString(body.body);
  if (title.length < 1 || title.length > 120) {
    throw new AppError("Note title must be 1-120 characters.", 400);
  }
  if (text.length > 20000) {
    throw new AppError("Notes must be 20000 characters or fewer.", 400);
  }
  return { title, body: text };
}

function validateStatusUpdate(body) {
  const update = {};
  if (body?.statusText !== undefined) {
    if (typeof body.statusText !== "string" || body.statusText.length > 100) {
      throw new AppError("Status must be 100 characters or fewer.", 400);
    }
    update.statusText = body.statusText;
  }
  if (body?.grayedOut !== undefined) {
    if (typeof body.grayedOut !== "boolean") {
      throw new AppError("Invalid gray-out value.", 400);
    }
    update.grayedOut = body.grayedOut;
  }
  return update;
}

const PASSED_NOTE_MAX_LENGTH = 1000;

// A note passed live between players. Never persisted; text only.
function validateNotePass(body) {
  const toAccountId = Number.parseInt(body?.toAccountId, 10);
  if (!Number.isInteger(toAccountId) || toAccountId < 1) {
    throw new AppError("Choose a player to pass the note to.", 400);
  }
  if (typeof body?.text !== "string" || body.text.trim() === "") {
    throw new AppError("A note cannot be empty.", 400);
  }
  if (body.text.length > PASSED_NOTE_MAX_LENGTH) {
    throw new AppError("Passed notes must be 1000 characters or fewer.", 400);
  }
  return { toAccountId, text: body.text };
}

const STROKE_BATCH_MAX_POINTS = 200;

function isUnit(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
}

// A batch of whiteboard stroke points. Coordinates are normalized 0..1 and the
// brush size is a fraction of the board width.
function validateStrokeBatch(body) {
  const id = body?.id;
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,40}$/.test(id)) {
    throw new AppError("Invalid stroke.", 400);
  }
  if (body.tool !== "pen" && body.tool !== "erase") {
    throw new AppError("Invalid drawing tool.", 400);
  }
  if (typeof body.color !== "string" || !/^#[0-9a-fA-F]{6}$/.test(body.color)) {
    throw new AppError("Invalid color.", 400);
  }
  if (typeof body.size !== "number" || !(body.size >= 0.001 && body.size <= 0.2)) {
    throw new AppError("Invalid brush size.", 400);
  }
  if (!Array.isArray(body.points) || body.points.length < 1 || body.points.length > STROKE_BATCH_MAX_POINTS) {
    throw new AppError("Invalid stroke points.", 400);
  }
  const points = body.points.map((point) => {
    if (!Array.isArray(point) || point.length !== 2 || !isUnit(point[0]) || !isUnit(point[1])) {
      throw new AppError("Invalid stroke points.", 400);
    }
    return [point[0], point[1]];
  });
  return { id, tool: body.tool, color: body.color.toLowerCase(), size: body.size, points };
}

// Optional color for a per-color undo. Returns a lowercase #rrggbb, or null for
// a plain "undo the last stroke".
function validateUndoColor(body) {
  if (body?.color === undefined || body.color === null) return null;
  if (typeof body.color !== "string" || !/^#[0-9a-fA-F]{6}$/.test(body.color)) {
    throw new AppError("Invalid color.", 400);
  }
  return body.color.toLowerCase();
}

// Where a token sits on the board. x and y both null means docked.
function validateTokenPosition(body) {
  const accountId = Number.parseInt(body?.accountId, 10);
  if (!Number.isInteger(accountId) || accountId < 1) {
    throw new AppError("Invalid player.", 400);
  }
  if (body.x === null && body.y === null) return { accountId, x: null, y: null };
  if (!isUnit(body.x) || !isUnit(body.y)) {
    throw new AppError("Invalid token position.", 400);
  }
  return { accountId, x: body.x, y: body.y };
}

// Token width as a fraction of the board width.
function validateTokenScale(body) {
  if (typeof body?.scale !== "number" || !(body.scale >= 0.04 && body.scale <= 0.3)) {
    throw new AppError("Invalid token size.", 400);
  }
  return body.scale;
}

const TOKEN_MAX_BYTES = 2 * 1024 * 1024;

// Detects the real image type from magic bytes rather than trusting the
// client-supplied Content-Type header.
function detectImageType(buffer) {
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return "image/png";
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }
  if (buffer.length >= 6 && ["GIF87a", "GIF89a"].includes(buffer.subarray(0, 6).toString("latin1"))) {
    return "image/gif";
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("latin1") === "RIFF" &&
    buffer.subarray(8, 12).toString("latin1") === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

function validateTokenImage(body) {
  if (!Buffer.isBuffer(body) || body.length === 0) {
    throw new AppError("Upload a PNG, JPEG, GIF, or WebP image.", 400);
  }
  if (body.length > TOKEN_MAX_BYTES) {
    throw new AppError("Token images must be 2 MB or smaller.", 400);
  }
  const contentType = detectImageType(body);
  if (!contentType) {
    throw new AppError("Token must be a PNG, JPEG, GIF, or WebP image.", 400);
  }
  return { data: body, contentType };
}

module.exports = {
  TOKEN_MAX_BYTES,
  validateCharacter,
  validateNote,
  validateStatusUpdate,
  validateNotePass,
  validateStrokeBatch,
  validateUndoColor,
  validateTokenPosition,
  validateTokenScale,
  validateTokenImage,
  validateCredentials,
  validateRoomName,
  validateRoomCode,
  validateMemberUsername,
  validateId,
};
