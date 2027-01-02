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
        has three parts, and only the first is compulsory. When you’re done attacking, tap
        the next part in the bar under the map.
      </p>

      <h2>Your turn</h2>
      <ol>
        <li>
          <strong>Reinforce.</strong> You get 1 army for every {territoriesPerArmy}{' '}
          territories you own, and never fewer than {minReinforcements}. Owning a whole
          continent adds the number next to its name. Tap your land to place them. The
          attack starts after the last one, unless you have cards to trade. To take armies
          back, turn on Undo in Settings.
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
        , whoever makes it. After that, every trade is worth {tradeValues.at(-1)}. A
        traded card that shows your own land puts {tradeTerritoryBonus} more there. If you
        start a turn with {mustTradeAt} or more cards, you have to trade.
      </p>
      <p>
        Knock a player out and you take their cards. You can trade them on your next turn.
      </p>

      <h2>Handy to know</h2>
      <ul>
        <li>
          Tap any territory to see its name. Pinch the map to zoom in. It then slides to
          what the bots do, unless you drag it yourself.
        </li>
        <li>
          Turn your phone on its side for a wide map like Earth. If the game doesn’t turn
          with it, switch off the rotation lock in Control Centre.
        </li>
        <li>Tap the map to skip a bot’s turn, or make bots faster in Settings.</li>
        <li>The game saves itself after every move.</li>
        <li>
          With two players, a Neutral side holds a third of the map. It never attacks. The
          player who goes second starts with a few extra armies.
        </li>
      </ul>

      <h2>Playing online</h2>
      <p>
        Tap Play online to play with 1 to 5 friends on their own phones, without bots. One
        of you creates the game and sends the link or the code, and starts when everyone
        is there. If somebody loses their connection, the game waits for them.
      </p>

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
      <p>
        There are no accounts, ads or tracking. Games on this phone and your settings stay
        on this phone.
      </p>
      <p>
        An online game is kept on the game’s server while you play, with the names you
        typed in. It is deleted a day after the last move.
      </p>
    </main>
  );
}
