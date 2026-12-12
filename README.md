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
pnpm lint
pnpm format:check
```

## License

[MIT](./LICENSE) © Nicolas Cardenas

---

## Resumo em português

**Realtime Chat** é um chat em tempo real com salas, histórico de mensagens, presença (quem está
online), indicador de "digitando…" e confirmação de leitura, pensado para rodar em vários servidores
ao mesmo tempo coordenados pelo Redis. Projeto em desenvolvimento; o progresso está no
[roadmap](./ROADMAP.md).
