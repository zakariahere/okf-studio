import { describe, expect, test } from 'bun:test';
import { buildBundle } from '../src/okf/bundle';
import { appendVerified, patchFrontmatter } from '../src/okf/frontmatter';
import { renderInline, renderMarkdown, replaceBlock, splitBlocks } from '../src/okf/markdown';

const ctx = () => ({ citations: new Map<string, number>() });

describe('rendered Markdown cannot run script', () => {
  // The interface shows this HTML as is, so the renderer is the only gate.
  const hostile = [
    '<script>alert(1)</script>',
    '<img src=x onerror=alert(1)>',
    '[click](javascript:alert(1))',
    '[click](JaVaScRiPt:alert(1))',
    '[click](data:text/html,<script>alert(1)</script>)',
    '[click](vbscript:msgbox(1))',
    '![x](javascript:alert(1))',
    '<a href="javascript:alert(1)">x</a>',
    '<iframe src="https://evil.example"></iframe>',
    '<svg onload=alert(1)>',
    '| a |\n|---|\n| <b onmouseover=alert(1)>x</b> |',
    '```<script>\nalert(1)\n```',
    'Text[^"><script>alert(1)</script>]',
    '[x](https://ok.example "\\"><script>alert(1)</script>")',
  ];
  for (const source of hostile) {
    test(source.slice(0, 40).replace(/\n/g, ' '), () => {
      for (const html of [renderMarkdown(source, ctx()), renderInline(source)]) {
        const doc = new DOMParserLike(html);
        expect(doc.tags).not.toContain('script');
        expect(doc.tags).not.toContain('iframe');
        expect(doc.tags).not.toContain('svg');
        expect(doc.attributes.filter((name) => name.startsWith('on'))).toEqual([]);
        expect(doc.urls.filter((url) => /^\s*(javascript|data|vbscript):/i.test(url))).toEqual([]);
      }
    });
  }
});

/** Reads the tags, attribute names and URLs that an HTML parser would see. */
class DOMParserLike {
  tags: string[] = [];
  attributes: string[] = [];
  urls: string[] = [];
  constructor(html: string) {
    new HTMLRewriter()
      .on('*', {
        element: (element) => {
          this.tags.push(element.tagName.toLowerCase());
          for (const [name, value] of element.attributes) {
            this.attributes.push(name.toLowerCase());
            if (name === 'href' || name === 'src' || name === 'data-href') this.urls.push(value);
          }
        },
      })
      .transform(html);
  }
}

const page = `---
type: Metric
title: Churn rate
# A comment that a careless writer would lose.
generated: { by: "claude/1.0", at: "2026-01-10T09:00:00Z" }
tags:   [revenue,   finance]
verified:
  - { by: "human:a@acme.example", at: "2026-02-01T09:00:00Z" }
stale_after: 2026-06-30
---

# Definition

Customers lost in a month.

## Example

2.3 % in May.
`;

describe('edits touch only what the person changed', () => {
  test('a review adds one line and changes no other byte', () => {
    const after = appendVerified(page, { by: 'human:b@acme.example', at: '2026-03-01T09:00:00Z' });
    const before = page.split('\n');
    const lines = after.split('\n');
    expect(lines.length).toBe(before.length + 1);
    expect(lines.filter((line) => !before.includes(line))).toEqual(['  - { by: "human:b@acme.example", at: "2026-03-01T09:00:00Z" }']);
  });

  test('changing one field keeps comments, spacing and order', () => {
    const after = patchFrontmatter(page, { stale_after: '2027-01-31' });
    expect(after).toBe(page.replace('stale_after: 2026-06-30', 'stale_after: "2027-01-31"'));
    expect(after).toContain('# A comment that a careless writer would lose.');
    expect(after).toContain('tags:   [revenue,   finance]');
  });

  test('editing one block of the body leaves the others byte-identical', () => {
    const body = page.slice(page.indexOf('\n---\n') + 5);
    const blocks = splitBlocks(body, ctx());
    const target = blocks.find((block) => block.raw.includes('2.3 %'))!;
    expect(replaceBlock(body, target, '2.4 % in May.')).toBe(body.replace('2.3 % in May.', '2.4 % in May.'));
    expect(replaceBlock(body, target, target.raw)).toBe(body);
  });
});

describe('trust is derived, never stored', () => {
  const now = new Date('2026-03-15T00:00:00Z');
  const tier = (text: string) => buildBundle([{ path: 'm.md', content: text }], { now }).concepts[0];

  test('a human review after the last rewrite counts', () => {
    expect(tier(page).trust).toBe('human-reviewed');
  });
  test('a rewrite after the review cancels it', () => {
    const rewritten = page.replace('at: "2026-01-10T09:00:00Z"', 'at: "2026-02-20T09:00:00Z"');
    expect(tier(rewritten).trust).toBe('unverified');
  });
  test('a check by a process is not a human review', () => {
    expect(tier(page.replace('human:a@acme.example', 'process:ci-links')).trust).toBe('machine-confirmed');
  });
  test('a page past its review date is stale, and so is a malformed date', () => {
    expect(tier(page).stale).toBe(false);
    expect(buildBundle([{ path: 'm.md', content: page }], { now: new Date('2026-07-01T00:00:00Z') }).concepts[0].stale).toBe(true);
    expect(tier(page.replace('stale_after: 2026-06-30', 'stale_after: next summer')).stale).toBe(true);
  });
});
