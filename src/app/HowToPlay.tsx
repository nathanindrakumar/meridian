import { useLayoutEffect } from 'react';
import { DEFAULT_RULES } from '../core';
import { ScreenHeader } from './controls';
import { useGameStore } from './store';

/** ["a", "b", "c"] becomes "a, b and c". */
function list(items: readonly (string | number)[]): string {
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
}

/** The rules and the controls, on one page. */
export function HowToPlay() {
  const show = useGameStore((store) => store.show);
  // The browser keeps its place on the page when React swaps the screen, which could
  // leave a new screen half scrolled.
  // The braces matter: without them this would return what scrollTo returns. In newer
  // browsers that is a Promise, and React would try to call it on the way out.
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  // Straight from the rules, so that this page can't fall behind them.
  const { territoriesPerArmy, minReinforcements, maxAttackDice, maxDefendDice } =
    DEFAULT_RULES;
  const { tradeValues, tradeTerritoryBonus, mustTradeAt } = DEFAULT_RULES;
  const [firstTrade, ...laterTrades] = tradeValues;

  return (
    <main className="screen guide">
      <ScreenHeader title="How to play" onBack={() => show('menu')} />
      <p>
        Own every territory to win. In a Quick game, 70% of the map is enough. Each turn
        has three parts, and only the first is compulsory. When you’re done with one, tap
        the next in the bar under the map.
      </p>

      <h2>Your turn</h2>
      <ol>
        <li>
          <strong>Reinforce.</strong> You get 1 army for every {territoriesPerArmy}{' '}
          territories you own, and never fewer than {minReinforcements}. Owning a whole
          continent adds the number next to its name. Tap your land to place them.
        </li>
        <li>
          <strong>Attack.</strong> Tap your land, then a highlighted neighbour. Dashed
          lines join land across the sea. Roll fights once, and Blitz goes on until you
          win or run out. Attack as often as you like.
        </li>
        <li>
          <strong>Fortify.</strong> Move armies once, along a chain of your own land. That
          ends your turn. Until then, you can tap Attack to go back.
        </li>
      </ol>

      <h2>Dice</h2>
      <p>
        You roll up to {maxAttackDice} dice and the defender up to {maxDefendDice}. The
        highest dice are compared, then the second highest. The lower one loses an army
        each time, and the defender wins ties. One army always stays behind, so you need
        at least 2 to attack.
      </p>

      <h2>Cards</h2>
      <p>
        Take a territory and you get a card at the end of your turn, but only one per
        turn. Trade three for extra armies: all the same symbol, one of each, or any two
        with a wild card.
      </p>
      <p>
        The first trade of the game is worth {firstTrade} armies, then {list(laterTrades)}
        , whoever makes it. A traded card that shows your own land puts{' '}
        {tradeTerritoryBonus} more there. With {mustTradeAt} cards, you have to trade.
        Knock a player out and you take their cards.
      </p>

      <h2>Handy to know</h2>
      <ul>
        <li>Pinch the map to zoom in.</li>
        <li>Tap the map to skip a bot’s turn, or make bots faster in Settings.</li>
        <li>The game saves itself after every move.</li>
        <li>
          With two players, a Neutral side holds a third of the map. It never attacks. The
          player who goes second starts with a few extra armies.
        </li>
      </ul>

      <section className="install">
        <h2>Add it to your Home Screen</h2>
        <p>
          Then Meridian fills the screen and works without a connection. It also keeps
          your game safer, because Safari can clear a site you haven’t visited for 7 days.
        </p>
        <ol>
          <li>In Safari, tap Share. It may be behind the ••• button.</li>
          <li>Tap Add to Home Screen, then Add.</li>
          <li>Open Meridian once from the Home Screen while you’re online.</li>
        </ol>
        <p>
          It starts empty there. A game that you began in Safari stays in Safari. On
          Android, look for Install or Add to Home screen in the browser’s menu.
        </p>
      </section>

      <h2>Privacy</h2>
      <p>No data is collected. Your games and settings stay on this phone.</p>
    </main>
  );
}
