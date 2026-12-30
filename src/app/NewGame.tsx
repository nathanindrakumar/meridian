import { useState } from 'react';
import { COLORS, getMap, STANDARD_MAP, type PlayerColor } from '../core';
import { ChooseMap } from './ChooseMap';
import { Confirm, ScreenHeader, Toggle } from './controls';
import { MapPreview } from './MapPreview';
import { useOnline } from './online';
import { OnlineProblem } from './OnlineScreen';
import { isWide } from './shapes';
import {
  addSeat,
  changeSeat,
  defaultName,
  MAX_SEATS,
  MIN_SEATS,
  ONLINE_START,
  QUICK_START,
  removeSeat,
  toRules,
  toSeats,
  type SeatChoice,
} from './seats';
import { randomSeed, useGameStore } from './store';

/**
 * Choosing the map, who plays, and by which rules. For an online game, the first seat is
 * yours, and the other people are friends who bring their own names.
 */
export function NewGame({ online = false }: { online?: boolean }) {
  const { game, show, startGame } = useGameStore();
  const [mapId, setMapId] = useState(STANDARD_MAP);
  const [choosingMap, setChoosingMap] = useState(false);
  const { name, setName, host, status } = useOnline();
  const [seats, setSeats] = useState(online ? ONLINE_START : QUICK_START);
  const [rules, setRules] = useState({
    quickGame: false,
    manualSetup: false,
    classicFortify: false,
  });
  const [asking, setAsking] = useState(false);

  const people = seats.filter((seat) => seat.player === 'human').length;
  const enoughPeople = people >= (online ? 2 : 1);
  const start = () =>
    startGame({
      seats: toSeats(seats),
      mapId,
      rules: toRules(rules),
      seed: randomSeed(),
    });

  const create = () =>
    host({
      mapId,
      rules: toRules(rules),
      seats: seats.map((seat, index) => (index === 0 ? { ...seat, name } : seat)),
    });
  let startIt = () => (game ? setAsking(true) : start());
  if (online) startIt = () => void create();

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
      <ScreenHeader
        title={online ? 'New online game' : 'New game'}
        onBack={() => show(online ? 'online' : 'menu')}
      />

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
            seat={online && index === 0 ? { ...seat, name } : seat}
            owner={online ? (index === 0 ? 'you' : 'friend') : 'anyone'}
            number={index + 1}
            placeholder={defaultName(seats, index)}
            onChange={(changes) => {
              if (online && index === 0 && changes.name !== undefined) {
                setName(changes.name);
              } else setSeats(changeSeat(seats, index, changes));
            }}
            onRemove={
              seats.length > MIN_SEATS && !(online && index === 0)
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

      {!enoughPeople && (
        <p role="alert">
          {online
            ? 'Keep a seat for at least one friend.'
            : 'Make at least one player human.'}
        </p>
      )}
      {online && <OnlineProblem />}
      <button
        className="primary"
        disabled={!enoughPeople || (online && status !== 'off')}
        onClick={startIt}
      >
        {online ? 'Create game' : 'Start game'}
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
  /** Whose seat it can be. Online that is fixed, and friends type their own names. */
  owner: 'you' | 'friend' | 'anyone';
  /** Shown in grey until a name is typed. */
  placeholder: string;
  onChange: (changes: Partial<SeatChoice>) => void;
  /** Undefined when there are too few players to lose one. */
  onRemove: (() => void) | undefined;
}

function SeatRow(props: SeatRowProps) {
  const { seat, number, owner, placeholder, onChange, onRemove } = props;
  const { name, color, player } = seat;
  const isOpen = owner === 'friend' && player === 'human';
  let hint = placeholder;
  if (isOpen) hint = 'Open seat';
  if (owner === 'you') hint = 'Your name';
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
        placeholder={hint}
        value={isOpen ? '' : name}
        disabled={isOpen}
        maxLength={12}
        autoComplete="off"
        onChange={(event) => onChange({ name: event.target.value })}
      />
      <select
        aria-label={`Type of player ${number}`}
        value={player}
        disabled={owner === 'you'}
        onChange={(event) =>
          onChange({ player: event.target.value as SeatChoice['player'] })
        }
      >
        <option value="human">
          {owner === 'you' ? 'You' : owner === 'friend' ? 'Friend' : 'Human'}
        </option>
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
