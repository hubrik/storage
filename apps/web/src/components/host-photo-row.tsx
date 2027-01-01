/** Photos of what went wrong, or of a closed bin. Each opens on its own. */
export function HostPhotoRow({ paths, urls }: { paths: string[]; urls: Record<string, string> }) {
  const shown = paths.flatMap((p) => (urls[p] ? [{ path: p, url: urls[p] }] : []));
  if (shown.length === 0) return null;
  return (
    <ul className="mt-2 flex flex-wrap gap-2">
      {shown.map((p, i) => (
        <li key={p.path}>
          <a href={p.url} target="_blank" rel="noreferrer">
            {/* eslint-disable-next-line @next/next/no-img-element -- signed, short-lived URLs */}
            <img src={p.url} alt={`Photo ${i + 1}`} className="size-32 rounded-lg object-cover" />
          </a>
        </li>
      ))}
    </ul>
  );
}
