# TTRPG Companion

A browser app that adds table-talk atmosphere to online tabletop games: private
game rooms, characters with tokens, a shared whiteboard with player tokens,
player status, physics-based passing notes, and a personal notes page.

Stack: Node.js, Express, Socket.io, PostgreSQL, React + Vite, Jest + supertest.

## Pages

Landing, Sign in, Sign up, Lobby (create/join/search rooms), Characters
(create/update/delete), Notes (create/update/delete/search), Game room, Room
settings (GM).

## Setup and run (Linux or WSL)

Requirements: Node.js 20+, npm, PostgreSQL.

```bash
cp .env.example .env     # then edit DATABASE_URL and secrets
./start.sh               # installs deps, builds the frontend, sets up the DB, starts on http://localhost:3000
```

`./start.sh --help` lists options such as `--port`. For development without
the script:

```bash
npm install
npm run build            # builds frontend/dist
npm start                # serves API + built frontend
npm run dev:frontend     # optional: Vite dev server on :5173 (proxies /api and /socket.io to :3000)
```

Deploying to AWS EC2 is covered by `deploy/setup-ec2.sh` and `deploy/deploy.sh`.

## Tests

One command, no Docker or database needed:

```bash
npm install
npm test
```

This runs the unit suite: services with mocked dependencies, HTTP routes through
supertest, and the socket.io whiteboard and note events. Line coverage is about
76% (`npm run test:coverage` prints the report).

Repository SQL is tested against a real PostgreSQL in a throwaway Docker
container: `npm run test:integration:ci`. See `documentation/running-tests.md`.

### Coverage note

Backend coverage is above the 70% target. The frontend (React components, the
canvas whiteboard, matter.js physics, drag handling) has no automated tests
because it depends on a real browser (canvas, pointer events, layout).
It was checked manually and with Chrome Lighthouse (accessibility 94 to 100 on
every page, measured at 375 px and 1280 px, no horizontal scroll).

## Phone use

- Portrait works as normal. In landscape, and on narrow windows (under 64rem), the room
  stacks the whiteboard above the sidebar.
- GM drawing tools are collapsible. The room name and code are hidden on phones.
- The whiteboard has a Full screen button. Passed notes still drop in from the top.
- GM undo applies to the selected pen color, so one color can be undone and redrawn
  without touching the others.
