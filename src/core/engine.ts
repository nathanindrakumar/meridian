/**
 * The rules engine. applyAction is the only way a game changes.
 *
 * It copies the state, checks the action against the rules, updates the copy and returns
 * it with a list of events saying what happened. An illegal action throws a RuleError
 * and changes nothing.
 */
import { fortifyTargets, maxAttackDice, mustTrade } from './board';
import { isValidSet, tradeValue } from './cards';
import { RuleError } from './errors';
import { getMap } from './map';
import { rollDice } from './rng';
import { continueSetup, currentPlayer, endTurn, hasWon } from './turns';
import type {
  Action,
  ActionResult,
  Card,
  GameEvent,
  GameState,
  Phase,
  TerritoryId,
  TerritoryState,
} from './types';

// Extract<...> picks the member of the Action union with the given `type`.
type ActionOf<T extends Action['type']> = Extract<Action, { type: T }>;

export function applyAction(state: GameState, action: Action): ActionResult {
  if (state.phase === 'gameOver') {
    throw new RuleError('game-over', 'The game is over');
  }
  if (action.player !== state.currentPlayer) {
    throw new RuleError('out-of-turn', `It is not player ${action.player}'s turn`);
  }

  // The helpers below are free to change `draft`, because nobody else has seen it.
  const draft = copyState(state);
  const events: GameEvent[] = [];
  switch (action.type) {
    case 'place':
      place(draft, action, events);
      break;
    case 'undoPlacement':
      undoPlacement(draft, events);
      break;
    case 'trade':
      trade(draft, action, events);
      break;
    case 'attack':
      attack(draft, action, events);
      break;
    case 'blitz':
      blitz(draft, action, events);
      break;
    case 'occupy':
      occupy(draft, action, events);
      break;
    case 'fortify':
      fortify(draft, action, events);
      break;
    case 'endPhase':
      endPhase(draft, events);
      break;
    case 'returnToAttack':
      // Moving armies ends the turn, so in this phase there is never a move to undo.
      requirePhase(draft, 'fortify');
      setPhase(draft, 'attack', events);
      break;
  }
  return { state: draft, events };
}

/** Copies everything that can change. Cards and rules never do, so they are shared. */
function copyState(state: GameState): GameState {
  const territories: Record<TerritoryId, TerritoryState> = {};
  for (const [id, territory] of Object.entries(state.territories)) {
    territories[id] = { ...territory };
  }
  return {
    ...state,
    territories,
    players: state.players.map((player) => ({ ...player, cards: [...player.cards] })),
    placements: [...state.placements],
    deck: [...state.deck],
    discard: [...state.discard],
  };
}

// ---------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------

function requirePhase(state: GameState, ...allowed: Phase[]): void {
  if (!allowed.includes(state.phase)) {
    throw new RuleError('wrong-phase', `That is not allowed in the ${state.phase} phase`);
  }
}

function getTerritory(state: GameState, id: TerritoryId): TerritoryState {
  // hasOwn ignores names every object has built in, such as "constructor".
  const territory = Object.hasOwn(state.territories, id)
    ? state.territories[id]
    : undefined;
  if (!territory) throw new RuleError('unknown-territory', `There is no territory ${id}`);
  return territory;
}

function getOwnTerritory(state: GameState, id: TerritoryId): TerritoryState {
  const territory = getTerritory(state, id);
  if (territory.owner !== state.currentPlayer) {
    throw new RuleError('not-your-territory', `${id} belongs to someone else`);
  }
  return territory;
}

function requireCount(count: number, min: number, max: number): void {
  if (!Number.isInteger(count) || count < min || count > max) {
    throw new RuleError('bad-count', `Choose from ${min} to ${max} armies, not ${count}`);
  }
}

function setPhase(draft: GameState, phase: Phase, events: GameEvent[]): void {
  draft.phase = phase;
  draft.placements = [];
  events.push({ type: 'phaseChanged', player: draft.currentPlayer, phase });
}

// ---------------------------------------------------------------------------
// Placing armies and trading cards
// ---------------------------------------------------------------------------

function place(draft: GameState, action: ActionOf<'place'>, events: GameEvent[]): void {
  requirePhase(draft, 'setup', 'reinforce', 'spoils');
  const { player, territory: id, count } = action;
  const territory = getOwnTerritory(draft, id);
  requireCount(count, 1, draft.armiesToPlace);

  territory.armies += count;
  draft.armiesToPlace -= count;
  events.push({ type: 'armiesPlaced', player, territory: id, count });

  if (draft.phase === 'setup') {
    currentPlayer(draft).setupArmies -= count;
    continueSetup(draft, player + 1, events);
  } else {
    draft.placements.push({ territory: id, count });
  }
}

