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
