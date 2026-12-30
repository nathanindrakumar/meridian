/**
 * The server's side of one online game.
 *
 * A Durable Object is like a Python object that lives on Cloudflare's network. There is
 * exactly one for each game code, it handles one event at a time, and it has its own
 * storage. While nothing happens, Cloudflare takes it out of memory but keeps the phones
 * connected. So anything that has to last goes into the storage or onto the connections,
 * and the constructor reads it back.
 *
 * What happens in a game is decided in src/online/room.ts. This file only listens, stores
 * and sends.
 */
import { DurableObject } from 'cloudflare:workers';
import type { PlayerColor } from '../core';
import {
  PING,
  PONG,
  REPLACED,
  readClientMessage,
  type ClientMessage,
  type GameSetup,
  type Refusal,
  type ServerMessage,
} from '../online/protocol';
import {
  act,
  colorOf,
  createRoom,
  isBotNext,
  join,
  lobbyOf,
  playBots,
  start,
  stepsFor,
  type Move,
  type Room,
} from '../online/room';
import { viewFor } from '../online/view';
import type { Env } from './index';

const ROOM = 'room';

/** Games are deleted when nobody has made a move for a day. */
const LIFETIME = 24 * 60 * 60 * 1000;

/**
 * How many moves the bots make in one go. Cloudflare limits how long the code may run for
 * each event, so a long series of moves is spread over several.
 */
const BOT_MOVES = 8;

/** More than 6 players need, even while their phones are reconnecting. */
const MAX_SOCKETS = 24;

/** Random numbers that nobody can predict, unlike those of the game itself. */
const seeds = () => crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;

/** What is remembered with each connection: whose phone it is. */
interface Attachment {
  color: PlayerColor;
}

