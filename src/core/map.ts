/** Loads map files and checks that they make sense. */
import britishIsles from '../maps/british-isles.json';
import earth from '../maps/earth.json';
import innermere from '../maps/innermere.json';
import islet from '../maps/islet.json';
import lanternIsles from '../maps/lantern-isles.json';
import meridianWorld from '../maps/meridian-world.json';
import southAsia from '../maps/south-asia.json';
import southEastAsia from '../maps/south-east-asia.json';
import twinshore from '../maps/twinshore.json';
import type { Continent, MapDefinition, MapKind, Point, Territory } from './types';

// ---------------------------------------------------------------------------
// Reading untyped JSON
//
// `unknown` means "could be anything". TypeScript won't let us use such a value until we
// have checked what it is, so each helper below checks one thing and returns a typed value.
// `where` says which part of the file is being read, for the error message.
// ---------------------------------------------------------------------------

function fail(message: string): never {
  throw new Error(`Invalid map: ${message}`);
}

function readObject(value: unknown, where: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    fail(`${where} should be an object`);
  }
  return value as Record<string, unknown>;
}

function readList(value: unknown, where: string): unknown[] {
  if (!Array.isArray(value)) fail(`${where} should be a list`);
  return value;
}

function readString(value: unknown, where: string): string {
  if (typeof value !== 'string' || value === '') fail(`${where} should be text`);
  return value;
}

function readPositive(value: unknown, where: string): number {
  if (typeof value !== 'number' || !(value > 0)) {
    fail(`${where} should be a number above 0`);
  }
  return value;
}

function readBoolean(value: unknown, where: string): boolean {
  if (typeof value !== 'boolean') fail(`${where} should be true or false`);
  return value;
}

function readKind(value: unknown): MapKind {
  if (value !== 'fictional' && value !== 'realistic') {
    fail('kind should be fictional or realistic');
  }
  return value;
}

function readPoint(value: unknown, where: string): Point {
  const [x, y, ...rest] = readList(value, where);
  const onMap = (n: unknown): n is number => typeof n === 'number' && n >= 0 && n <= 1;
  if (!onMap(x) || !onMap(y) || rest.length > 0) {
    fail(`${where} should be two numbers from 0 to 1`);
  }
  return [x, y];
}

function readOutline(value: unknown, where: string): Point[] {
  const points = readList(value, where);
  if (points.length < 3) fail(`${where} needs at least 3 points`);
  return points.map((point) => readPoint(point, where));
}

function readContinent(value: unknown, index: number): Continent {
  const where = `continents[${index}]`;
  const data = readObject(value, where);
  return {
    id: readString(data.id, `${where}.id`),
    name: readString(data.name, `${where}.name`),
    bonus: readPositive(data.bonus, `${where}.bonus`),
    labelPoint: readPoint(data.labelPoint, `${where}.labelPoint`),
  };
}

function readTerritory(value: unknown, index: number): Territory {
  const where = `territories[${index}]`;
  const data = readObject(value, where);
  return {
    id: readString(data.id, `${where}.id`),
    name: readString(data.name, `${where}.name`),
    continent: readString(data.continent, `${where}.continent`),
    polygon: readOutline(data.polygon, `${where}.polygon`),
    // Most territories are a single piece, and then the file leaves this out.
    islands: readList(data.islands ?? [], `${where}.islands`).map((island) =>
      readOutline(island, `${where}.islands`),
    ),
    labelPoint: readPoint(data.labelPoint, `${where}.labelPoint`),
    neighbors: readList(data.neighbors, `${where}.neighbors`).map((id) =>
      readString(id, `${where}.neighbors`),
    ),
  };
}

// ---------------------------------------------------------------------------
// Checking that the pieces fit together
// ---------------------------------------------------------------------------

function checkUnique(ids: string[], kind: string): void {
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) fail(`two ${kind} are called ${id}`);
    seen.add(id);
  }
}

