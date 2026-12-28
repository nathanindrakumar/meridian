import { MAPS } from '../core';
import { ScreenHeader } from './controls';
import { MapPreview } from './MapPreview';

interface Props {
  /** The id of the map that is chosen now. */
  chosen: string;
  onChoose: (id: string) => void;
  onBack: () => void;
}

/** Every map with a picture. One tap chooses it and goes back. */
export function ChooseMap({ chosen, onChoose, onBack }: Props) {
  return (
    <main className="screen">
      <ScreenHeader title="Choose a map" onBack={onBack} />
      <ul className="maps" aria-label="Maps">
        {MAPS.map((map) => (
          <li key={map.id}>
            <button aria-pressed={map.id === chosen} onClick={() => onChoose(map.id)}>
              <MapPreview map={map} />
              <strong>{map.name}</strong>
              <small>{map.territories.length} territories</small>
              <small>{map.description}</small>
            </button>
          </li>
        ))}
      </ul>
    </main>
  );
}
