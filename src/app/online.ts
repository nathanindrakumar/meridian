/**
 * Playing with friends on their own phones. This keeps the connection to the server, and
 * hands what arrives to the game store, which shows it.
 */
import { create } from 'zustand';
import type { PlayerColor } from '../core';
import {
  cleanName,
  PING,
  PONG,
  PROTOCOL_VERSION,
  readCode,
  REPLACED,
  type ClientMessage,
  type GameSetup,
  type Lobby,
  type NewGameReply,
  type Refusal,
  type ServerMessage,
} from '../online/protocol';
import { parse, readText, writeText } from './storage';
import { useGameStore } from './store';

/** This phone's place in an online game. */
interface OnlineSeat {
  code: string;
  /** Proves to the server that the seat is ours. */
  token: string;
}

/**
 * Why something didn't work: the server said no, there was no answer at all, or the game
 * was opened in another tab, which has the seat now.
 */
export type Problem = Refusal | 'offline' | 'elsewhere';

interface OnlineStore {
  /** The name to play under, remembered from last time. */
  name: string;
  /** The code from an invitation. It fills in the box on the Play Online screen. */
  invitation: string;
  /** The game to go back to. It is still here after the app has been closed. */
  seat: OnlineSeat | null;
  /** "off" when no game is open, and "connecting" also after losing the connection. */
  status: 'off' | 'connecting' | 'on';
  problem: Problem | null;
  /** Which player you are. */
  me: PlayerColor | null;
  /** The game while it waits to start. */
  lobby: Lobby | null;
  /** The players who have the game open right now. */
  connected: PlayerColor[];

  setName: (name: string) => void;
  /** Makes a new game, and takes the first seat. */
  host: (setup: GameSetup) => Promise<void>;
  /** Takes a seat in a friend's game. */
  join: (code: string) => void;
  /** Goes back to the game in `seat`. */
  rejoin: () => void;
  /** The host starts the game. */
  start: () => void;
  /** Closes the connection, but keeps the seat. */
  leave: () => void;
}

const SEAT_KEY = 'meridian.online';
const NAME_KEY = 'meridian.name';

function readSeat(): OnlineSeat | null {
  const found = parse(readText(SEAT_KEY) ?? '') as Partial<OnlineSeat> | null | undefined;
  const code = readCode(found?.code);
  return code && typeof found?.token === 'string' ? { code, token: found.token } : null;
}

export const useOnline = create<OnlineStore>()((set, get) => ({
  name: readText(NAME_KEY) ?? '',
  invitation: '',
  seat: readSeat(),
  status: 'off',
  problem: null,
  me: null,
  lobby: null,
  connected: [],

  setName: (name) => {
    set({ name });
    writeText(NAME_KEY, name);
  },

  host: async (setup) => {
    set({ status: 'connecting', problem: null });
    const reply = await requestGame(setup);
    if (typeof reply === 'string') {
      set({ status: 'off', problem: reply });
      return;
    }
    keepSeat(reply);
    get().rejoin();
  },

  join: (code) => {
    const name = cleanName(get().name, '');
    open(code, { type: 'join', name });
  },

  rejoin: () => {
    const { seat } = get();
    if (seat) open(seat.code, { type: 'resume', token: seat.token });
  },

  start: () => send({ type: 'start' }),

  leave: () => {
    disconnect();
    set({ status: 'off', me: null, lobby: null, connected: [], problem: null });
  },
}));

/** Remembers the seat, or forgets it if the game is over. */
function keepSeat(seat: OnlineSeat | null): void {
  useOnline.setState({ seat });
  writeText(SEAT_KEY, seat && JSON.stringify(seat));
}

async function requestGame(setup: GameSetup): Promise<NewGameReply | Problem> {
  try {
    const response = await fetch(`/api/games?v=${PROTOCOL_VERSION}`, {
      method: 'POST',
      body: JSON.stringify(setup),
    });
    if (response.status === 409) return 'version';
    if (!response.ok) return 'offline';
    return (await response.json()) as NewGameReply;
  } catch {
    return 'offline';
  }
}

/** Follows an invitation: a link that ends in ?game= and a code. Call it when the app opens. */
export function acceptInvitation(): void {
  const code = readCode(new URLSearchParams(location.search).get('game'));
  if (!code) return;
  // Take the code out of the address, or a reload would ask to join again.
  history.replaceState(null, '', '/');
  const { seat, rejoin } = useOnline.getState();
  useOnline.setState({ invitation: code });
  useGameStore.getState().show('online');
  if (seat?.code === code) rejoin();
}

export const invitationLink = (code: string) => `${location.origin}/?game=${code}`;

// ---------------------------------------------------------------------------
// The connection
//
// A phone drops its connections whenever it is locked or shows another app. So losing one
// is normal: this connects again by itself, and the server sends the whole game once more.
// ---------------------------------------------------------------------------

