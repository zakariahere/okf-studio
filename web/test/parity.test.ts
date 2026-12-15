// Parity with the reference validator of the OKF project.
//
// Set OKF_REFERENCE_VALIDATOR to the path of okf-generate/scripts/validate.py
// (it needs Python and PyYAML). Without it, these tests are skipped.

import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { buildBundle } from '../src/okf/bundle';
import { loadDir } from './load';

const NOW = '2026-12-15T12:00:00Z';
const reference = process.env.OKF_REFERENCE_VALIDATOR;
const available = Boolean(reference && existsSync(reference));

const bundles = [
  join(import.meta.dir, 'fixtures/messy'),
  join(import.meta.dir, '../../sample/domains/billing'),
  join(import.meta.dir, '../../sample/domains/billing-invoice-api'),
  join(import.meta.dir, '../../sample/domains/customer360'),
  join(import.meta.dir, '../../sample/domains/risk'),
];

interface Row { path: string; line: number | null; level: string; code: string; message: string }
const key = (f: Row) => `${f.path}:${f.line ?? ''} ${f.level} ${f.code}`;

describe.skipIf(!available)('reference validator parity', () => {
  for (const dir of bundles) {
    test(dir.split(/[\\/]/).pop()!, () => {
      const run = spawnSync('python', [reference!, dir, '--json', '--now', NOW], { encoding: 'utf8' });
      const expected: Row[] = JSON.parse(run.stdout).findings;
      const { files, assets } = loadDir(dir);
      const actual: Row[] = buildBundle(files, { assets, now: new Date(NOW) }).findings;
      expect(actual.map(key).sort()).toEqual(expected.map(key).sort());
      if (process.env.OKF_PARITY_MESSAGES) {
        const want = new Map(expected.map((f) => [key(f), f.message]));
        for (const f of actual) {
          if (want.get(key(f)) !== f.message) console.log(`message differs for ${key(f)}\n  ours: ${f.message}\n  ref:  ${want.get(key(f))}`);
        }
      }
    });
  }
});
