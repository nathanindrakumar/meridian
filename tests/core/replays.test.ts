/**
 * Golden replays: whole games stored as a starting point, a list of actions and the
 * exact position they must lead to. They catch any accidental change to the rules or the
 * dice, and a Swift port of the engine will have to pass them too.
 *
 * After changing a rule on purpose, run `npm run golden:update` to record them again,
 * and say why in the pull request.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  applyAction,
  createGame,
  legalActions,
  type Action,
  type GameState,
  type NewGameOptions,
} from '../../src/core';
import { pick, seats, toAction } from '../helpers/game';

interface Replay {
  description: string;
  options: NewGameOptions;
  actions: Action[];
  finalState: GameState;
}

/** The games to record. Between them they cover every kind of action and event. */
const RECORDINGS: {
  file: string;
  description: string;
  options: NewGameOptions;
  /** Whether the players sometimes go back from fortify to attack. */
  goesBack?: boolean;
}[] = [
  {
    file: 'three-players',
    description: 'Three players, standard rules',
    options: { mapId: 'islet', seats: seats(3), seed: 309 },
  },
  {
    file: 'two-players-neutral',
    description: 'Two players and Neutral, standard rules',
    options: { mapId: 'islet', seats: seats(2), seed: 36 },
  },
  {
    file: 'six-players-all-options',
    description:
      'Six players with manual setup, classic fortify, a 70% win and the first card rules',
    options: {
      mapId: 'islet',
      seats: seats(6),
      seed: 395,
      // Games saved before the card rules changed still use the first ones.
      rules: {
        manualSetup: true,
        fortify: 'adjacent',
        winPercent: 70,
        tradeValueStep: 5,
        spoilsTradeAt: 6,
      },
    },
  },
  {
    file: 'going-back-to-attack',
    description: 'Three players who sometimes go back from fortify to attack',
    options: { mapId: 'islet', seats: seats(3), seed: 1 },
    goesBack: true,
  },
];

const pathOf = (file: string) => new URL(`../fixtures/${file}.json`, import.meta.url);

/** Plays a game with random moves, and writes it down. */
function record(description: string, options: NewGameOptions, goesBack: boolean): Replay {
  const random = { rng: options.seed };
  const actions: Action[] = [];
  let state = createGame(options);
  while (state.phase !== 'gameOver') {
    const moves = legalActions(state).filter(
      (move) => goesBack || move.type !== 'returnToAttack',
    );
    const action = toAction(random, pick(random, moves));
    actions.push(action);
    state = applyAction(state, action).state;
  }
  return { description, options, actions, finalState: state };
}

/** One action per line, so that changes are readable in a pull request. */
function format({ description, options, actions, finalState }: Replay): string {
  const lines = actions.map((action) => `    ${JSON.stringify(action)}`).join(',\n');
  return `{
  "description": ${JSON.stringify(description)},
  "options": ${JSON.stringify(options)},
  "actions": [
${lines}
  ],
  "finalState": ${JSON.stringify(finalState)}
}
`;
}

if (process.env.UPDATE_GOLDEN) {
  for (const { file, description, options, goesBack = false } of RECORDINGS) {
    writeFileSync(pathOf(file), format(record(description, options, goesBack)));
  }
}

const load = (file: string): Replay => {
  if (!existsSync(pathOf(file))) throw new Error(`Run npm run golden:update: no ${file}`);
  return JSON.parse(readFileSync(pathOf(file), 'utf8')) as Replay;
};

describe('golden replays', () => {
  it.each(RECORDINGS)('$description', ({ file }) => {
    const { options, actions, finalState } = load(file);
    const end = actions.reduce(
      (state, action) => applyAction(state, action).state,
      createGame(options),
    );
    expect(end).toStrictEqual(finalState);
    expect(end.phase).toBe('gameOver');
  });

  it('cover every kind of action and event', () => {
    const actionTypes = new Set<string>();
    const eventTypes = new Set<string>();
    const phases = new Set<string>();
    for (const { file } of RECORDINGS) {
      const { options, actions } = load(file);
      let state = createGame(options);
      for (const action of actions) {
        actionTypes.add(action.type);
        phases.add(state.phase);
        const result = applyAction(state, action);
        for (const event of result.events) eventTypes.add(event.type);
        state = result.state;
      }
    }
    expect([...actionTypes].sort()).toEqual([
      'attack',
      'blitz',
      'endPhase',
      'fortify',
      'occupy',
      'place',
      'returnToAttack',
      'trade',
      'undoPlacement',
    ]);
    expect([...eventTypes].sort()).toEqual([
      'armiesMoved',
      'armiesPlaced',
      'cardDrawn',
      'cardsTraded',
      'diceRolled',
      'gameWon',
      'phaseChanged',
      'placementUndone',
      'playerEliminated',
      'territoryConquered',
      'turnStarted',
    ]);
    expect(phases).toContain('spoils');
  });
});
