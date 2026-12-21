# Realtime Chat

[![CI](https://github.com/NicolasCardenass/realtime-chat/actions/workflows/ci.yml/badge.svg)](https://github.com/NicolasCardenass/realtime-chat/actions/workflows/ci.yml)

> 🇧🇷 Resumo em português no [final deste arquivo](#resumo-em-português).

**A real-time chat built to scale out.** Rooms, message history, presence, typing indicators and
read receipts over WebSockets — designed so that several server instances can run side by side,
coordinated through Redis.

![Two users chatting across two server replicas: unread badge, read receipt, presence and typing indicator](docs/chat.png)

## Features

- **Rooms** with persistent history, loaded page by page while scrolling up.
- **Presence**, **typing indicators** and **read receipts** ("Seen by"), plus unread counts per room.
- **Typed real-time protocol** shared by server and client and validated with zod on both ends.
- **Horizontal scaling:** two server replicas behind nginx, coordinated through Redis, so users
  connected to different servers talk to each other; stopping one replica loses no messages.
- **Offline-first sending:** an outbox queues messages while disconnected and delivers them in
  order on reconnect, without duplicates.
- **Abuse limits** shared across instances: messages per user, login attempts per IP.
- **Tested end to end:** server integration tests run two instances on one Redis, Playwright drives
  two browsers, and CI boots the whole Docker stack.

## Architecture

```mermaid
flowchart LR
    browser1([Browser]) --> lb[nginx<br/>least_conn]
    browser2([Browser]) --> lb
    lb --> s1[server #1<br/>Fastify + Socket.IO]
    lb --> s2[server #2<br/>Fastify + Socket.IO]
    s1 <--> redis[(Redis<br/>pub/sub + presence)]
    s2 <--> redis
    s1 --> pg[(PostgreSQL)]
    s2 --> pg
```

The repository is a pnpm workspace:

| Path                | What it is                                                       |
| ------------------- | ---------------------------------------------------------------- |
| `packages/protocol` | Event names, payload schemas (zod) and DTOs shared by both sides |
| `apps/server`       | Fastify REST API + Socket.IO server, Drizzle migrations          |
| `apps/web`          | React client (Vite, Tailwind), unit tests and Playwright e2e     |
| `deploy/nginx.conf` | Static client + load balancing across the replicas               |

## Tech stack

| Area    | Technologies                                          |
| ------- | ----------------------------------------------------- |
| Server  | Node.js, TypeScript, Fastify, Socket.IO, Drizzle ORM  |
| Data    | PostgreSQL, Redis                                     |
| Client  | React, Vite                                           |
| Tooling | pnpm workspaces, ESLint, Prettier, Vitest, Playwright |
| Deploy  | Docker, Docker Compose, nginx                         |

## Getting started

The quickest way to see everything running is Docker (see [below](#docker-the-full-stack)). For
development you need Node.js 22+, pnpm 10+ and PostgreSQL (Redis is optional with one instance).

```bash
pnpm install
pnpm --filter @chat/protocol build

# Server (needs PostgreSQL)
cp apps/server/.env.example apps/server/.env
pnpm --filter @chat/server build
pnpm --filter @chat/server db:migrate
pnpm --filter @chat/server dev          # http://localhost:4000/api/health
```

Web client (proxies `/api` and `/socket.io` to the server on port 4000):

```bash
pnpm --filter @chat/web dev             # http://localhost:5173
```

End-to-end tests build nothing themselves: build the server and client first, then Playwright
starts both (migrating `E2E_DATABASE_URL`) and drives two browsers as two users, covering live
messages, typing, presence, read receipts, unread badges and history paging:

```bash
pnpm --filter @chat/server build && pnpm --filter @chat/web build
E2E_DATABASE_URL=postgres://chat:chat@localhost:5432/chat_e2e pnpm --filter @chat/web e2e
```

Tests that need a database create and drop a throwaway one through an admin connection:

```bash
TEST_DATABASE_URL=postgres://postgres@localhost:5432/postgres pnpm test
```

### Authentication

`POST /api/auth/register` and `POST /api/auth/login` return a JWT. The client sends it as a
`Bearer` token to the REST API and in the Socket.IO handshake (`auth: { token }`); sockets without a
valid token are refused before connecting. Passwords are hashed with scrypt (salted, from Node's
standard library), and login takes the same time whether or not the email exists, so it doesn't
reveal which accounts are registered.

### Real-time protocol

Clients talk to the server over Socket.IO with events typed in `packages/protocol`. Every request
is answered through an acknowledgement with the same shape, so the client can simply
`await socket.emitWithAck(...)`:

```ts
const result = await socket.emitWithAck("message:send", { roomId, body: "Hi!", clientId });
// { ok: true, data: MessageDto } or { ok: false, error: "…", fieldErrors?: { body: "…" } }
```

| Client → server   | What it does                                                                     |
| ----------------- | -------------------------------------------------------------------------------- |
| `room:join`       | Join a room (idempotent); returns the room and who's online                      |
| `room:leave`      | Leave a room on every tab of the user                                            |
| `message:send`    | Store and broadcast a message; retries with the same `clientId` are deduplicated |
| `message:history` | Older messages, newest page first, with a cursor for the next page               |
| `typing:set`      | "I'm typing" / "I stopped" (no ack; dropped if not in the room)                  |
| `read:mark`       | Move the user's read receipt forward to a message                                |

| Server → client   | When                                                                  |
| ----------------- | --------------------------------------------------------------------- |
| `message:new`     | Someone else in a joined room sent a message                          |
| `presence:update` | A user's first tab entered or last tab left a room (full online list) |
| `typing:update`   | Someone else started or stopped typing                                |
| `read:update`     | A member's read receipt moved (also syncs the reader's other tabs)    |

Presence is derived from live sockets rather than stored flags, so it can't drift when a server
crashes. A user with several tabs counts once: opening another tab or closing one of them doesn't
generate an update.

Typing signals are throttled on the server (at most one broadcast every 2 seconds per tab) and
expire on their own after 5 seconds of silence, so a closed laptop never leaves "typing…" on
screen. Sending a message ends the indicator immediately.

Read receipts only move forward: one conditional `UPDATE` compares message sequences, so a lagging
tab can't undo a newer receipt. Room lists include an unread count (messages from others after
your receipt), and joining a room returns every member's receipt.

History pages are cut by the message sequence rather than by offset, so messages arriving while a
user scrolls back never shift or repeat older pages.

### Running several instances

Set `REDIS_URL` and every instance attaches the Socket.IO Redis adapter. Broadcasts, presence
queries (`fetchSockets`) and "leave this room on every tab" then reach sockets connected to any
instance. A test starts two servers on one database and one Redis, connects Ana to the first and
Bruno to the second, and checks that messages, presence, typing and read receipts cross over.

```bash
REDIS_URL=redis://localhost:6379 PORT=4000 INSTANCE_ID=a pnpm --filter @chat/server start
REDIS_URL=redis://localhost:6379 PORT=4001 INSTANCE_ID=b pnpm --filter @chat/server start
```

Typing timers stay in the memory of the instance that holds the typist's socket, which is enough
because that socket always talks to the same instance.

### Docker: the full stack

`docker compose up` runs everything the way it would be deployed: nginx serves the built client and
balances `/api` and `/socket.io` over **two server replicas**, which share Redis and PostgreSQL. A
one-shot `migrate` service applies the migrations before the replicas start, so they never race.

```bash
JWT_SECRET=$(openssl rand -hex 32) docker compose up --build
# http://localhost:8080, and the X-Upstream header shows which replica answered
curl -si http://localhost:8080/api/health
```

No sticky sessions are needed: client and server only use the WebSocket transport, so each
connection is one long-lived TCP stream that stays on the replica it opened on, and nginx can hand
new connections to the least busy one (`least_conn`). HTTP long-polling would need stickiness,
because its requests must keep hitting the server that holds the session. If a replica stops,
its clients reconnect through nginx to the other one, rejoin their rooms and flush their outbox;
users on both sides keep talking because the replicas exchange events through Redis.

### Limits

- **Messages:** 10 per user every 10 seconds (`MESSAGE_RATE_LIMIT`), counted across all tabs and,
  with Redis, across all instances. Over the limit, `message:send` fails with how long to wait.
- **Logins:** 10 attempts per minute per client IP; then `429` with `Retry-After`.
- **Payloads:** socket frames over 64 KB close the connection, long before a message's 2,000
  characters could matter.

With Redis the counters live in Redis (`INCR` plus an expiry set in the same transaction), so a
user can't get around a limit by being balanced onto another server.

### Offline and reconnection

Every message goes through an **outbox** in `localStorage` before it's sent. While offline the
composer says so, messages show as "Sending…", and they survive a reload; when the socket
reconnects they're delivered in order. A send whose acknowledgement never arrived is simply sent
again with the same `clientId`, which the server deduplicates, so nothing is lost or doubled. On
reconnect each open room rejoins and reloads its newest messages, and the signed-in user is cached
so the app still opens without a connection.

### Data model

```mermaid
erDiagram
    users ||--o{ rooms : creates
    users ||--o{ room_members : joins
    rooms ||--o{ room_members : has
    rooms ||--o{ messages : contains
    users ||--o{ messages : writes
    messages |o--o{ room_members : "last read by"
```

Messages are ordered by an identity column (`seq`) rather than by timestamp, so history is stable
even when two servers write in the same millisecond. A unique index on `(author_id, client_id)`
makes resending a message after a reconnect harmless.

## License

[MIT](./LICENSE) © Nicolas Cardenas

---

## Resumo em português

**Realtime Chat** é um chat em tempo real com salas, histórico de mensagens, presença (quem está
online), indicador de "digitando…", confirmação de leitura e contador de não lidas.

- **Servidor:** Fastify + Socket.IO em TypeScript, PostgreSQL (Drizzle) para as mensagens e Redis
  para ligar várias instâncias. Um protocolo tipado e validado com zod é compartilhado com o cliente.
- **Escala horizontal:** o `docker compose up` sobe duas réplicas do servidor atrás do nginx. Como
  o cliente usa só WebSocket, não são necessárias sticky sessions; o Redis repassa os eventos entre
  as réplicas, e derrubar uma delas não faz perder mensagens.
- **Offline:** mensagens enviadas sem conexão ficam numa fila (outbox) no navegador e são entregues
  em ordem quando a conexão volta, sem duplicar.
- **Qualidade:** testes de integração com dois servidores, testes de ponta a ponta com dois
  navegadores (Playwright) e CI que roda tudo, inclusive a stack Docker.

Para rodar: `JWT_SECRET=$(openssl rand -hex 32) docker compose up --build` e abrir
http://localhost:8080.
