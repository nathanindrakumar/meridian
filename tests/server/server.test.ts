/**
 * Talks to the real server, which Wrangler runs on this computer the way Cloudflare does.
 * The rules of a room have their own tests, in tests/online.
 */
import { unstable_startWorker } from 'wrangler';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { chooseAction, type Action, type GameState } from '../../src/core';
import type {
  ClientMessage,
  GameSetup,
  NewGameReply,
  ServerMessage,
} from '../../src/online/protocol';
import { applyChanges } from '../../src/online/view';

let worker: Awaited<ReturnType<typeof unstable_startWorker>>;
/** The server's address, without a slash at the end. */
let base: string;

beforeAll(async () => {
  worker = await unstable_startWorker({
    config: 'wrangler.jsonc',
    // The website itself isn't needed here, and may not have been built yet.
    assets: 'public',
    // Any free port, no files left behind, and no messages unless something is wrong.
    dev: { server: { port: 0 }, inspector: false, persist: false, logLevel: 'error' },
  });
  base = (await worker.url).origin;
});
afterAll(() => worker.dispose());

const setup: GameSetup = {
  mapId: 'islet',
  rules: { winPercent: 70 },
  name: 'Ana',
  // The last seat stays open.
  colors: ['blue', 'green', 'sky', 'orange'],
};

/** A phone without a screen: it keeps up with the game, and stores all it is told. */
class Client {
  game: GameState | null = null;
  token = '';
  moves = 0;
  heard: string[] = [];
  private socket: WebSocket;

  constructor(code: string, hello: ClientMessage, version = 1) {
    const url = `${base.replace('http', 'ws')}/api/games/${code}/socket?v=${version}`;
    this.socket = new WebSocket(url);
    this.socket.onopen = () => this.send(hello);
    this.socket.onmessage = ({ data }) => {
      this.heard.push(String(data));
      const message = JSON.parse(String(data)) as ServerMessage;
      if (message.type === 'welcome') this.token = message.token;
      if (message.type === 'game') ({ game: this.game, moves: this.moves } = message);
      if (message.type === 'steps') {
        for (const { changes } of message.steps)
          this.game = applyChanges(this.game!, changes);
        this.moves += message.steps.length;
      }
    };
  }

  send(message: ClientMessage | object): void {
    this.socket.send(JSON.stringify(message));
  }
  act(action: Action, seen = this.moves): void {
    this.send({ type: 'act', action, seen });
  }
  close(): void {
    this.socket.close();
  }
}

async function begin(): Promise<[Client, Client, Client]> {
  const reply = await fetch(`${base}/api/games?v=1`, {
    method: 'POST',
    body: JSON.stringify(setup),
  });
  const { code, token } = (await reply.json()) as NewGameReply;
  const ana = new Client(code, { type: 'resume', token });
  await expect.poll(() => ana.token).toBe(token);
  const ben = new Client(code, { type: 'join', name: 'Ben' });
  await expect.poll(() => ben.token).not.toBe('');
  const cat = new Client(code, { type: 'join', name: 'Cat' });
  await expect.poll(() => cat.token).not.toBe('');
  ana.send({ type: 'start' });
  await expect.poll(() => ana.game && ben.game && cat.game).not.toBeNull();
  return [ana, ben, cat];
}

const color = (game: GameState) => game.players[game.currentPlayer]?.color;

