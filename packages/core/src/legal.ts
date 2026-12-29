/** One piece of the agreement or the privacy policy, ready to show. */
export type LegalBlock = { kind: 'heading' | 'point' | 'text'; text: string };

/** The plain text an admin publishes: "## " starts a heading, "- " a point, a blank line ends a paragraph. */
export function legalBlocks(body: string): LegalBlock[] {
  const blocks: LegalBlock[] = [];
  let open: LegalBlock | undefined;
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) {
      open = undefined;
    } else if (line.startsWith('## ')) {
      blocks.push({ kind: 'heading', text: line.slice(3).trim() });
      open = undefined;
    } else if (line.startsWith('- ')) {
      open = { kind: 'point', text: line.slice(2).trim() };
      blocks.push(open);
    } else if (open) {
      // A long line wrapped by whoever wrote it.
      open.text += ` ${line}`;
    } else {
      open = { kind: 'text', text: line };
      blocks.push(open);
    }
  }
  return blocks;
}

/** A run of words within a block: plain, bold, or a link. */
export type LegalSpan = { text: string; bold?: true; href?: string };

/** "**bold**" and "[words](https://address)". Anything else stays as it was typed. */
export function legalSpans(text: string): LegalSpan[] {
  const spans: LegalSpan[] = [];
  let from = 0;
  for (const m of text.matchAll(/\*\*(.+?)\*\*|\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g)) {
    if (m.index > from) spans.push({ text: text.slice(from, m.index) });
    spans.push(m[1] ? { text: m[1], bold: true } : { text: m[2] ?? '', href: m[3] });
    from = m.index + m[0].length;
  }
  if (from < text.length) spans.push({ text: text.slice(from) });
  return spans;
}
