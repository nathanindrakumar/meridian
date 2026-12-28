import { describe, expect, it } from 'vitest';
import {
  applyAction,
  battleOdds,
  chooseAction,
  createGame,
  DEFAULT_RULES,
  legalActions,
  type Action,
  type Difficulty,
  type GameState,
} from '../../src/core';
import { shuffle } from '../../src/core/rng';
import { giveCards, isListed, position, seats } from '../helpers/game';

/** Hands every human seat to a bot. */
function withBots(state: GameState, difficulty: Difficulty): GameState {
  return {
    ...state,
    players: state.players.map((player) =>
      player.kind === 'neutral' ? player : { ...player, kind: 'ai', difficulty },
    ),
  };
}

/** What a bot does in a position where player 0 is to move. */
const normal = (state: GameState): Action => chooseAction(withBots(state, 'normal'));

/** What Easy does, for many positions of the dice. */
const easyChoices = (state: GameState, tries = 400): Action[] =>
  Array.from({ length: tries }, (_, i) =>
    chooseAction(withBots({ ...state, rng: i * 7919 }, 'easy')),
  );

const mostCommon = (actions: Action[]): [action: Action, share: number] => {
  const counts = new Map<string, number>();
  for (const action of actions) {
    const key = JSON.stringify(action);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const [key, count] = [...counts].sort(([, a], [, b]) => b - a)[0]!;
  return [JSON.parse(key) as Action, count / actions.length];
};

describe('whole games', () => {
  it.each<Difficulty>(['easy', 'normal', 'hard'])(
    '%s only makes legal moves in 200 games, and finishes them',
    (difficulty) => {
      for (let seed = 0; seed < 200; seed++) {
        let state = createGame({
          mapId: 'islet',
          seats: seats(2 + (seed % 5)).map((seat) => ({
            ...seat,
            kind: 'ai',
            difficulty,
          })),
          seed,
          // Take turns with the options that change what bots have to do.
          rules: {
            manualSetup: seed % 2 === 0,
            fortify: seed % 3 === 0 ? 'adjacent' : 'connected',
          },
        });
        while (state.phase !== 'gameOver') {
          if (state.round > 1000) throw new Error(`Seed ${seed} went on too long`);
          const action = chooseAction(state);
          if (!isListed(legalActions(state), action)) {
            throw new Error(`Seed ${seed}: illegal ${JSON.stringify(action)}`);
          }
          state = applyAction(state, action).state;
        }
      }
    },
  );

  it('never goes back from fortify to attack, which could go on for ever', () => {
    const state = position(3, { i01: [0, 9], i03: [0, 1] }, { phase: 'fortify' });
    const types = new Set(easyChoices(state).map((action) => action.type));
    expect([...types].sort()).toEqual(['endPhase', 'fortify']);
  });

  it('makes the same choice every time, and leaves the state alone', () => {
    const state = withBots(position(3, { i01: [0, 9], i02: [1, 4] }), 'easy');
    const before = JSON.stringify(state);
    expect(chooseAction(state)).toEqual(chooseAction(state));
    expect(JSON.stringify(state)).toBe(before);
  });
});

it.each<Difficulty>(['easy', 'normal', 'hard'])(
  '%s never looks at hidden cards',
  (difficulty) => {
    // Play on. At each step, shuffle everything a human couldn't see, and ask again.
    let state = createGame({
      mapId: 'islet',
      seats: seats(3).map((seat) => ({ ...seat, kind: 'ai', difficulty })),
      seed: 5,
    });
    const random = { rng: 1 };
    while (state.phase !== 'gameOver') {
      const me = state.currentPlayer;
      const others = state.players.filter((_, index) => index !== me);
      const hidden = shuffle(random, [
        ...state.deck,
        ...others.flatMap((player) => player.cards),
      ]);
      const disguised: GameState = {
        ...state,
        players: state.players.map((player, index) =>
          index === me
            ? player
            : { ...player, cards: hidden.splice(0, player.cards.length) },
        ),
        deck: hidden,
      };
      const action = chooseAction(state);
      expect(chooseAction(disguised)).toEqual(action);
      state = applyAction(state, action).state;
    }
  },
);

it.each<Difficulty>(['easy', 'normal', 'hard'])('%s refuses to play on', (difficulty) => {
  const over = withBots(position(3, {}, { phase: 'gameOver', rng: 1 }), difficulty);
  expect(() => chooseAction(over)).toThrow(/over/);
});

it('refuses to play for a human', () => {
  expect(() => chooseAction(position(3, { i01: [0, 5] }))).toThrow(/not a bot/);
});

describe('Normal: attacking', () => {
  // Player 0 has three quarters of Highmoor and wants i04 to finish it.
  const highmoor = (mine: number, theirs: number, changes: Partial<GameState> = {}) =>
    position(
      3,
      {
        i01: [0, 1],
        i02: [0, 1],
        i03: [0, mine],
        i04: [1, theirs],
        i05: [2, 30],
        i10: [1, 30],
      },
      changes,
    );

  it('blitzes the territory that finishes its continent', () => {
    expect(normal(highmoor(8, 2))).toEqual({
      type: 'blitz',
      player: 0,
      from: 'i03',
      to: 'i04',
    });
  });

  it('attacks at 0.65 or better, and not below', () => {
    // Already conquered something, so that a cheap attack for a card doesn't count.
    const after = { conqueredThisTurn: true };
    for (let mine = 2; mine <= 14; mine++) {
      const good = battleOdds(DEFAULT_RULES, mine, 6).winChance >= 0.65;
      expect(normal(highmoor(mine, 6, after)).type).toBe(good ? 'blitz' : 'endPhase');
    }
  });

  it('breaks up a continent that an opponent owns', () => {
    // Player 1 owns Eastmere. From i08, player 0 can hit it at i11, or work on Westfen
    // at i06, which matters less.
    const state = position(
      3,
      {
        i07: [0, 1],
        i08: [0, 10],
        i06: [2, 3],
        i09: [1, 9],
        i10: [1, 9],
        i11: [1, 3],
        i12: [1, 9],
      },
      { conqueredThisTurn: true },
    );
    expect(normal(state)).toMatchObject({ type: 'blitz', from: 'i08', to: 'i11' });
  });

  it('finishes its own continent before breaking up someone else’s', () => {
    // From i03, i04 finishes Highmoor. i05 breaks Westfen, which player 1 owns.
    const board = {
      i01: [0, 1],
      i02: [0, 1],
      i03: [0, 12],
      i04: [2, 3],
      i05: [1, 1],
      i06: [1, 1],
      i07: [1, 1],
      i08: [1, 1],
    };
    expect(normal(position(3, board as never))).toMatchObject({ to: 'i04' });
  });

  it('sees nothing to break up when Neutral owns a continent', () => {
    // The same board as the Eastmere test above, but Neutral holds it and gets no bonus.
    const state = position(
      2,
      { i07: [0, 1], i08: [0, 10], i06: [1, 3], i05: [1, 1], i11: [2, 3] },
      { conqueredThisTurn: true },
    );
    for (const id of ['i09', 'i10', 'i12']) state.territories[id]!.armies = 9;
    expect(normal(state)).toMatchObject({ type: 'blitz', from: 'i08', to: 'i06' });
  });

  it('needs a win chance of 0.8 to attack outside its target', () => {
    for (let mine = 2; mine <= 16; mine++) {
      const state = position(3, {
        i01: [0, 1],
        i02: [1, 40],
        i03: [0, mine],
        i04: [1, 40],
        i05: [2, 5],
        i06: [2, 60],
        i07: [1, 60],
        i08: [2, 60],
      });
      const good = battleOdds(DEFAULT_RULES, mine, 5).winChance >= 0.8;
      expect(normal(state).type).toBe(good ? 'blitz' : 'endPhase');
    }
  });

  it('keeps making easy attacks outside its target, even after earning a card', () => {
    // Player 0 wants Highmoor, but the rest of it is too strong. i05 is weak, and the
    // rest of its continent is so well guarded that it isn't the target. (Two
    // players share that continent, so taking i05 breaks up nobody's bonus.)
    const board = {
      i01: [0, 1],
      i02: [1, 20],
      i03: [0, 9],
      i04: [1, 20],
      i05: [2, 1],
      i06: [2, 30],
      i07: [1, 30],
      i08: [2, 30],
    };
    // Without this, games between Normal bots drag on for 70 rounds or more.
    const easy = position(3, board as never);
    const attack = { type: 'blitz', from: 'i03', to: 'i05' };
    expect(normal(easy)).toMatchObject(attack);
    expect(normal({ ...easy, conqueredThisTurn: true })).toMatchObject(attack);
  });
});

describe('Normal: moving in and fortifying', () => {
  const occupying = (board: Parameters<typeof position>[1], from: string, to: string) =>
    position(3, board, { phase: 'occupy', conquest: { from, to, moved: 3 } });

  it('moves everyone forward when the source is no longer a border', () => {
    // i01's neighbours are i02 and i03, both owned.
    const state = occupying({ i01: [0, 6], i02: [0, 3], i03: [0, 2] }, 'i01', 'i02');
    expect(normal(state)).toEqual({ type: 'occupy', player: 0, count: 8 });
  });

  it('moves only the minimum when the new territory faces nobody', () => {
    // i01 is now safe behind i02 and i03.
    const state = occupying({ i01: [0, 3], i02: [0, 6], i03: [0, 2] }, 'i02', 'i01');
    expect(normal(state)).toEqual({ type: 'occupy', player: 0, count: 3 });
  });

  it('moves most forward, but not all, when both are borders', () => {
    const state = occupying({ i03: [0, 7], i04: [0, 3] }, 'i03', 'i04');
    const action = normal(state);
    if (action.type !== 'occupy') throw new Error('Expected to move in');
    expect(action.count).toBeGreaterThanOrEqual(5);
    expect(action.count).toBeLessThan(9);
  });

  it('sends the largest inside stack to the most threatened border', () => {
    const state = position(
      3,
      {
        i01: [0, 6],
        i02: [0, 2],
        i03: [0, 2],
        i04: [0, 2],
        i05: [1, 3],
        i10: [1, 12],
      },
      { phase: 'fortify' },
    );
    expect(normal(state)).toEqual({
      type: 'fortify',
      player: 0,
      from: 'i01',
      to: 'i04',
      count: 5,
    });
  });

  it('takes one step towards the border under the classic rule', () => {
    // Player 0 owns everything but i11. The stack in i04 is two steps from a border.
    const board = Object.fromEntries(
      Array.from({ length: 12 }, (_, i) => [
        `i${String(i + 1).padStart(2, '0')}`,
        [0, 1],
      ]),
    ) as Record<string, [number, number]>;
    board.i11 = [1, 5];
    board.i04 = [0, 9];
    const state = position(3, board, { phase: 'fortify' });
    state.rules.fortify = 'adjacent';
    expect(normal(state)).toMatchObject({ from: 'i04', to: 'i10', count: 8 });
  });

  it('skips the move when there is nothing inside to send', () => {
    const state = position(3, { i03: [0, 5], i05: [1, 3] }, { phase: 'fortify' });
    expect(normal(state)).toEqual({ type: 'endPhase', player: 0 });
  });
});

describe('Normal: reinforcing and cards', () => {
  const reinforce = (board: Parameters<typeof position>[1], armies = 5) =>
    position(3, board, { phase: 'reinforce', armiesToPlace: armies });

  it('stacks armies next to the continent it wants', () => {
    // Highmoor needs only i04. Nobody threatens i12, which is far away.
    const state = reinforce({
      i01: [0, 1],
      i02: [0, 1],
      i03: [0, 3],
      i04: [1, 2],
      i05: [1, 1],
      i12: [0, 4],
    });
    const action = normal(state);
    if (action.type !== 'place') throw new Error('Expected to place armies');
    expect(['i02', 'i03']).toContain(action.territory);
  });

  it('defends the edge of a continent it owns', () => {
    const state = reinforce(
      {
        i01: [0, 1],
        i02: [0, 1],
        i03: [0, 6],
        i04: [0, 1],
        i05: [1, 1],
        i10: [1, 8],
      },
      6,
    );
    expect(normal(state)).toMatchObject({ type: 'place', territory: 'i04' });
  });

  it('shores up any outnumbered border with half its armies, then attacks', () => {
    // i12 is outnumbered by 5. The best target is i04, which finishes Highmoor.
    const state = reinforce(
      {
        i01: [0, 1],
        i02: [0, 1],
        i03: [0, 8],
        i04: [1, 2],
        i05: [1, 1],
        i12: [0, 3],
        i10: [1, 4],
        i11: [1, 4],
      },
      6,
    );
    const first = normal(state);
    expect(first).toEqual({ type: 'place', player: 0, territory: 'i12', count: 3 });
    const second = normal(applyAction(state, first).state);
    expect(second).toEqual({ type: 'place', player: 0, territory: 'i03', count: 3 });
  });

  it('puts a continent it owns ahead of a border in more trouble', () => {
    // i12 is outnumbered by 19, but i04 guards Highmoor.
    const state = reinforce({
      i01: [0, 1],
      i02: [0, 1],
      i03: [0, 6],
      i04: [0, 1],
      i05: [1, 1],
      i10: [1, 9],
      i11: [1, 11],
      i12: [0, 1],
    });
    expect(normal(state)).toMatchObject({ territory: 'i04' });
  });

  it('is not afraid of Neutral, which never attacks', () => {
    // Neutral outnumbers i12 heavily. The armies should go to i03, to finish Highmoor.
    const state = position(
      2,
      { i01: [0, 1], i02: [0, 3], i03: [0, 8], i04: [1, 2], i05: [1, 1], i12: [0, 1] },
      { phase: 'reinforce', armiesToPlace: 6 },
    );
    state.territories.i11!.armies = 30;
    expect(normal(state)).toMatchObject({ type: 'place', territory: 'i03', count: 6 });
  });

  it('ignores a continent that it cannot reach', () => {
    // Westfen would be the best prize by far, with 1 army on each territory. Player 0
    // touches only Highmoor and Eastmere, where i12 has the best chance of a win.
    // Manual setup shows this most simply, because there is no defending to do first.
    const state = position(
      3,
      {
        i01: [2, 9],
        i02: [0, 1],
        i04: [2, 9],
        i03: [2, 9],
        i09: [2, 6],
        i10: [2, 2],
        i11: [2, 6],
        i12: [0, 5],
      },
      { phase: 'setup', armiesToPlace: 1 },
    );
    expect(normal(state)).toMatchObject({ type: 'place', territory: 'i12' });
  });

  const hand = (ids: string[], board = {}) =>
    giveCards(reinforce({ i12: [0, 1], i10: [1, 30], i11: [1, 30], ...board }), 0, ids);

  it('trades at 4 cards but not at 3, when there is nothing to gain', () => {
    expect(normal(hand(['i01', 'i02', 'i03', 'i04'])).type).toBe('trade');
    expect(normal(hand(['i01', 'i02', 'i03'])).type).toBe('place');
  });

  it('trades 3 cards early if that makes a key attack possible', () => {
    // i04 finishes Highmoor. 4 armies against 7 is poor, even with 3 more to place.
    // The 4 armies from the trade tip it over the line.
    const board = {
      i01: [0, 1],
      i02: [0, 1],
      i03: [0, 4],
      i04: [1, 7],
      i05: [1, 1],
      i12: [2, 1],
    };
    const state = giveCards(reinforce(board as never, 3), 0, ['i05', 'i06', 'i07']);
    expect(battleOdds(DEFAULT_RULES, 7, 7).winChance).toBeLessThan(0.65);
    expect(battleOdds(DEFAULT_RULES, 11, 7).winChance).toBeGreaterThan(0.65);
    expect(normal(state).type).toBe('trade');
  });

  it('prefers a set that shows its own territory, and saves wild cards', () => {
    // Suns: i01, i04, i07, i10. Only i12 (a star) is owned.
    const owned = normal(hand(['i01', 'i04', 'i07', 'i02', 'i12']));
    if (owned.type !== 'trade') throw new Error('Expected a trade');
    expect(owned.cards[0]).toBe('i12');

    const wild = normal(hand(['i01', 'i04', 'i07', 'wild-1']));
    expect(wild).toMatchObject({ type: 'trade', cards: ['i01', 'i04', 'i07'] });
  });
});

it.each<[string, Difficulty[], games: number]>([
  ['Easy and Normal', ['easy', 'normal'], 20],
  ['Hard', ['hard'], 5],
])('%s decide in well under 50 milliseconds', (_name, levels, games) => {
  // Measures every decision of a few games on the real map. The slowest 1% are left out, because the
  // computer can pause a test at any moment for reasons of its own.
  const times: number[] = [];
  for (let seed = 0; seed < games; seed++) {
    let state = createGame({
      mapId: 'meridian-world',
      seats: seats(6).map((seat, index) => ({
        ...seat,
        kind: 'ai',
        difficulty: levels[index % levels.length]!,
      })),
      seed,
    });
    while (state.phase !== 'gameOver') {
      const start = performance.now();
      const action = chooseAction(state);
      times.push(performance.now() - start);
      state = applyAction(state, action).state;
    }
  }
  times.sort((a, b) => a - b);
  expect(times[Math.floor(times.length * 0.99)]).toBeLessThan(50);
});

describe('Easy', () => {
  it('attacks at 0.5 or better', () => {
    for (let mine = 2; mine <= 10; mine++) {
      for (let theirs = 1; theirs <= 8; theirs++) {
        const state = position(3, { i01: [0, mine], i02: [1, theirs], i03: [1, 60] });
        const [usual] = mostCommon(easyChoices(state, 40));
        const good = battleOdds(DEFAULT_RULES, mine, theirs).winChance >= 0.5;
        expect(usual.type).toBe(good ? 'blitz' : 'endPhase');
      }
    }
  });

  it('makes a random move about 20% of the time', () => {
    // With 2 armies against 30, ending the phase is the only sensible choice. The other
    // legal moves are attacking or blitzing i02 or i03, so 4 in 5 random picks differ.
    const state = position(3, { i01: [0, 2], i02: [1, 30], i03: [1, 30] });
    const [action, share] = mostCommon(easyChoices(state, 4000));
    expect(action.type).toBe('endPhase');
    expect(1 - share).toBeGreaterThan(0.13);
    expect(1 - share).toBeLessThan(0.19);
  });

  it('decides afresh for each placement, even though no dice are rolled between', () => {
    // The dice position stays the same here. Only the number of armies left changes.
    let random = 0;
    for (let armies = 1; armies <= 200; armies++) {
      const state = position(
        3,
        { i01: [0, 1], i05: [0, 5], i09: [0, 5], i12: [0, 5] },
        { phase: 'reinforce', armiesToPlace: armies, rng: 77 },
      );
      const action = chooseAction(withBots(state, 'easy'));
      if (action.type === 'place' && action.territory !== 'i01') random += 1;
    }
    // One in five is random, and three quarters of those pick another territory.
    expect(random).toBeGreaterThan(15);
    expect(random).toBeLessThan(50);
  });

  it('spreads its armies over its borders', () => {
    let state = withBots(
      position(
        3,
        { i01: [0, 1], i05: [0, 1], i09: [0, 1], i12: [0, 1] },
        { phase: 'reinforce', armiesToPlace: 8, rng: 3 },
      ),
      'easy',
    );
    const placed = new Set<string>();
    while (state.armiesToPlace > 0) {
      const action = chooseAction(state);
      if (action.type === 'place') placed.add(action.territory);
      state = applyAction(state, action).state;
    }
    expect(placed.size).toBeGreaterThanOrEqual(3);
  });
});
