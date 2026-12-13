/** Writes the sample data as JSON for the browser test. Run: npx tsx tests/seed-json.mts <file> */
import fs from 'node:fs';
import { budgets, cats, entries, people, tags, wallets } from './fixture.mts';
fs.writeFileSync(process.argv[2] ?? '/tmp/seed.json', JSON.stringify({ cats, wallets, people, tags, budgets, entries }));
