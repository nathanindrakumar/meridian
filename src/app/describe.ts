/** Turns game data into words, for the log and for VoiceOver. */
import {
  getMap,
  type GameEvent,
  type GameState,
  type Player,
  type TerritoryId,
} from '../core';

export function territoryName(game: GameState, id: TerritoryId): string {
  return getMap(game.mapId).territories.find((t) => t.id === id)?.name ?? id;
}

export function armies(count: number): string {
  return count === 1 ? '1 army' : `${count} armies`;
}

/** "vermillion" becomes "Vermillion". */
export function colorName(player: Player | undefined): string {
  const color = player?.color ?? 'nobody';
  return color.charAt(0).toUpperCase() + color.slice(1);
}

/** The name and the colour, for example "Ana (Blue)", or only "Blue" for a bot. */
export function playerLabel(player: Player): string {
  const color = colorName(player);
  return player.name === color ? color : `${player.name} (${color})`;
}

/** For example "Coldbarrow, Blue, 5 armies". */
export function territoryLabel(game: GameState, id: TerritoryId): string {
  const territory = game.territories[id];
  const owner = colorName(game.players[territory?.owner ?? -1]);
  return `${territoryName(game, id)}, ${owner}, ${armies(territory?.armies ?? 0)}`;
}

/**
 * The log lines for one action. A blitz can produce dozens of dice events, so its rolls
 * are added up into a single line.
 */
export function describeEvents(game: GameState, events: GameEvent[]): string[] {
  const player = (index: number) => game.players[index]?.name ?? 'Nobody';
  /** The same name in the middle of a sentence, where "You" loses its capital. */
  const object = (index: number) => (player(index) === 'You' ? 'you' : player(index));
  const place = (id: TerritoryId) => territoryName(game, id);
  const lines: string[] = [];

  const rolls = events.filter((event) => event.type === 'diceRolled');
  const [roll] = rolls;
  if (roll) {
    const lost = rolls.reduce((sum, each) => sum + each.attackerLosses, 0);
    const beat = rolls.reduce((sum, each) => sum + each.defenderLosses, 0);
    const start =
      rolls.length === 1
        ? `rolled ${roll.attackerDice.join(' ')} against ${roll.defenderDice.join(' ')} ` +
          `at ${place(roll.to)}`
        : `attacked ${place(roll.to)} from ${place(roll.from)}`;
    lines.push(`${player(roll.player)} ${start}. Lost ${lost}, beat ${beat}.`);
  }

  for (const event of events) {
    const who = player(event.player);
    switch (event.type) {
      case 'armiesPlaced':
        lines.push(`${who} placed ${armies(event.count)} on ${place(event.territory)}.`);
        break;
      case 'cardsTraded': {
        const extra = event.bonusTerritory
          ? `, plus ${game.rules.tradeTerritoryBonus} on ${place(event.bonusTerritory)}`
          : '';
        lines.push(`${who} traded cards for ${armies(event.armies)}${extra}.`);
        break;
      }
      case 'territoryConquered':
        lines.push(`${who} took ${place(event.to)} from ${object(event.previousOwner)}.`);
        break;
      case 'armiesMoved':
        // Moving into a conquered territory goes without saying.
        if (game.phase === 'fortify') {
          lines.push(
            `${who} moved ${armies(event.count)} from ${place(event.from)} ` +
              `to ${place(event.to)}.`,
          );
        }
        break;
      case 'playerEliminated': {
        const { by, player: loser, cardsTaken: taken } = event;
        const cards = taken === 1 ? '1 card' : `${taken} cards`;
        const loot = taken === 0 ? '' : ` and took ${cards}`;
        lines.push(`${player(by)} knocked ${object(loser)} out${loot}.`);
        break;
      }
      case 'gameWon':
        lines.push(`${who} won the game.`);
        break;
    }
  }
  return lines;
}
