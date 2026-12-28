import { Fragment } from 'react';
import { MAPS, type MapKind } from '../core';
import { ScreenHeader } from './controls';
import { MapPreview } from './MapPreview';

/** The headings on the screen, in order. */
const SECTIONS: [MapKind, string][] = [
  ['fictional', 'Fictional maps'],
  ['realistic', 'Realistic maps'],
];

interface Props {
  /** The id of the map that is chosen now. */
  chosen: string;
  onChoose: (id: string) => void;
  onBack: () => void;
}

/** Every map with a picture, in a section for each kind. One tap chooses it and goes back. */
export function ChooseMap({ chosen, onChoose, onBack }: Props) {
  return (
    <main className="screen">
      <ScreenHeader title="Choose a map" onBack={onBack} />
      {SECTIONS.map(([kind, title]) => (
        // A Fragment groups elements without adding one of its own to the page. The short
        // way to write it is <>...</>, but only the long way can have a key.
        <Fragment key={kind}>
          <h2 id={kind}>{title}</h2>
          <ul className="maps" aria-labelledby={kind}>
            {MAPS.filter((map) => map.kind === kind).map((map) => (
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
        </Fragment>
      ))}
    </main>
  );
}