function checkContinents(map: MapDefinition): void {
  const known = new Set(map.continents.map((continent) => continent.id));
  for (const territory of map.territories) {
    if (!known.has(territory.continent)) {
      fail(`${territory.id} is in an unknown continent, ${territory.continent}`);
    }
  }
  for (const { id } of map.continents) {
    const size = map.territories.filter((territory) => territory.continent === id).length;
    if (size < 2) fail(`continent ${id} needs at least 2 territories`);
  }
}

function checkBorders(map: MapDefinition): void {
  const neighborsOf = new Map(map.territories.map((t) => [t.id, t.neighbors]));

  for (const { id, neighbors } of map.territories) {
    if (new Set(neighbors).size < neighbors.length) fail(`${id} lists a neighbour twice`);
    for (const neighbor of neighbors) {
      if (neighbor === id) fail(`${id} is a neighbour of itself`);
      const theirs = neighborsOf.get(neighbor);
      if (!theirs) fail(`${id} has an unknown neighbour, ${neighbor}`);
      if (!theirs.includes(id)) fail(`${id} borders ${neighbor}, but not the other way`);
    }
  }
  for (const [a, b] of map.seaRoutes) {
    if (!neighborsOf.get(a)?.includes(b)) {
      fail(`sea route ${a} to ${b} is missing from their neighbours`);
    }
  }

  // Walk outwards from the first territory. Every territory should turn up.
  const reached = new Set<string>();
  const toVisit = map.territories.slice(0, 1).map((territory) => territory.id);
  for (let id = toVisit.pop(); id !== undefined; id = toVisit.pop()) {
    if (reached.has(id)) continue;
    reached.add(id);
    toVisit.push(...(neighborsOf.get(id) ?? []));
  }
  if (reached.size < map.territories.length)
    fail('the territories are not all connected');
}

/** Turns the contents of a map file into a MapDefinition, or throws saying what's wrong. */
export function parseMap(json: unknown): MapDefinition {
  const data = readObject(json, 'the file');
  const map: MapDefinition = {
    id: readString(data.id, 'id'),
    name: readString(data.name, 'name'),
    description: readString(data.description, 'description'),
    kind: readKind(data.kind),
    version: readPositive(data.version, 'version'),
    aspectRatio: readPositive(data.aspectRatio, 'aspectRatio'),
    gridWidth: readPositive(data.gridWidth ?? 300, 'gridWidth'),
    continents: readList(data.continents, 'continents').map(readContinent),
    territories: readList(data.territories, 'territories').map(readTerritory),
    seaRoutes: readList(data.seaRoutes, 'seaRoutes').map((route, index) => {
      const [a, b, ...rest] = readList(route, `seaRoutes[${index}]`);
      if (rest.length > 0) fail(`seaRoutes[${index}] should have two territories`);
      return [readString(a, `seaRoutes[${index}]`), readString(b, `seaRoutes[${index}]`)];
    }),
    wraps: readBoolean(data.wraps ?? false, 'wraps'),
  };
  if (map.territories.length === 0) fail('there are no territories');

  checkUnique(
    map.continents.map((continent) => continent.id),
    'continents',
  );
  checkUnique(
    map.territories.map((territory) => territory.id),
    'territories',
  );
  checkContinents(map);
  checkBorders(map);
  return map;
}

// ---------------------------------------------------------------------------
// The maps in the game
// ---------------------------------------------------------------------------

/**
 * The maps that players choose from, in the order they are offered: first the fictional
 * ones, then the realistic ones. They are checked once, when the game loads. Add new maps
 * here.
 */
export const MAPS: MapDefinition[] = [
  meridianWorld,
  innermere,
  lanternIsles,
  twinshore,
  earth,
  southEastAsia,
  southAsia,
  britishIsles,
].map(parseMap);

/** The id of the map for a game where nobody chose one. */
export const STANDARD_MAP = meridianWorld.id;

/** Islet is a tiny map that is only for tests, so players aren't offered it. */
const ALL_MAPS = [...MAPS, parseMap(islet)];

/** Finds a map by id. GameState stores only the id, which keeps saves small. */
export function getMap(id: string): MapDefinition {
  const map = ALL_MAPS.find((candidate) => candidate.id === id);
  if (!map) throw new Error(`Unknown map: ${id}`);
  return map;
}
