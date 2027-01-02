/**
 * The front door of the server. Cloudflare runs this for addresses that start with /api/,
 * and sends everything else straight from the built website.
 */
import {
  CODE_LENGTH,
  makeCode,
  PROTOCOL_VERSION,
  readCode,
  readSetup,
} from '../online/protocol';
import type { NewGameReply, Refusal, ServerMessage } from '../online/protocol';
import type { GameRoom } from './GameRoom';

// Cloudflare looks for the class by name here, because wrangler.jsonc mentions it.
export { GameRoom } from './GameRoom';

/** What wrangler.jsonc connects this code to. */
export interface Env {
  ROOMS: DurableObjectNamespace<GameRoom>;
}

/** Longer than the setup of any real game. */
const MAX_SETUP_LENGTH = 2000;

export default {
  async fetch(request, env): Promise<Response> {
    const { pathname, searchParams } = new URL(request.url);
    const isCurrent = searchParams.get('v') === String(PROTOCOL_VERSION);

    if (pathname === '/api/games') {
      if (request.method !== 'POST') return new Response(null, { status: 405 });
      return isCurrent ? createGame(request, env) : new Response(null, { status: 409 });
    }

    const [, text] = /^\/api\/games\/([^/]+)\/socket$/.exec(pathname) ?? [];
    if (text === undefined) return new Response(null, { status: 404 });
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response(null, { status: 426 });
    }
    if (!isCurrent) return refuseSocket('version');
    const code = readCode(text);
    if (!code) return refuseSocket('not-found');
    // Hands the phone over to its game, and stays out of the conversation from then on.
    return env.ROOMS.getByName(code).fetch(request);
  },
} satisfies ExportedHandler<Env>;

/**
 * Says no over the WebSocket itself. If the connection were refused instead, the phone
 * wouldn't be told why: browsers keep that to themselves.
 */
function refuseSocket(reason: Refusal): Response {
  const { 0: phone, 1: here } = new WebSocketPair();
  here.accept();
  here.send(JSON.stringify({ type: 'refused', reason } satisfies ServerMessage));
  here.close(1000, reason);
  return new Response(null, { status: 101, webSocket: phone });
}

async function createGame(request: Request, env: Env): Promise<Response> {
  const text = await request.text();
  const setup = text.length <= MAX_SETUP_LENGTH ? readSetup(parse(text)) : null;
  if (!setup) return new Response(null, { status: 400 });

  // Two games with one code are very unlikely, so a second try is nearly always enough.
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = makeCode(crypto.getRandomValues(new Uint8Array(CODE_LENGTH)));
    const token = await env.ROOMS.getByName(code).create(code, setup);
    if (token) return Response.json({ code, token } satisfies NewGameReply);
  }
  return new Response(null, { status: 503 });
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
