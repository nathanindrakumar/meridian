import { expect, it } from 'vitest';
import {
  applyAction,
  chooseAction,
  createGame,
  legalActions,
  type GameState,
  type PlayerColor,
} from '../../src/core';
import { applyChanges, changesBetween, viewFor } from '../../src/online/view';
import { deepFreeze, giveCards, position } from '../helpers/game';

const withCards = () => {
  const state = giveCards(position(3, { i01: [0, 5] }), 0, ['i01', 'i04', 'i07']);
  return giveCards(state, 1, ['i02', 'i05']);
};
/** The turn order is shuffled, so the first player can have any colour. */
const first = (state: GameState) => state.players[0]!.color as PlayerColor;

it('shows your own cards, and only how many the others have', () => {
  const state = deepFreeze(withCards());
  const view = viewFor(state, first(state));
  expect(view.players[0]).toEqual(state.players[0]);
  expect(view.players.map((player) => player.cards.length)).toEqual([3, 2, 0]);

  // Not a trace of the others' cards, the deck, or the dice to come.
  const text = JSON.stringify(view.players.slice(1)) + JSON.stringify(view.deck);
  for (const card of [...state.players[1]!.cards, ...state.deck])
    expect(text).not.toContain(`"${card.id}"`);
  expect(view.deck).toEqual([]);
  expect(view.rng).toBe(0);
});

it('keeps everything that the screen needs to offer the right moves', () => {
  const state = withCards();
  state.phase = 'reinforce';
  state.armiesToPlace = 3;
  expect(legalActions(viewFor(state, first(state)))).toEqual(legalActions(state));
});

it('can be rebuilt from the changes alone, all through a game', () => {
  const seats = (['blue', 'green', 'sky'] as const).map((color) => ({
    name: color,
    color,
    kind: 'ai' as const,
    difficulty: 'normal' as const,
  }));
  let state = createGame({ mapId: 'islet', seats, seed: 5 });
  let shown = viewFor(state, 'green');
  let sent = 0;
  let whole = 0;
  while (state.phase !== 'gameOver') {
    state = applyAction(state, chooseAction(state)).state;
    const view = viewFor(state, 'green');
    // Over the network it becomes text and back.
    const text = JSON.stringify(changesBetween(shown, view));
    shown = applyChanges(shown, JSON.parse(text));
    expect(shown).toEqual(view);
    sent += text.length;
    whole += JSON.stringify(view).length;
  }
  expect(sent).toBeLessThan(whole / 3);
});
