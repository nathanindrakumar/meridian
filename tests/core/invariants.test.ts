/**
 * Plays whole games with random legal moves and checks facts that must always hold.
 * This finds problems in odd positions that nobody thought to write a test for.
 */
import { describe, expect, it } from 'vitest';
import type { GameEvent, GameState } from '../../src/core';
import { allCards, deepFreeze } from '../helpers/game';
import { gameNumber, playRandomly } from '../helpers/random-games';

const GAMES = 500;

/** Returns a description of the first rule of the universe that `state` breaks. */
function findProblem(state: GameState, cardCount: number): string | null {
  const owners = new Set<number>();
  for (const [id, { owner, armies }] of Object.entries(state.territories)) {
    if (!state.players[owner]) return `${id} has no owner`;
    if (!Number.isInteger(armies) || armies < 1) return `${id} has ${armies} armies`;
    owners.add(owner);
  }
  const cards = allCards(state);
  if (cards.length !== cardCount) return `there are ${cards.length} cards`;
  if (new Set(cards.map((card) => card.id)).size !== cardCount)
    return 'a card is doubled';

  for (const [index, player] of state.players.entries()) {
    if (player.alive !== owners.has(index))
      return `player ${index} is wrongly alive or out`;
    if (!player.alive && player.cards.length > 0)
      return `player ${index} is out with cards`;
  }
  const current = state.players[state.currentPlayer];
  if (!current?.alive || current.kind === 'neutral') return 'the wrong player is to move';
  if (state.armiesToPlace < 0) return 'there are negative armies to place';
  if ((state.conquest !== null) !== (state.phase === 'occupy'))
    return 'conquest is stale';
  if ((state.winner !== null) !== (state.phase === 'gameOver')) return 'winner is wrong';
  return null;
}

const armiesOnBoard = (state: GameState): number =>
  Object.values(state.territories).reduce((sum, { armies }) => sum + armies, 0);

/** How many armies the board should gain or lose, going by the events. */
function expectedChange(events: GameEvent[], tradeBonus: number): number {
  let change = 0;
  for (const event of events) {
    if (event.type === 'armiesPlaced') change += event.count;
    if (event.type === 'placementUndone') change -= event.count;
    if (event.type === 'cardsTraded' && event.bonusTerritory) change += tradeBonus;
    if (event.type === 'diceRolled')
      change -= event.attackerLosses + event.defenderLosses;
  }
  return change;
}

/** Follows the armiesMoved events to check that every move really happened. */
function checkMoves(before: GameState, after: GameState, events: GameEvent[]): void {
  // Rolls and placements change the same territories, so look at pure moves only.
  if (events.some((event) => event.type === 'diceRolled')) return;
  for (const event of events) {
    if (event.type !== 'armiesMoved') continue;
    const gained =
      after.territories[event.to]!.armies - before.territories[event.to]!.armies;
    if (gained !== event.count) throw new Error(`${event.to} gained ${gained} armies`);
  }
}

describe(`${GAMES} random games`, () => {
  it('never break the rules of the board, and always finish', () => {
    for (let n = 0; n < GAMES; n++) {
      const start = gameNumber(n);
      const cardCount = allCards(start).length;
      let step = 0;
      const end = playRandomly(start, (state) => {
        const problem = findProblem(state, cardCount);
        if (problem) throw new Error(`Game ${n}, step ${step}: ${problem}`);
        step += 1;
      });
      const share =
        Object.values(end.territories).filter(({ owner }) => owner === end.winner)
          .length / 12;
      expect(share * 100).toBeGreaterThanOrEqual(end.rules.winPercent);
    }
  });
});

it('no army appears, vanishes or moves without an event saying so', () => {
  for (let n = 0; n < 100; n++) {
    let before = gameNumber(n);
    playRandomly(before, (state, events) => {
      const change = armiesOnBoard(state) - armiesOnBoard(before);
      if (change !== expectedChange(events, state.rules.tradeTerritoryBonus)) {
        throw new Error(`Game ${n}: ${change} armies after ${JSON.stringify(events)}`);
      }
      checkMoves(before, state, events);
      before = state;
    });
  }
});

it('the same seed always produces an identical game', () => {
  for (let n = 0; n < 25; n++) {
    const first = playRandomly(gameNumber(n), () => {});
    expect(playRandomly(gameNumber(n), () => {})).toStrictEqual(first);
  }
});

it('a game survives JSON at every step, and applyAction never changes its input', () => {
  for (let n = 0; n < 10; n++) {
    playRandomly(gameNumber(n), (state) => {
      expect(JSON.parse(JSON.stringify(state))).toStrictEqual(state);
      deepFreeze(state);
    });
  }
});
