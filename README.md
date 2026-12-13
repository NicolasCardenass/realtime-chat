# Realtime Chat

> 🇧🇷 Resumo em português no [final deste arquivo](#resumo-em-português).

**A real-time chat built to scale out.** Rooms, message history, presence, typing indicators and
read receipts over WebSockets — designed so that several server instances can run side by side,
coordinated through Redis.

> 🚧 Work in progress — see the [roadmap](./ROADMAP.md).

## Planned features

- Rooms with persistent message history and cursor-based pagination.
- Presence (who's online), typing indicators and read receipts.
- Typed real-time protocol shared by server and client, validated with zod.
- Horizontal scaling: Socket.IO Redis adapter, so users on different servers see each other.
- Reconnection handling with an outbox for messages sent while offline.

## Planned architecture

```mermaid
flowchart LR
    browser1([Browser]) --> lb[nginx<br/>sticky sessions]
    browser2([Browser]) --> lb
    lb --> s1[server #1<br/>Fastify + Socket.IO]
    lb --> s2[server #2<br/>Fastify + Socket.IO]
    s1 <--> redis[(Redis<br/>pub/sub + presence)]
    s2 <--> redis
    s1 --> pg[(PostgreSQL)]
    s2 --> pg
```

## Tech stack

| Area    | Technologies                                          |
| ------- | ----------------------------------------------------- |
| Server  | Node.js, TypeScript, Fastify, Socket.IO, Drizzle ORM  |
| Data    | PostgreSQL, Redis                                     |
| Client  | React, Vite                                           |
| Tooling | pnpm workspaces, ESLint, Prettier, Vitest, Playwright |

## Getting started

Requirements: Node.js 22+ and pnpm 10+.

```bash
pnpm install
pnpm --filter @chat/protocol build

# Server (needs PostgreSQL)
cp apps/server/.env.example apps/server/.env
pnpm --filter @chat/server build
pnpm --filter @chat/server db:migrate
pnpm --filter @chat/server dev          # http://localhost:4000/api/health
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
online), indicador de "digitando…" e confirmação de leitura, pensado para rodar em vários servidores
ao mesmo tempo coordenados pelo Redis. Projeto em desenvolvimento; o progresso está no
[roadmap](./ROADMAP.md).
