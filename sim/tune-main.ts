/** The tuner's entry point. Run it with `npm run tune`. */
import { parseTuneOptions, tune } from './tune';

try {
  const { names, games, seed } = parseTuneOptions(process.argv.slice(2));
  tune(names, games, seed);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
