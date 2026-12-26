/** What to call someone. Names are typed in many ways, also with a comma: "Rik, Jansen". */
export function firstName(name: string): string {
  const first = name.trim().split(/\s+/)[0] ?? '';
  return first.replace(/[,;]+$/, '') || name.trim();
}