function undoPlacement(draft: GameState, events: GameEvent[]): void {
  requirePhase(draft, 'reinforce', 'spoils');
  const last = draft.placements.pop();
  if (!last) throw new RuleError('nothing-to-undo', 'No armies have been placed');

  getOwnTerritory(draft, last.territory).armies -= last.count;
  draft.armiesToPlace += last.count;
  events.push({ type: 'placementUndone', player: draft.currentPlayer, ...last });
}

function trade(draft: GameState, action: ActionOf<'trade'>, events: GameEvent[]): void {
  requirePhase(draft, 'reinforce', 'spoils');
  if (draft.phase === 'spoils' && !mustTrade(draft)) {
    throw new RuleError('trade-not-needed', 'No more cards have to be traded in');
  }

  const player = currentPlayer(draft);
  const cards = action.cards.map((id): Card => {
    const card = player.cards.find((held) => held.id === id);
    if (!card) throw new RuleError('card-not-held', `The player does not hold ${id}`);
    return card;
  });
  if (new Set(cards).size < cards.length || !isValidSet(cards)) {
    throw new RuleError('invalid-set', 'Those cards are not a valid set');
  }

  const armies = tradeValue(draft.rules, draft.tradeCount);
  draft.armiesToPlace += armies;
  draft.tradeCount += 1;
  player.cards = player.cards.filter((card) => !cards.includes(card));
  draft.discard.push(...cards);

  // The first card that shows one of the player's territories earns extra armies there.
  let bonusTerritory: TerritoryId | null = null;
  for (const { territory: id } of cards) {
    if (id === null) continue;
    const territory = getTerritory(draft, id);
    if (territory.owner === draft.currentPlayer) {
      territory.armies += draft.rules.tradeTerritoryBonus;
      bonusTerritory = id;
      break;
    }
  }
  events.push({
    type: 'cardsTraded',
    player: draft.currentPlayer,
    cards,
    armies,
    bonusTerritory,
  });
}

// ---------------------------------------------------------------------------
// Attacking
// ---------------------------------------------------------------------------

/** Compares two rolls, each sorted highest first. Ties go to the defender. */
export function resolveRoll(
  attackerDice: readonly number[],
  defenderDice: readonly number[],
): { attackerLosses: number; defenderLosses: number } {
  let attackerLosses = 0;
  let defenderLosses = 0;
  for (const [i, attacker] of attackerDice.entries()) {
    const defender = defenderDice[i];
    if (defender === undefined) break;
    if (attacker > defender) defenderLosses += 1;
    else attackerLosses += 1;
  }
  return { attackerLosses, defenderLosses };
}

/** Checks everything about an attack except the number of dice. */
function requireAttack(draft: GameState, from: TerritoryId, to: TerritoryId): void {
  requirePhase(draft, 'attack');
  const source = getOwnTerritory(draft, from);
  if (getTerritory(draft, to).owner === draft.currentPlayer) {
    throw new RuleError('own-territory', `${to} already belongs to the attacker`);
  }
  const territory = getMap(draft.mapId).territories.find(({ id }) => id === from);
  if (!territory?.neighbors.includes(to)) {
    throw new RuleError('not-adjacent', `${from} does not border ${to}`);
  }
  if (source.armies < 2) {
    throw new RuleError('not-enough-armies', `${from} needs at least 2 armies to attack`);
  }
}

function attack(draft: GameState, action: ActionOf<'attack'>, events: GameEvent[]): void {
  const { from, to, dice } = action;
  requireAttack(draft, from, to);
  const most = maxAttackDice(draft, getTerritory(draft, from).armies);
  if (!Number.isInteger(dice) || dice < 1 || dice > most) {
    throw new RuleError('bad-dice', `Choose from 1 to ${most} dice, not ${dice}`);
  }
  if (rollOnce(draft, from, to, dice, events)) conquer(draft, from, to, dice, events);
}

function blitz(draft: GameState, action: ActionOf<'blitz'>, events: GameEvent[]): void {
  const { from, to } = action;
  requireAttack(draft, from, to);
  const source = getTerritory(draft, from);
  while (source.armies > 1) {
    const dice = maxAttackDice(draft, source.armies);
    if (rollOnce(draft, from, to, dice, events)) {
      conquer(draft, from, to, dice, events);
      return;
    }
  }
}

