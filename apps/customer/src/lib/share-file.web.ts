// In a browser a file is downloaded.
export const SHARE_VERB = 'Download';

export async function shareFile(
  content: string | Uint8Array,
  name: string,
  type: string,
): Promise<boolean> {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(
    new Blob([typeof content === 'string' ? content : new Uint8Array(content)], { type }),
  );
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  return true;
}
