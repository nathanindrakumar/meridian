/** What the board looks like to one player. Bots make their decisions from this. */
import { getMap } from '../map';
import type { Continent, GameState, TerritoryId } from '../types';
import { battleOdds } from './odds';

/** A possible attack from one of the player's territories into an enemy one. */
export interface AttackOption {
  from: TerritoryId;
  to: TerritoryId;
  /** Would give the player the whole continent. */
  completes: boolean;
  /** Would take a continent bonus away from an opponent. */
  breaks: boolean;
  /** Is in the continent the player is working towards. */
  inTarget: boolean;
}

/**
 * Answers questions about the board for the current player. It uses only what a human
 * could see: who owns what, and how many armies are there.
 */
export function surveyBoard(state: GameState) {
  const map = getMap(state.mapId);
  const me = state.currentPlayer;
  const neighborsOf = new Map(map.territories.map((t) => [t.id, t.neighbors]));

  const ownerOf = (id: TerritoryId) => state.territories[id]?.owner ?? -1;
  const armiesIn = (id: TerritoryId) => state.territories[id]?.armies ?? 0;
  const isMine = (id: TerritoryId) => ownerOf(id) === me;
  const isNeutral = (id: TerritoryId) => state.players[ownerOf(id)]?.kind === 'neutral';

  const enemiesNextTo = (id: TerritoryId) =>
    (neighborsOf.get(id) ?? []).filter((neighbor) => !isMine(neighbor));

  /** Enemy armies that could attack `id`. Neutral never attacks, so it doesn't count. */
  const threatTo = (id: TerritoryId) =>
    enemiesNextTo(id)
      .filter((enemy) => !isNeutral(enemy))
      .reduce((sum, enemy) => sum + armiesIn(enemy), 0);

  /** How far `id` is outnumbered. Negative if it is the stronger side. */
  const shortfall = (id: TerritoryId) => threatTo(id) - armiesIn(id);

  const mine = map.territories.map((t) => t.id).filter(isMine);
  const borders = mine.filter((id) => enemiesNextTo(id).length > 0);

  const membersOf = (continent: Continent) =>
    map.territories.filter((t) => t.continent === continent.id).map((t) => t.id);
  const continents = map.continents.map((continent) => {
    const members = membersOf(continent);
    const toTake = members.filter((id) => !isMine(id));
    return { continent, members, toTake };
  });
  const continentOf = (id: TerritoryId) =>
    continents.find(({ members }) => members.includes(id));

  /** Whether the player holds the whole continent that `id` is in. */
  const inOwnedContinent = (id: TerritoryId) => continentOf(id)?.toTake.length === 0;

  /**
   * The continent that offers the most for the least effort, out of those that the
   * player can attack right now.
   */
  function findTarget(): Set<TerritoryId> {
    let best = 0;
    let target: TerritoryId[] = [];
    for (const { continent, members, toTake } of continents) {
      const inReach = toTake.some((id) => (neighborsOf.get(id) ?? []).some(isMine));
      if (!inReach) continue;
      const enemyArmies = toTake.reduce((sum, id) => sum + armiesIn(id), 0);
      const edges = members.filter((id) =>
        (neighborsOf.get(id) ?? []).some((neighbor) => !members.includes(neighbor)),
      );
      const score = continent.bonus / (toTake.length + enemyArmies + edges.length);
      if (score > best) {
        best = score;
        target = toTake;
      }
    }
    return new Set(target);
  }

  function findAttacks(): AttackOption[] {
    const target = findTarget();
    return borders.flatMap((from) =>
      enemiesNextTo(from).map((to) => {
        const home = continentOf(to);
        const owner = ownerOf(to);
        return {
          from,
          to,
          completes: home?.toTake.length === 1,
          breaks:
            !isNeutral(to) &&
            (home?.members.every((id) => ownerOf(id) === owner) ?? false),
          inTarget: target.has(to),
        };
      }),
    );
  }

  /** The chance of winning an attack, if `extra` armies were added first. */
  const winChance = ({ from, to }: AttackOption, extra = 0) =>
    battleOdds(state.rules, armiesIn(from) + extra, armiesIn(to)).winChance;

  /** Steps from each of the player's territories to their nearest border. */
  function stepsToBorder(): Map<TerritoryId, number> {
    const steps = new Map(borders.map((id) => [id, 0]));
    // Going through a Map also visits anything added along the way.
    for (const [id, distance] of steps) {
      for (const next of neighborsOf.get(id) ?? []) {
        if (isMine(next) && !steps.has(next)) steps.set(next, distance + 1);
      }
    }
    return steps;
  }

  return {
    map,
    mine,
    borders,
    attacks: findAttacks(),
    armiesIn,
    isMine,
    enemiesNextTo,
    threatTo,
    shortfall,
    inOwnedContinent,
    winChance,
    stepsToBorder,
  };
}

// ReturnType<...> takes the type from the function, so it isn't written out twice.
export type Survey = ReturnType<typeof surveyBoard>;