it('plays a whole game to the end, and keeps its secrets', async () => {
  const [ana, ben, cat] = await begin();
  const phones = { blue: ana, green: ben, sky: cat };
  expect(ana.game!.players.map((player) => player.name).sort()).toEqual([
    'Ana',
    'Ben',
    'Cat',
  ]);
  const deadline = Date.now() + 25_000;
  while (ana.game!.phase !== 'gameOver' && Date.now() < deadline) {
    const player = phones[color(ana.game!) as keyof typeof phones];
    const before = ana.moves;
    if (player.moves === before) {
      // Each phone decides with a bot's judgement, but only knows what it was told.
      const players = player.game!.players.map((it) => ({
        ...it,
        kind: 'ai' as const,
        difficulty: 'normal' as const,
      }));
      player.act(chooseAction({ ...player.game!, players, rng: before }));
    }
    while (ana.moves === before && Date.now() < deadline)
      await new Promise((done) => setTimeout(done, 1));
  }
  for (const phone of [ben, cat]) await expect.poll(() => phone.moves).toBe(ana.moves);
  expect(ana.game!.phase).toBe('gameOver');
  expect(ben.game!.territories).toEqual(ana.game!.territories);

  for (const [phone, own] of [
    [ana, 'blue'],
    [ben, 'green'],
    [cat, 'sky'],
  ] as const) {
    expect(phone.game).toMatchObject({ rng: 0, deck: [] });
    // Events travel next to the changes. Only a trade may name cards, because everybody
    // sees those.
    const heard = phone.heard.map((it) => JSON.parse(it) as ServerMessage);
    const steps = heard.flatMap((it) => (it.type === 'steps' ? it.steps : []));
    const events = steps.flatMap((step) => step.events);
    expect(events.some((event) => event.type === 'cardDrawn')).toBe(true);
    for (const event of events)
      if (event.type !== 'cardsTraded') expect(event).not.toHaveProperty('cards');

    for (const message of heard) {
      const states =
        message.type === 'game'
          ? [message.game]
          : message.type === 'steps'
            ? message.steps.map((step) => step.changes)
            : [];
      for (const { players = [], rng = 0, deck = [] } of states) {
        expect(rng).toBe(0);
        expect(deck).toEqual([]);
        const others = players.filter((it) => it.color !== own);
        for (const card of others.flatMap((it) => it.cards))
          expect(card.id).toMatch(/^hidden-/);
      }
    }
    phone.close();
  }
});

it('ignores nonsense and cheating', async () => {
  const [ana, ben, cat] = await begin();
  const { game, moves } = ana;
  const player = game!.currentPlayer;
  const mover = { blue: ana, green: ben, sky: cat }[color(game!) as 'blue'];
  const cheat = mover === ana ? ben : ana;
  const [own] = Object.entries(game!.territories).find(([, it]) => it.owner === player)!;
  const place = { type: 'place', player, territory: own, count: 1 } as const;

  cheat.act(place); // Moving for somebody else.
  cheat.act({ type: 'endPhase', player: 9 });
  cheat.send({ type: 'start' });
  cheat.send({ type: 'join', name: 'Me again' });
  cheat.send({ type: 'act', seen: moves, action: { type: 'win', player } });
  cheat.send({
    type: 'act',
    seen: moves,
    action: { ...place, territory: '__proto__' },
  });
  mover.act({ ...place, count: 1_000_000 });
  mover.act({ ...place, count: -5 });
  mover.act({ ...place, count: 0.5 });
  // The messages arrive in order, so only this last one has had any effect.
  mover.act(place);
  await expect.poll(() => mover.moves).toBe(moves + 1);
  await expect.poll(() => cheat.moves).toBe(moves + 1);
  const armies = (state: GameState) => state.territories[own]!.armies;
  expect(armies(mover.game!)).toBe(armies(game!) + 1);
  for (const phone of [ana, ben, cat]) phone.close();
});

it('refuses a setup that makes no sense, and an old app', async () => {
  const status = async (path: string, data?: unknown) => {
    const init = data ? { method: 'POST', body: JSON.stringify(data) } : {};
    return (await fetch(base + path, init)).status;
  };
  expect(await status('/api/games?v=1', setup)).toBe(200);
  expect(await status('/api/games?v=0', setup)).toBe(409);
  expect(await status('/api/games?v=1', { ...setup, mapId: 'atlantis' })).toBe(400);
  expect(await status('/api/games?v=1', { ...setup, more: 'x'.repeat(5000) })).toBe(400);
  expect(await status('/api/games?v=1')).toBe(405);
  expect(await status('/api/nothing?v=1')).toBe(404);
});

it('says why over the connection itself, where the app can hear it', async () => {
  const hello: ClientMessage = { type: 'join', name: 'Ben' };
  const answer = async (client: Client) => {
    await expect.poll(() => client.heard).toHaveLength(1);
    return JSON.parse(client.heard[0]!) as ServerMessage;
  };
  const refused = (reason: string) => ({ type: 'refused', reason });
  expect(await answer(new Client('ABC234', hello))).toEqual(refused('not-found'));
  expect(await answer(new Client('nonsense', hello))).toEqual(refused('not-found'));
  expect(await answer(new Client('ABC234', hello, 0))).toEqual(refused('version'));
});
