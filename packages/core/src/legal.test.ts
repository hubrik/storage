import { describe, expect, it } from 'vitest';
import { legalBlocks, legalSpans } from './legal';

describe('legalBlocks', () => {
  it('reads headings, points and paragraphs, and joins wrapped lines', () => {
    expect(
      legalBlocks(
        'Hello\nthere.\n\n## What we do \r\n- Pick up\n  and store\n- Sell\n\nThe end.\n',
      ),
    ).toEqual([
      { kind: 'text', text: 'Hello there.' },
      { kind: 'heading', text: 'What we do' },
      { kind: 'point', text: 'Pick up and store' },
      { kind: 'point', text: 'Sell' },
      { kind: 'text', text: 'The end.' },
    ]);
  });

  it('starts a new paragraph after a heading, and has nothing to show for nothing', () => {
    expect(legalBlocks('## A\nText')).toEqual([
      { kind: 'heading', text: 'A' },
      { kind: 'text', text: 'Text' },
    ]);
    expect(legalBlocks(' \n\n')).toEqual([]);
  });
});

describe('legalSpans', () => {
  it('finds bold words and links, and leaves the rest as it is', () => {
    expect(
      legalSpans('**Free** is for [everyone](https://stor.ist/x). Name: [name] (soon)'),
    ).toEqual([
      { text: 'Free', bold: true },
      { text: ' is for ' },
      { text: 'everyone', href: 'https://stor.ist/x' },
      { text: '. Name: [name] (soon)' },
    ]);
    expect(legalSpans('[no](javascript:alert)')).toEqual([{ text: '[no](javascript:alert)' }]);
  });
});
