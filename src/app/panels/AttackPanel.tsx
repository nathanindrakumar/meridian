import { useState } from 'react';
import { battleOdds, legalActions, type GameState } from '../../core';
import { territoryName } from '../describe';
import { useSettings } from '../settings';
import { useGameStore } from '../store';

/** Choosing an attack, and how to roll for it. */
export function AttackPanel({ game }: { game: GameState }) {
  const { act, selection } = useGameStore();
  const showOdds = useSettings((store) => store.showOdds);
  // Null means "as many as possible", which stays right as the armies shrink.
  const [chosenDice, setChosenDice] = useState<number | null>(null);

  const player = game.currentPlayer;
  const { from, to } = selection;
  if (!from || !to) {
    const canAttack = legalActions(game).some((move) => move.type === 'blitz');
    let hint = 'No attacks left. Tap Fortify to go on.';
    if (canAttack) hint = 'Pick a territory with 2 or more armies.';
    if (from) hint = `Pick a target next to ${territoryName(game, from)}.`;
    return (
      <>
        <h2 data-testid="phase">Attack</h2>
        <p>{hint}</p>
      </>
    );
  }

  const mine = game.territories[from]?.armies ?? 0;
  const theirs = game.territories[to]?.armies ?? 0;
  const maxDice = Math.min(game.rules.maxAttackDice, mine - 1);
  const dice = Math.min(chosenDice ?? maxDice, maxDice);
  // No blitz is ever certain, so never round to 0% or 100%.
  const { winChance } = battleOdds(game.rules, mine, theirs);
  const chance = Math.min(Math.max(Math.round(100 * winChance), 1), 99);

  return (
    <>
      <h2 data-testid="phase">
        Attack: {territoryName(game, from)} {mine} → {territoryName(game, to)} {theirs}
      </h2>
      <p>
        {showOdds
          ? `${chance}% chance of winning a blitz`
          : 'Roll once, or blitz to the end.'}
      </p>
      <div className="buttons">
        <span className="dice" role="group" aria-label="Dice to roll">
          {[1, 2, 3].slice(0, game.rules.maxAttackDice).map((count) => (
            <button
              key={count}
              aria-label={count === 1 ? '1 die' : `${count} dice`}
              aria-pressed={count === dice}
              disabled={count > maxDice}
              onClick={() => setChosenDice(count === maxDice ? null : count)}
            >
              {count}
            </button>
          ))}
        </span>
        <button onClick={() => act({ type: 'attack', player, from, to, dice })}>
          Roll
        </button>
        <button
          className="primary"
          onClick={() => act({ type: 'blitz', player, from, to })}
        >
          Blitz
        </button>
      </div>
    </>
  );
}
