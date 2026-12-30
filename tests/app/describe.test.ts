import { describe, expect, it } from 'vitest';
import { describeEvents, territoryLabel } from '../../src/app/describe';
import { applyAction, type Action, type GameState } from '../../src/core';
import { giveCards, position, rngForDice } from '../helpers/game';

/** Applies an action and returns the log lines it leads to. Player 0 is called You. */
function linesFor(state: GameState, action: Action): string[] {
  const named = {
    ...state,
    players: state.players.map((player, index) => ({
      ...player,
      name: ['You', 'Green', 'Orange'][index]!,
    })),
  };
  return describeEvents(named, applyAction(named, action).events);
}

describe('the game log', () => {
  const attacking = (theirs: number, ...dice: number[]) =>
    position(
      3,
      { i01: [0, 9], i02: [1, theirs], i05: [1, 1] },
      { rng: rngForDice(...dice) },
    );
  const attack: Action = { type: 'attack', player: 0, from: 'i01', to: 'i02', dice: 3 };

  it('shows the dice of a single roll', () => {
    expect(linesFor(attacking(4, 2, 6, 4, 3, 5), attack)).toEqual([
      'You rolled 6 4 2 against 5 3 at Larkspire. Lost 0, beat 2.',
    ]);
  });

  it('adds up a blitz in one line', () => {
    const state = position(3, { i01: [0, 9], i02: [1, 6], i05: [1, 1] }, { rng: 5 });
    const [line, ...rest] = linesFor(state, {
      type: 'blitz',
      player: 0,
      from: 'i01',
      to: 'i02',
    });
    expect(line).toMatch(/^You attacked Larkspire from Coldbarrow\. Lost \d, beat \d\.$/);
    expect(rest.length).toBeLessThanOrEqual(1);
  });

  it('reports a conquest, and a player being knocked out', () => {
    expect(linesFor(attacking(1, 6, 6, 6, 1), attack).at(-1)).toBe(
      'You took Larkspire from Green.',
    );
    const last = position(
      3,
      { i01: [0, 9], i02: [1, 1] },
      { rng: rngForDice(6, 6, 6, 1) },
    );
    expect(linesFor(last, attack).slice(-2)).toEqual([
      'You took Larkspire from Green.',
      'You knocked Green out.',
    ]);

    // The cards can't be traded until the next turn, so the log says where they went.
    const withCards = (ids: string[]) => linesFor(giveCards(last, 1, ids), attack).at(-1);
    expect(withCards(['i01'])).toBe('You knocked Green out and took 1 card.');
    expect(withCards(['i01', 'i02'])).toBe('You knocked Green out and took 2 cards.');
  });

  it('reads naturally when it happens to you', () => {
    const state = position(
      3,
      { i01: [0, 1], i02: [1, 9], i05: [2, 1] },
      { currentPlayer: 1, rng: rngForDice(6, 6, 6, 1) },
    );
    const action = { ...attack, player: 1, from: 'i02', to: 'i01' } as Action;
    expect(linesFor(state, action).slice(-2)).toEqual([
      'Green took Coldbarrow from you.',
      'Green knocked you out.',
    ]);
  });

  it('reports placing, trading and moving armies', () => {
    const reinforce = giveCards(
      position(3, { i04: [0, 1] }, { phase: 'reinforce', armiesToPlace: 3 }),
      0,
      ['i01', 'i04', 'i07'],
    );
    const place: Action = { type: 'place', player: 0, territory: 'i04', count: 1 };
    expect(linesFor(reinforce, place)).toEqual(['You placed 1 army on Emberfold.']);
    expect(
      linesFor(reinforce, { type: 'trade', player: 0, cards: ['i01', 'i04', 'i07'] }),
    ).toEqual(['You traded cards for 4 armies, plus 2 on Emberfold.']);

    const fortify = position(3, { i01: [0, 5], i02: [0, 1] }, { phase: 'fortify' });
    expect(
      linesFor(fortify, { type: 'fortify', player: 0, from: 'i01', to: 'i02', count: 4 }),
    ).toEqual(['You moved 4 armies from Coldbarrow to Larkspire.']);
  });

  it('stays quiet about phases and turns', () => {
    const state = position(3, { i01: [0, 5] });
    expect(linesFor(state, { type: 'endPhase', player: 0 })).toEqual([]);
  });
});

it('labels a territory for VoiceOver', () => {
  const state = position(3, { i01: [0, 5], i02: [1, 1] });
  state.players[0]!.color = 'blue';
  state.players[1]!.color = 'green';
  expect(territoryLabel(state, 'i01')).toBe('Coldbarrow, Blue, 5 armies');
  expect(territoryLabel(state, 'i02')).toBe('Larkspire, Green, 1 army');
});