export class GameRoom extends DurableObject<Env> {
  private room: Room | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Cloudflare answers these by itself, without starting this code.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
    // Nothing else happens until the stored game has been read.
    void ctx.blockConcurrencyWhile(async () => {
      this.room = (await ctx.storage.get<Room>(ROOM)) ?? null;
    });
  }

  /** Sets up a new game. Returns the host's token, or null if the code is taken. */
  async create(code: string, setup: GameSetup): Promise<string | null> {
    if (this.room) return null;
    const token = crypto.randomUUID();
    await this.save(createRoom(code, setup, token));
    return token;
  }

  /** A phone wants to connect. It says who it is in its first message. */
  override async fetch(): Promise<Response> {
    if (this.ctx.getWebSockets().length >= MAX_SOCKETS) {
      return new Response(null, { status: 503 });
    }
    const { 0: phone, 1: here } = new WebSocketPair();
    // Accepting it like this is what lets Cloudflare put a quiet game to sleep.
    this.ctx.acceptWebSocket(here);
    return new Response(null, { status: 101, webSocket: phone });
  }

  override async webSocketMessage(
    socket: WebSocket,
    data: string | ArrayBuffer,
  ): Promise<void> {
    const message = typeof data === 'string' ? readClientMessage(data) : null;
    if (!message) return;
    const { room } = this;
    if (!room) return refuse(socket, 'not-found');

    const color = ownerOf(socket);
    if (color) await this.handle(room, color, message);
    else if (message.type === 'join') await this.join(room, socket, message.name);
    else if (message.type === 'resume') this.resume(room, socket, message.token);
  }

  override async webSocketClose(socket: WebSocket): Promise<void> {
    this.sendConnected(socket);
  }

  override async webSocketError(socket: WebSocket): Promise<void> {
    this.sendConnected(socket);
  }

  /** The storage's alarm clock. It goes off for the bots, and to clean up in the end. */
  override async alarm(): Promise<void> {
    const { room } = this;
    if (!room) return;
    if (isBotNext(room)) {
      const next = playBots(room, BOT_MOVES, seeds);
      await this.finish(next.room, next.moves);
      return;
    }
    const lastMove = (await this.ctx.storage.get<number>('lastMove')) ?? 0;
    if (Date.now() - lastMove < LIFETIME) {
      await this.ctx.storage.setAlarm(lastMove + LIFETIME);
      return;
    }
    this.room = null;
    await this.ctx.storage.deleteAll();
    for (const socket of this.ctx.getWebSockets()) socket.close(1000, 'The game is over');
  }

  // -------------------------------------------------------------------------
  // Messages
  // -------------------------------------------------------------------------

  private async join(room: Room, socket: WebSocket, name: string): Promise<void> {
    const token = crypto.randomUUID();
    const next = join(room, name, token);
    if (typeof next === 'string') return refuse(socket, next);
    const saved = this.save(next);
    this.resume(next, socket, token);
    // The others see who has arrived.
    this.sendAll(() => ({ type: 'lobby', lobby: lobbyOf(next) }));
    await saved;
  }

  private resume(room: Room, socket: WebSocket, token: string): void {
    const color = colorOf(room, token);
    if (!color) return refuse(socket, 'not-found');

    // The phone's earlier connection may not have noticed yet that it is broken.
    for (const old of this.ctx.getWebSockets()) {
      if (old !== socket && ownerOf(old) === color) old.close(REPLACED, 'Opened again');
    }
    socket.serializeAttachment({ color } satisfies Attachment);
    send(socket, { type: 'welcome', token, color });
    if (room.game) {
      const game = viewFor(room.game, color);
      send(socket, { type: 'game', game, moves: room.moves });
    } else {
      send(socket, { type: 'lobby', lobby: lobbyOf(room) });
    }
    this.sendConnected();
  }

  private async handle(
    room: Room,
    color: PlayerColor,
    message: ClientMessage,
  ): Promise<void> {
    if (message.type === 'start') {
      const next = start(room, color, seeds);
      if (!next?.game) return;
      const { game, moves } = next;
      const saved = this.save(next);
      this.sendAll((each) => ({ type: 'game', game: viewFor(game, each), moves }));
      await saved;
    }
    if (message.type === 'act') {
      const next = act(room, color, message.action, message.seen, seeds);
      // A move that isn't allowed changes nothing, so there is nothing to tell anyone.
      if (next) await this.finish(next.room, next.moves);
    }
  }

  /** Stores a game that has moved on, and tells everyone what happened. */
  private async finish(room: Room, moves: Move[]): Promise<void> {
    const saved = this.save(room);
    this.sendAll((color) => ({ type: 'steps', steps: stepsFor(moves, color) }));
    await saved;
  }

  /**
   * Stores the game, and sets the alarm if a bot is next. Send messages before awaiting
   * this. Cloudflare holds them back until the game is safely stored, and nothing else can
   * happen in between that would send them in the wrong order.
   */
  private async save(room: Room): Promise<void> {
    this.room = room;
    const { storage } = this.ctx;
    // Changes to the storage that aren't separated by an await are stored together, or not
    // at all. So a game can never be left waiting for bots without an alarm to wake them.
    const writes: Promise<unknown>[] = [
      storage.put({ [ROOM]: room, lastMove: Date.now() }),
    ];
    if (isBotNext(room)) writes.push(storage.setAlarm(Date.now()));
    await Promise.all(writes);
    if ((await storage.getAlarm()) === null)
      await storage.setAlarm(Date.now() + LIFETIME);
  }

  // -------------------------------------------------------------------------
  // Sending
  // -------------------------------------------------------------------------

  /** Sends something to every player, made for each of them separately. */
  private sendAll(messageFor: (color: PlayerColor) => ServerMessage): void {
    for (const socket of this.ctx.getWebSockets()) {
      const color = ownerOf(socket);
      if (color) send(socket, messageFor(color));
    }
  }

  /** Tells everyone who has the game open, leaving out a connection that is closing. */
  private sendConnected(closing?: WebSocket): void {
    // Somebody who never got a seat was never shown as connected.
    if (closing && !ownerOf(closing)) return;
    const open = this.ctx
      .getWebSockets()
      .filter((it) => it !== closing && it.readyState === WebSocket.OPEN);
    const colors = new Set(open.flatMap((socket) => ownerOf(socket) ?? []));
    this.sendAll(() => ({ type: 'connected', colors: [...colors] }));
  }
}

function ownerOf(socket: WebSocket): PlayerColor | null {
  const attachment = socket.deserializeAttachment() as Attachment | null;
  return attachment?.color ?? null;
}

function send(socket: WebSocket, message: ServerMessage): void {
  try {
    socket.send(JSON.stringify(message));
  } catch {
    // The phone has just gone. It gets the whole game again when it comes back.
  }
}

function refuse(socket: WebSocket, reason: Refusal): void {
  send(socket, { type: 'refused', reason });
  socket.close(1000, reason);
}
