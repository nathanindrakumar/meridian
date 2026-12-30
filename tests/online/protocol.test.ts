import { describe, expect, it } from 'vitest';
import {
  cleanName,
  CODE_LENGTH,
  makeCode,
  readClientMessage,
  readCode,
  readSetup,
  type GameSetup,
} from '../../src/online/protocol';

const setup = (changes: Partial<Record<keyof GameSetup, unknown>> = {}): unknown => ({
  mapId: 'islet',
  rules: {},
  seats: [
    { name: 'Ana', color: 'blue', player: 'human' },
    { name: '', color: 'green', player: 'human' },
    { name: 'Red', color: 'vermillion', player: 'hard' },
  ],
  ...changes,
});

describe('game codes', () => {
  it('are easy to read out loud, and can be typed carelessly', () => {
    const code = makeCode(new Uint8Array([0, 1, 2, 30, 31, 255]));
    expect(code).toHaveLength(CODE_LENGTH);
    // Nothing that looks like another letter or digit.
    expect(code).not.toMatch(/[01ILO]/);
    expect(readCode(code)).toBe(code);
    expect(readCode(` ${code.slice(0, 3).toLowerCase()}-${code.slice(3)} `)).toBe(code);
  });

  it.each(['', 'ABC', 'ABCDEFG', 'ABCDE0', 'ABCDÉF', null, 7])('refuses %j', (text) => {
    expect(readCode(text)).toBeNull();
  });
});

describe('names', () => {
  it('are trimmed and cut to fit', () => {
    expect(cleanName('  Ana  ', 'Player 1')).toBe('Ana');
    expect(cleanName('Maximiliana Rose', 'Player 1')).toBe('Maximiliana');
    expect(cleanName('Bartholomew-James', 'Player 1')).toBe('Bartholomew-');
    expect(cleanName('Ana\n\u0000Bo', 'Player 1')).toBe('Ana Bo');
  });

  it.each(['', '   ', null, 12, {}])('fall back when given %j', (name) => {
    expect(cleanName(name, 'Player 2')).toBe('Player 2');
  });
});

describe('the setup of a new game', () => {
  it('is read back as it was sent', () => {
    expect(readSetup(setup())).toEqual(setup());
    const rules = { winPercent: 70, manualSetup: true, fortify: 'adjacent' };
    expect(readSetup(setup({ rules }))?.rules).toEqual(rules);
  });

  it('keeps only the rules that the New Game screen offers', () => {
    const rules = { winPercent: 1, startingArmies: [9999], fortify: 'anywhere' };
    expect(readSetup(setup({ rules }))?.rules).toEqual({});
  });

  const seat = (color: string, player = 'human') => ({ name: '', color, player });
  it.each([
    ['nothing', null],
    ['an unknown map', setup({ mapId: 'atlantis' })],
    ['no seats', setup({ seats: [] })],
    ['one seat', setup({ seats: [seat('blue')] })],
    ['two seats of one colour', setup({ seats: [seat('blue'), seat('blue')] })],
    ['an unknown colour', setup({ seats: [seat('blue'), seat('pink')] })],
    ['an unknown bot', setup({ seats: [seat('blue'), seat('green', 'genius')] })],
    ['a bot as the host', setup({ seats: [seat('blue', 'easy'), seat('green')] })],
    ['no friends', setup({ seats: [seat('blue'), seat('green', 'easy')] })],
  ])('is refused with %s', (_what, value) => {
    expect(readSetup(value)).toBeNull();
  });
});

describe('messages from a phone', () => {
  const read = (message: unknown) => readClientMessage(JSON.stringify(message));

  it.each([
    { type: 'join', name: 'Ben' },
    { type: 'resume', token: 'abc' },
    { type: 'start' },
    { type: 'act', seen: 3, action: { type: 'endPhase', player: 0 } },
    { type: 'act', seen: 3, action: { type: 'undoPlacement', player: 0 } },
    { type: 'act', seen: 3, action: { type: 'returnToAttack', player: 0 } },
    {
      type: 'act',
      seen: 0,
      action: { type: 'place', player: 1, territory: 'i01', count: 2 },
    },
    { type: 'act', seen: 0, action: { type: 'occupy', player: 1, count: 2 } },
    {
      type: 'act',
      seen: 0,
      action: { type: 'trade', player: 1, cards: ['a', 'b', 'c'] },
    },
    {
      type: 'act',
      seen: 0,
      action: { type: 'blitz', player: 1, from: 'i01', to: 'i02' },
    },
    {
      type: 'act',
      seen: 0,
      action: { type: 'attack', player: 1, from: 'i01', to: 'i02', dice: 3 },
    },
    {
      type: 'act',
      seen: 0,
      action: { type: 'fortify', player: 1, from: 'i01', to: 'i02', count: 3 },
    },
  ])('are read back as they were sent: %j', (message) => {
    expect(read(message)).toEqual(message);
  });

  it.each([
    null,
    [],
    {},
    { type: 'cheat' },
    { type: 'resume' },
    { type: 'act' },
    { type: 'act', seen: 0, action: { type: 'win', player: 0 } },
    { type: 'act', seen: 0, action: { type: 'endPhase' } },
    { type: 'act', seen: 0, action: { type: 'endPhase', player: '0' } },
    { type: 'act', seen: 0, action: { type: 'trade', player: 0, cards: 'abc' } },
    { type: 'act', seen: 0, action: { type: 'trade', player: 0, cards: [1, 2, 3] } },
    {
      type: 'act',
      seen: 0,
      action: { type: 'place', player: 0, territory: 1, count: 1 },
    },
    { type: 'act', seen: 0, action: { type: 'blitz', player: 0, from: 'i01' } },
  ])('are ignored if they make no sense: %j', (message) => {
    expect(read(message)).toBeNull();
  });

  it('are ignored if they are not JSON, or far too long', () => {
    expect(readClientMessage('hello')).toBeNull();
    expect(read({ type: 'join', name: 'x'.repeat(5000) })).toBeNull();
  });

  it('lose any field that does not belong', () => {
    const action = { type: 'endPhase', player: 0, extra: 'x' };
    expect(read({ type: 'act', seen: 1, action, more: 1 })).toEqual({
      type: 'act',
      seen: 1,
      action: { type: 'endPhase', player: 0 },
    });
  });
});