/** Rolls for both sides and removes the losses. Returns true if the defender has none left. */
function rollOnce(
  draft: GameState,
  from: TerritoryId,
  to: TerritoryId,
  dice: number,
  events: GameEvent[],
): boolean {
  const source = getTerritory(draft, from);
  const target = getTerritory(draft, to);

  // The attacker always rolls first. Changing the order would change every replay.
  const attackerDice = rollDice(draft, dice);
  const defenderDice = rollDice(
    draft,
    Math.min(draft.rules.maxDefendDice, target.armies),
  );
  const losses = resolveRoll(attackerDice, defenderDice);
  source.armies -= losses.attackerLosses;
  target.armies -= losses.defenderLosses;

  events.push({
    type: 'diceRolled',
    player: draft.currentPlayer,
    from,
    to,
    attackerDice,
    defenderDice,
    ...losses,
  });
  return target.armies === 0;
}

/** Hands over a beaten territory, then deals with elimination, victory and moving in. */
function conquer(
  draft: GameState,
  from: TerritoryId,
  to: TerritoryId,
  dice: number,
  events: GameEvent[],
): void {
  const player = draft.currentPlayer;
  const source = getTerritory(draft, from);
  const target = getTerritory(draft, to);
  const previousOwner = target.owner;

  // The minimum moves in straight away, so the territory is never left empty.
  target.owner = player;
  target.armies = dice;
  source.armies -= dice;
  draft.conqueredThisTurn = true;
  events.push({ type: 'territoryConquered', player, from, to, previousOwner });
  events.push({ type: 'armiesMoved', player, from, to, count: dice });

  const survives = Object.values(draft.territories).some(
    (territory) => territory.owner === previousOwner,
  );
  if (!survives) eliminate(draft, previousOwner, events);

  if (hasWon(draft, player)) {
    draft.winner = player;
    draft.phase = 'gameOver';
    events.push({ type: 'gameWon', player });
  } else if (source.armies > 1) {
    draft.conquest = { from, to, moved: dice };
    setPhase(draft, 'occupy', events);
  } else {
    checkSpoils(draft, events);
  }
}

function eliminate(draft: GameState, loser: number, events: GameEvent[]): void {
  const player = draft.players[loser];
  if (!player) throw new Error(`There is no player ${loser}`);
  events.push({
    type: 'playerEliminated',
    player: loser,
    by: draft.currentPlayer,
    cardsTaken: player.cards.length,
  });
  currentPlayer(draft).cards.push(...player.cards);
  player.cards = [];
  player.alive = false;
}

/** Under some rules, a player with too many cards after an elimination must trade first. */
function checkSpoils(draft: GameState, events: GameEvent[]): void {
  const { spoilsTradeAt } = draft.rules;
  if (spoilsTradeAt !== null && currentPlayer(draft).cards.length >= spoilsTradeAt) {
    setPhase(draft, 'spoils', events);
  }
}

function occupy(draft: GameState, action: ActionOf<'occupy'>, events: GameEvent[]): void {
  requirePhase(draft, 'occupy');
  if (!draft.conquest) throw new Error('The occupy phase has no conquest');
  const { from, to, moved } = draft.conquest;
  const source = getTerritory(draft, from);
  requireCount(action.count, moved, moved + source.armies - 1);

  // The minimum has already moved. Send the rest.
  const extra = action.count - moved;
  if (extra > 0) {
    source.armies -= extra;
    getTerritory(draft, to).armies += extra;
    events.push({ type: 'armiesMoved', player: action.player, from, to, count: extra });
  }
  draft.conquest = null;
  setPhase(draft, 'attack', events);
  checkSpoils(draft, events);
}

// ---------------------------------------------------------------------------
// Fortifying and ending phases
// ---------------------------------------------------------------------------

function fortify(
  draft: GameState,
  action: ActionOf<'fortify'>,
  events: GameEvent[],
): void {
  requirePhase(draft, 'fortify');
  const { player, from, to, count } = action;
  const source = getOwnTerritory(draft, from);
  const target = getOwnTerritory(draft, to);
  if (!fortifyTargets(draft, getMap(draft.mapId), from).has(to)) {
    throw new RuleError('not-connected', `Armies in ${from} can't reach ${to}`);
  }
  requireCount(count, 1, source.armies - 1);

  source.armies -= count;
  target.armies += count;
  events.push({ type: 'armiesMoved', player, from, to, count });
  endTurn(draft, events);
}

function endPhase(draft: GameState, events: GameEvent[]): void {
  requirePhase(draft, 'reinforce', 'spoils', 'attack', 'fortify');
  if (mustTrade(draft)) {
    throw new RuleError('must-trade', 'Cards must be traded in first');
  }
  if (draft.armiesToPlace > 0) {
    throw new RuleError('armies-unplaced', 'All armies must be placed first');
  }

  if (draft.phase === 'attack') setPhase(draft, 'fortify', events);
  else if (draft.phase === 'fortify') endTurn(draft, events);
  else setPhase(draft, 'attack', events);
}
