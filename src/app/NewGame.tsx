import { useState } from 'react';
import { getMap, STANDARD_MAP, type PlayerColor } from '../core';
import { ChooseMap } from './ChooseMap';
import { Confirm, ScreenHeader, Toggle } from './controls';
import { MapPreview } from './MapPreview';
import { isWide } from './shapes';
import {
  addSeat,
  changeSeat,
  COLORS,
  defaultName,
  MAX_SEATS,
  MIN_SEATS,
  QUICK_START,
  removeSeat,
  toRules,
  toSeats,
  type SeatChoice,
} from './seats';
import { randomSeed, useGameStore } from './store';

/** Choosing the map, who plays, and by which rules. */
export function NewGame() {
  const { game, show, startGame } = useGameStore();
  const [mapId, setMapId] = useState(STANDARD_MAP);
  const [choosingMap, setChoosingMap] = useState(false);
  const [seats, setSeats] = useState(QUICK_START);
  const [rules, setRules] = useState({
    quickGame: false,
    manualSetup: false,
    classicFortify: false,
  });
  const [asking, setAsking] = useState(false);

  const someonePlays = seats.some((seat) => seat.player === 'human');
  const start = () =>
    startGame({
      seats: toSeats(seats),
      mapId,
      rules: toRules(rules),
      seed: randomSeed(),
    });

  // This screen lends its place to the list of maps, rather than leaving through the store.
  // That way React keeps the players and rules that are filled in already.
  if (choosingMap) {
    return (
      <ChooseMap
        chosen={mapId}
        onChoose={(id) => {
          setMapId(id);
          setChoosingMap(false);
        }}
        onBack={() => setChoosingMap(false)}
      />
    );
  }
  const map = getMap(mapId);

  return (
    <main className="screen">
      <ScreenHeader title="New game" onBack={() => show('menu')} />

      <h2>Map</h2>
      <button className="map-choice" onClick={() => setChoosingMap(true)}>
        <MapPreview map={map} />
        <span>
          <strong>{map.name}</strong>
          <small>{map.territories.length} territories</small>
        </span>
        <span>Change</span>
      </button>
      {isWide(map) && (
        <p>
          {map.name} is best with your phone on its side. Upright, it starts zoomed in.
        </p>
      )}

      <h2>Players</h2>
      <ul className="seats">
        {seats.map((seat, index) => (
          <SeatRow
            // Two seats can't share a colour, but colours can move, so go by position.
            key={index}
            seat={seat}
            number={index + 1}
            placeholder={defaultName(seats, index)}
            onChange={(changes) => setSeats(changeSeat(seats, index, changes))}
            onRemove={
              seats.length > MIN_SEATS
                ? () => setSeats(removeSeat(seats, index))
                : undefined
            }
          />
        ))}
      </ul>
      {seats.length < MAX_SEATS && (
        <button onClick={() => setSeats(addSeat(seats))}>Add player</button>
      )}
      {seats.length === 2 && (
        <p>
          With two players, a Neutral side holds a third of the map. It never attacks.
        </p>
      )}

      <h2>Rules</h2>
      <Toggle
        label="Quick game"
        hint="Win with 70% of the map."
        value={rules.quickGame}
        onChange={(quickGame) => setRules({ ...rules, quickGame })}
      />
      <Toggle
        label="Manual setup"
        hint="Take turns placing your starting armies."
        value={rules.manualSetup}
        onChange={(manualSetup) => setRules({ ...rules, manualSetup })}
      />
      <Toggle
        label="Classic fortify"
        hint="Move armies one territory at a time."
        value={rules.classicFortify}
        onChange={(classicFortify) => setRules({ ...rules, classicFortify })}
      />

      {!someonePlays && <p role="alert">Make at least one player human.</p>}
      <button
        className="primary"
        disabled={!someonePlays}
        onClick={() => (game ? setAsking(true) : start())}
      >
        Start game
      </button>

      {asking && (
        <Confirm action="Start" onConfirm={start} onCancel={() => setAsking(false)}>
          Start a new game? It replaces the one you’re playing.
        </Confirm>
      )}
    </main>
  );
}

interface SeatRowProps {
  seat: SeatChoice;
  number: number;
  /** Shown in grey until a name is typed. */
  placeholder: string;
  onChange: (changes: Partial<SeatChoice>) => void;
  /** Undefined when there are too few players to lose one. */
  onRemove: (() => void) | undefined;
}

function SeatRow({ seat, number, placeholder, onChange, onRemove }: SeatRowProps) {
  const { name, color, player } = seat;
  return (
    <li>
      <span className={`swatch ${color}`}>
        <span className="dot" />
        {/* Invisible, on top of the dot. A tap opens the phone's own list. */}
        <select
          aria-label={`Colour of player ${number}`}
          value={color}
          onChange={(event) => onChange({ color: event.target.value as PlayerColor })}
        >
          {COLORS.map((each) => (
            <option key={each} value={each}>
              {each.charAt(0).toUpperCase() + each.slice(1)}
            </option>
          ))}
        </select>
      </span>
      <input
        aria-label={`Name of player ${number}`}
        placeholder={placeholder}
        value={name}
        maxLength={12}
        autoComplete="off"
        onChange={(event) => onChange({ name: event.target.value })}
      />
      <select
        aria-label={`Type of player ${number}`}
        value={player}
        onChange={(event) =>
          onChange({ player: event.target.value as SeatChoice['player'] })
        }
      >
        <option value="human">Human</option>
        <option value="easy">Easy bot</option>
        <option value="normal">Normal bot</option>
        <option value="hard">Hard bot</option>
      </select>
      <button
        aria-label={`Remove player ${number}`}
        disabled={!onRemove}
        onClick={onRemove}
      >
        ×
      </button>
    </li>
  );
}
