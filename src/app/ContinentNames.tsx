import { useContext } from 'react';
import type { MapDefinition, Point } from '../core';
import { nameWidth, OnScreen, slideNames } from './continentNames';
import { isWide } from './shapes';

interface Props {
  map: MapDefinition;
  /** Turns a position on the map, from 0 to 1, into one in the drawing. */
  place: (point: Point) => Point;
}

/** The continents' names and bonuses. On a wide map, they slide to stay on the screen. */
export function ContinentNames({ map, place }: Props) {
  const onScreen = useContext(OnScreen);
  const names = map.continents.map(({ id, name, bonus, labelPoint }) => ({
    home: place(labelPoint),
    width: nameWidth(name, bonus),
    badges: map.territories
      .filter((territory) => territory.continent === id)
      .map((territory) => place(territory.labelPoint)[0]),
  }));
  // Other maps have names in between the land, where they would slide over badges.
  const places = isWide(map)
    ? slideNames(names, onScreen)
    : names.map((it) => it.home[0]);

  return map.continents.map(({ id, name, bonus }, index) => (
    <text key={id} className="continent" x={places[index]} y={names[index]?.home[1]}>
      {name} +{bonus}
    </text>
  ));
}
