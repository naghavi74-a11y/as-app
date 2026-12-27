/** Build step (0.24.2): writes sw.js, the worker that keeps the logos on the device (logo-worker.js), with the list of logo files. */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

/** Folders of public/ with logos, in the order in which they are saved: what people see first comes first. */
const FOLDERS = ['brand', 'banks', 'venues', 'coins'];
const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/** Every logo file → a short mark of its content; a changed picture gets another mark and is brought again. */
export function listLogos(dir: string): Record<string, string> {
  const list: Record<string, string> = {};
  for (const folder of FOLDERS)
    for (const file of readdirSync(`${dir}/${folder}`).sort())
      if (/\.(svg|webp|png)$/.test(file))
        list[`${folder}/${file}`] = createHash('sha256').update(readFileSync(`${dir}/${folder}/${file}`)).digest('hex').slice(0, 10);
  return list;
}

export const workerCode = (logos: Record<string, string>) =>
  readFileSync(here('./logo-worker.js'), 'utf8').replace('const LOGOS = __LOGOS__;', () => `const LOGOS = ${JSON.stringify(logos)};`);

export const logoKeeper = (): Plugin => ({
  name: 'as-logo-keeper',
  apply: 'build',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'sw.js', source: workerCode(listLogos(here('./public'))) });
  },
});
