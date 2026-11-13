// S5b-2 CSS contract. A transform shrinks the 1920x1080 slide canvas only visually, so on paper Chrome split the
// 1080px layout box across pages and dropped part of each slide. The fix lays the print sheet's canvas out with
// `zoom: var(--slide-scale)`, on paper only. jsdom can't lay out print, so this pins where that rule lives: inside an
// `@media print` block, and nowhere that would change slides on screen.
// The stylesheet is read from disk: Vitest stubs CSS imports (even `?raw`) to an empty string, and the client has no
// Node types, so `node:fs` is loaded through a dynamic import.
import { beforeAll, describe, expect, test } from 'vitest';

let print: string[] = [];
let rest = '';
beforeAll(async () => {
  const fsModule = 'node:fs';
  const { readFileSync } = await import(/* @vite-ignore */ fsModule);
  // Tests run from client/ (npm test); jsdom's import.meta.url isn't a file: URL, so resolve from the working directory.
  const cwd: string = (globalThis as unknown as { process: { cwd(): string } }).process.cwd();
  const css = (readFileSync(`${cwd}/src/index.css`, 'utf8') as string).replace(/\/\*[\s\S]*?\*\//g, '');
  expect(css.length).toBeGreaterThan(1000); // the real stylesheet, not a stub
  ({ print, rest } = splitPrintBlocks(css));
});

// The bodies of every top-level `@media print { … }` block, by brace matching; and the stylesheet with them cut out.
function splitPrintBlocks(source: string): { print: string[]; rest: string } {
  const print: string[] = [];
  let rest = '';
  let i = 0;
  const re = /@media\s+print\s*\{/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source))) {
    rest += source.slice(i, m.index);
    let depth = 1;
    let j = m.index + m[0].length;
    while (j < source.length && depth > 0) {
      if (source[j] === '{') depth++;
      else if (source[j] === '}') depth--;
      j++;
    }
    print.push(source.slice(m.index + m[0].length, j - 1));
    i = j;
    re.lastIndex = j;
  }
  rest += source.slice(i);
  return { print, rest };
}

const zoomRule = /\.slides-print\s+\.slide\s*\{([^}]*)\}/;

describe('Teaching Slides print CSS (S5b-2)', () => {
  test('on paper, the print sheet lays each slide out at its printed size with zoom', () => {
    const body = print.map((block) => block.match(zoomRule)?.[1]).find(Boolean);
    expect(body).toBeDefined();
    expect(body).toMatch(/transform\s*:\s*none\s*!important/);
    expect(body).toMatch(/zoom\s*:\s*var\(\s*--slide-scale/);
  });

  test('nothing outside @media print zooms slides by --slide-scale, so screens keep the transform', () => {
    expect(rest).not.toMatch(/zoom\s*:\s*var\(\s*--slide-scale/);
  });
});