let socket: WebSocket | null = null;
/** The game to stay connected to, and what to say first. Null when no game is open. */
let target: { code: string; hello: ClientMessage } | null = null;
/** How many moves of the game have arrived. */
let moves = 0;
let failures = 0;
let lastHeard = 0;
let retry: ReturnType<typeof setTimeout> | undefined;

/** Between two checks that the connection still works, in milliseconds. */
const CHECK_TIME = 10_000;
/** Without a word from the server for this long, the connection must be broken. */
const SILENCE = 25_000;
/** How long the server gets to answer when the app comes back to the front. */
const ANSWER_TIME = 3000;

function open(code: string, hello: ClientMessage): void {
  target = { code, hello };
  failures = 0;
  useOnline.setState({ status: 'connecting', problem: null });
  connect();
}

function connect(): void {
  if (!target) return;
  const { code, hello } = target;
  hangUp();
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
  const path = `api/games/${code}/socket?v=${PROTOCOL_VERSION}`;
  const current = new WebSocket(`${scheme}://${location.host}/${path}`);
  socket = current;
  lastHeard = Date.now();

  current.onopen = () => current.send(JSON.stringify(hello));
  current.onmessage = ({ data }: MessageEvent<string>) => {
    lastHeard = Date.now();
    if (data !== PONG) handle(JSON.parse(data) as ServerMessage);
  };
  current.onclose = ({ code: reason }) => {
    if (reason === REPLACED) return giveUp('elsewhere');
    failures += 1;
    const { me } = useOnline.getState();
    // Before the first connection somebody is waiting for an answer, so give them one.
    if (!me && failures >= 3) return giveUp('offline');
    useOnline.setState({ status: 'connecting' });
    // Try again soon, and then less and less often: after 0.5, 1, 2, 4 and 8 seconds.
    retry = setTimeout(connect, Math.min(250 * 2 ** failures, 8000));
  };
}

/** Closes the connection without the usual attempt to get it back. */
function hangUp(): void {
  clearTimeout(retry);
  if (!socket) return;
  socket.onopen = socket.onmessage = socket.onclose = null;
  socket.close();
  socket = null;
}

function disconnect(): void {
  target = null;
  hangUp();
}

function giveUp(problem: Problem): void {
  disconnect();
  // This also leaves the game, if one was showing.
  useGameStore.getState().show('online');
  useOnline.setState({ status: 'off', me: null, lobby: null, connected: [], problem });
}

function send(message: ClientMessage): void {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

function handle(message: ServerMessage): void {
  const games = useGameStore.getState();
  switch (message.type) {
    case 'welcome': {
      if (!target) return;
      const { token, color } = message;
      keepSeat({ code: target.code, token });
      // From now on, come back to the same seat rather than asking for another one.
      target.hello = { type: 'resume', token };
      failures = 0;
      useOnline.setState({ status: 'on', me: color, invitation: '' });
      return;
    }
    case 'lobby':
      useOnline.setState({ lobby: message.lobby });
      games.show('lobby');
      return;
    case 'game': {
      const { me, leave } = useOnline.getState();
      if (!me) return;
      moves = message.moves;
      useOnline.setState({ lobby: null });
      games.showRemote(message.game, {
        me,
        leave,
        send: (action) => send({ type: 'act', action, seen: moves }),
      });
      if (message.game.phase === 'gameOver') keepSeat(null);
      return;
    }
    case 'steps':
      moves += message.steps.length;
      games.receive(message.steps);
      // The result will still be on the screen, but there is nothing to come back to.
      if (message.steps.some(({ changes }) => changes.phase === 'gameOver'))
        keepSeat(null);
      return;
    case 'connected':
      useOnline.setState({ connected: message.colors });
      return;
    case 'refused':
      // The seat is gone for good, unless only this copy of the app is the problem.
      if (target?.hello.type === 'resume' && message.reason === 'not-found')
        keepSeat(null);
      giveUp(message.reason);
  }
}

/** Finds out whether the connection still works, and replaces it if not. */
function check(patience: number): void {
  if (!target) return;
  if (socket?.readyState !== WebSocket.OPEN) return;
  if (Date.now() - lastHeard > patience) connect();
  else socket.send(PING);
}

/** Starts looking after the connection. Call it once, when the app opens. */
export function watchConnection(): void {
  setInterval(() => check(SILENCE), CHECK_TIME);

  // A connection that broke while the phone was locked often still looks fine. So when the
  // app comes back, ask for a sign of life, and don't wait for the usual time.
  const wakeUp = () => {
    if (document.visibilityState !== 'visible' || !target) return;
    if (socket?.readyState !== WebSocket.OPEN) return connect();
    const asked = Date.now();
    socket.send(PING);
    setTimeout(() => {
      if (target && lastHeard < asked) connect();
    }, ANSWER_TIME);
  };
  document.addEventListener('visibilitychange', wakeUp);
  window.addEventListener('online', wakeUp);
}
