import type { CSSProperties } from 'react';
import type { GameState, Point } from '../core';
import { losingDice, REPLAY_TIME, type Battle, type Roll } from './battle';
import { placeDice } from './shapes';

/** Sizes on the map's grid. */
const DIE = 13;
const GAP = 3;
const PLATE: Point = [3 * DIE + 4 * GAP, 2 * DIE + 3 * GAP];

/** Where the pips go on a die, numbered like the keys of a phone, from 1 to 9. */
const PIPS: Record<number, number[]> = {
  1: [5],
  2: [1, 9],
  3: [1, 5, 9],
  4: [1, 3, 7, 9],
  5: [1, 3, 5, 7, 9],
  6: [1, 3, 4, 6, 7, 9],
};

interface Props {
  battle: Battle;
  game: GameState;
  /** The centres of the two badges. */
  from: Point;
  to: Point;
  /** The width and height of the map's grid. */
  size: Point;
}

/**
 * The dice, and what each side lost. CSS does all the moving: every part starts its
 * animation when it appears, and has faded away by the end of it.
 */
export function BattleEffects({ battle, game, from, to, size }: Props) {
  const colorOf = (player: number) => game.players[player]?.color ?? 'neutral';
  const attacker = colorOf(battle.attacker);
  const defender = colorOf(battle.defender);
  const [roll] = battle.rolls;

  return (
    // The CSS waits for the replay, so that its length is only written down once.
    <g className="battle" style={{ '--replay': `${REPLAY_TIME}ms` } as CSSProperties}>
      {/* A blitz has too many dice to show, so its badges count down instead. */}
      {roll && battle.rolls.length === 1 && (
        <g
          className="plate"
          transform={`translate(${placeDice(from, to, PLATE, size).join()})`}
        >
          <rect width={PLATE[0]} height={PLATE[1]} rx={6} />
          <DiceRow
            dice={roll.attackerDice}
            lost={losingDice(roll).attacker}
            color={attacker}
            y={GAP}
          />
          <DiceRow
            dice={roll.defenderDice}
            lost={losingDice(roll).defender}
            color={defender}
            y={DIE + 2 * GAP}
          />
        </g>
      )}
      <Losses at={from} count={battle.losses[0]} color={attacker} />
      <Losses at={to} count={battle.losses[1]} color={defender} />
    </g>
  );
}

interface DiceRowProps {
  dice: Roll['attackerDice'];
  /** Which of the dice lost, by position. */
  lost: number[];
  color: string;
  y: number;
}

function DiceRow({ dice, lost, color, y }: DiceRowProps) {
  return dice.map((face, index) => (
    <g key={index} transform={`translate(${GAP + index * (DIE + GAP)},${y})`}>
      <g className={`die ${color} ${lost.includes(index) ? 'lost' : ''}`}>
        <rect width={DIE} height={DIE} rx={3} />
        {PIPS[face]?.map((key) => (
          <circle
            key={key}
            cx={DIE / 2 + (((key - 1) % 3) - 1) * 3.5}
            cy={DIE / 2 + (Math.floor((key - 1) / 3) - 1) * 3.5}
            r={1.3}
          />
        ))}
      </g>
    </g>
  ));
}

/** A flash on a badge that lost armies, and how many went. */
function Losses({
  at: [x, y],
  count,
  color,
}: {
  at: Point;
  count: number;
  color: string;
}) {
  if (count === 0) return null;
  return (
    <g className={color}>
      <circle className="flash" cx={x} cy={y} r={10} />
      <text className="tally" x={x + 12} y={y - 9}>
        −{count}
      </text>
    </g>
  );
}
