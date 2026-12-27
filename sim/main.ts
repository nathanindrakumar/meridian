/** The simulator's entry point. Run it with `npm run sim`. */
import { writeFileSync } from 'node:fs';
import { parseOptions } from './options';
import { simulate, summarize, toCsv } from './simulate';

try {
  const options = parseOptions(process.argv.slice(2));
  const results = simulate(options);
  console.log(summarize(results));
  if (options.out !== null) {
    writeFileSync(options.out, toCsv(results));
    console.log(`\nSaved ${options.out}`);
  }
} catch (error) {
  // A mistyped option deserves one clear line, not a stack trace.
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
