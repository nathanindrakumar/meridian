/** Checks that legalActions lists exactly the moves that applyAction accepts. */
import { describe, expect, it } from 'vitest';
import {
  applyAction,
  legalActions,
  RuleError,
  type Action,
  type GameState,
} from '../../src/core';
import { isListed } from '../helpers/game';
import { gameNumber, playRandomly } from '../helpers/random-games';

describe('legalActions agrees with applyAction', () => {
  /** A broad mix of moves, most of them illegal, for checking one position. */
  function* candidates(state: GameState): Generator<Action> {
    const player = state.currentPlayer;
    const ids = Object.keys(state.territories);
    const counts = [0, 1, 2, 3, state.armiesToPlace, state.armiesToPlace + 1];

    yield { type: 'endPhase', player };
    yield { type: 'endPhase', player: (player + 1) % state.players.length };
    yield { type: 'undoPlacement', player };
    yield { type: 'returnToAttack', player };
    for (let count = 0; count <= 12; count++) yield { type: 'occupy', player, count };
    for (const from of ids) {
      for (const count of counts) yield { type: 'place', player, territory: from, count };
      const armies = state.territories[from]!.armies;
      for (const to of ids) {
        yield { type: 'blitz', player, from, to };
        for (const dice of [0, 1, 2, 3, 4])
          yield { type: 'attack', player, from, to, dice };
        for (const count of [0, 1, armies - 1, armies]) {
          yield { type: 'fortify', player, from, to, count };
        }
      }
    }
    const hand = state.players[player]!.cards.map((card) => card.id);
    for (const a of hand) {
      for (const b of hand)
        for (const c of hand) yield { type: 'trade', player, cards: [a, b, c] };
    }
  }

  const accepts = (state: GameState, action: Action): boolean => {
    try {
      applyAction(state, action);
      return true;
    } catch (error) {
      // Anything but a RuleError is a bug in the engine, not a refusal.
      if (!(error instanceof RuleError)) throw error;
      return false;
    }
  };

  it('on every kind of move, in positions from every phase', () => {
    const checked = new Map<string, number>();
    let step = 0;
    for (let n = 0; n < 50; n++) {
      playRandomly(gameNumber(n), (state) => {
        // Check a few positions for each phase and player count. Taking every 7th step
        // spreads them out, because neighbouring positions are almost the same.
        step += 1;
        const key = `${state.phase} with ${state.players.length} players`;
        const done = checked.get(key) ?? 0;
        const rare = ['spoils', 'gameOver'].includes(state.phase);
        if (done >= 4 || (step % 7 !== 0 && !rare)) return;
        checked.set(key, done + 1);

        const moves = legalActions(state);
        for (const action of candidates(state)) {
          if (accepts(state, action) !== isListed(moves, action)) {
            throw new Error(
              `Game ${n}, ${state.phase}: they disagree on ${JSON.stringify(action)}`,
            );
          }
        }
      });
    }
    const phases = new Set([...checked.keys()].map((key) => key.split(' ')[0]));
    expect([...phases].sort()).toEqual([
      'attack',
      'fortify',
      'gameOver',
      'occupy',
      'reinforce',
      'setup',
      'spoils',
    ]);
  });
});
