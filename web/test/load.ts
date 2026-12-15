import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { BundleFile } from '../src/okf/model';

/** Read a directory as bundle input: Markdown content, plus the other paths. */
export function loadDir(root: string): { files: BundleFile[]; assets: string[] } {
  const files: BundleFile[] = [];
  const assets: string[] = [];
  const walk = (dir: string, prefix: string) => {
    for (const name of readdirSync(dir).sort()) {
      const full = join(dir, name);
      const rel = prefix ? `${prefix}/${name}` : name;
      if (statSync(full).isDirectory()) walk(full, rel);
      else if (name.endsWith('.md')) files.push({ path: rel, content: readFileSync(full, 'utf8') });
      else assets.push(rel);
    }
  };
  walk(root, '');
  return { files, assets };
}
