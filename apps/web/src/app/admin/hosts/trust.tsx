import {
  hostPhotoLinks,
  listPlacesForCollected,
  photoUrls,
  sealLine,
  type AdminHostClaim,
  type AdminHostReport,
  type AdminHostTrust,
  type AdminMoveOut,
  type AdminSpotCheck,
  type StorageClient,
} from '@storage/api';
import {
  formatCents,
  HOST_CLAIM_KIND,
  HOST_CLAIM_OUTCOME,
  leavingLine,
  OFFICE_TZ,
  rowsInside,
  spotCheckWords,
  starWords,
  type PlaceRow,
} from '@storage/core';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { HostPhotoRow } from '@/components/host-photo-row';
import {
  CloseCheckForm,
  CloseClaimForm,
  CloseReportForm,
  EndMoveOutForm,
  FetchForm,
  HideReviewForm,
  TeamNoteForm,
} from './trust-forms';

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-CA', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: OFFICE_TZ,
  });

type Urls = Record<string, string>;

function Box({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-3 rounded-xl border border-line bg-white p-4"
    >
      <h2 id={id} className="font-display text-xl font-bold">
        {title}
      </h2>
      {children}
    </section>
  );
}

const List = ({ children }: { children: ReactNode }) => (
  <ul className="divide-y divide-line">{children}</ul>
);
const row = 'flex flex-col gap-3 py-4 first:pt-0 last:pb-0';

/** With a link to the host's page, where it is not that page already. */
function Who({ id, name, link }: { id: string | null; name: string; link: boolean }) {
  return link && id ? (
    <Link href={`/admin/hosts/${id}`} className="font-semibold underline">
      {name}
    </Link>
  ) : (
    <span className="font-semibold">{name}</span>
  );
}

const practiceWord = (practice: boolean) => (practice ? 'Practice. ' : '');

/** Move-outs, surprise checks, what went wrong, reports and reviews. Empty ones are left out. */
export async function HostTrustList({
  db,
  trust: t,
  link = false,
}: {
  db: StorageClient;
  trust: AdminHostTrust;
  /** On the list of all hosts. */
  link?: boolean;
}) {
  const moving = t.move_outs.some((m) => !m.ended_at && !m.practice);
  const [urls, things, places] = await Promise.all([
    hostPhotoLinks(db, [
      ...t.claims.flatMap((c) => c.notes.flatMap((n) => n.photos)),
      ...t.checks.flatMap((c) => c.bins.flatMap((b) => b.photo ?? [])),
    ]).catch((): Urls => ({})),
    photoUrls(
      db,
      t.claims.flatMap((c) => c.items.flatMap((i) => i.photo ?? [])),
    ).catch((): Urls => ({})),
    moving ? listPlacesForCollected(db).then(rowsInside) : [],
  ]);
  return (
    <>
      {t.stops.length > 0 && (
        <Box id="stops" title="Has to stop at once">
          <List>
            {t.stops.map((s) => (
              <li key={s.application_id} className={row}>
                <p>
                  <Who id={s.application_id} name={s.host} link={link} />, {when(s.at)}: {s.words}
                </p>
                <p className="text-sm text-muted">
                  Call them. Then start “Move everything out” on their page.
                </p>
              </li>
            ))}
          </List>
        </Box>
      )}
      {t.move_outs.length > 0 && (
        <Box id="move-outs" title="Moving everything out">
          <List>
            {t.move_outs.map((m) => (
              <MoveOut key={m.id} m={m} link={link} places={places} />
            ))}
          </List>
        </Box>
      )}
      {t.claims.length > 0 && (
        <Box id="claims" title="What went wrong">
          <List>
            {t.claims.map((c) => (
              <Claim key={c.id} c={c} link={link} urls={urls} things={things} />
            ))}
          </List>
        </Box>
      )}
      {t.checks.length > 0 && (
        <Box id="spot-checks" title="Surprise checks">
          <List>
            {t.checks.map((c) => (
              <Check key={c.id} c={c} link={link} urls={urls} />
            ))}
          </List>
        </Box>
      )}
      {t.reports.length > 0 && (
        <Box id="reports" title="Reports">
          <List>
            {t.reports.map((r) => (
              <Report key={r.id} r={r} />
            ))}
          </List>
        </Box>
      )}
      {t.reviews.length > 0 && (
        <Box id="reviews" title="Reviews">
          <List>
            {t.reviews.map((r) => (
              <li key={`${r.stay_id} ${r.side}`} className={row}>
                <p>
                  <span className="font-semibold">
                    {r.by}, {r.side === 'host' ? 'the host' : 'who stores'}: {starWords(r.stars)}
                  </span>
                  {r.words && <span className="block">{r.words}</span>}
                  <span className="block text-sm text-muted">
                    {when(r.at)}.{' '}
                    {r.hidden_why
                      ? `Hidden: ${r.hidden_why}`
                      : r.shows
                        ? 'People can read it.'
                        : 'Nobody else can read it yet.'}
                  </span>
                </p>
                {!r.hidden_why && <HideReviewForm stay={r.stay_id} side={r.side} />}
              </li>
            ))}
          </List>
        </Box>
      )}
    </>
  );
}

function Check({ c, link, urls }: { c: AdminSpotCheck; link: boolean; urls: Urls }) {
  const look = c.status === 'answered' || (c.status === 'open' && c.missed_at !== null);
  return (
    <li className={row}>
      <p>
        <Who id={c.application_id} name={link ? c.host : spotCheckWords(c)} link={link} />
        {link && `: ${spotCheckWords(c)}`}
        <span className="block text-sm text-muted">
          {practiceWord(c.practice)}Asked {when(c.asked_at)}, due {when(c.due_at)}
          {c.answered_at && `, done ${when(c.answered_at)}`}. The paper in the photo says {c.code}.
        </span>
        {c.words && <span className="block">{c.words}</span>}
      </p>
      <ul className="flex flex-col gap-3">
        {c.bins.map((b) => (
          <li key={b.name}>
            <span className="font-semibold">{b.name}: </span>
            {b.photo ? (
              <>
                the host read seal {b.seal_read}.{' '}
                {b.seal === null
                  ? 'We have no seal for it.'
                  : b.seal === b.seal_read
                    ? 'That is the one we have.'
                    : ''}
                {b.seal !== null && b.seal !== b.seal_read && (
                  <strong className="text-danger">We have {b.seal}.</strong>
                )}
                <HostPhotoRow paths={[b.photo]} urls={urls} />
              </>
            ) : (
              'no photo'
            )}
          </li>
        ))}
      </ul>
      {look && <CloseCheckForm id={c.id} all={c.status === 'answered'} />}
    </li>
  );
}

function Claim({
  c,
  link,
  urls,
  things,
}: {
  c: AdminHostClaim;
  link: boolean;
  urls: Urls;
  things: Urls;
}) {
  const names = { renter: c.renter, host: c.host, team: 'STOR.IST' };
  return (
    <li className={row}>
      <p>
        <span className="font-semibold">{HOST_CLAIM_KIND[c.kind]}</span>
        {', says '}
        {names[c.opened_by]}
        <span className="block text-sm text-muted">
          {practiceWord(c.practice)}
          <Link href={`/admin/customers/${c.renter_id}`} className="underline">
            {c.renter}
          </Link>{' '}
          stores with{' '}
          {link && c.application_id ? (
            <Link href={`/admin/hosts/${c.application_id}`} className="underline">
              {c.host}
            </Link>
          ) : (
            c.host
          )}
          . {when(c.opened_at)}
        </span>
      </p>
      {c.asks_cents !== null && (
        <p>
          Asks for {formatCents(c.asks_cents)}. The other one does not see that, and no money moves.
        </p>
      )}
      {c.items.length > 0 && (
        <ul className="flex flex-wrap gap-4">
          {c.items.map((i) => (
            <li key={i.id} className="w-32">
              {i.photo && things[i.photo] && (
                // eslint-disable-next-line @next/next/no-img-element -- signed, short-lived URLs
                <img src={things[i.photo]} alt="" className="size-32 rounded-lg object-cover" />
              )}
              <Link href={`/admin/inventory/${i.id}`} className="text-sm underline">
                {i.title}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {c.visits.length > 0 && (
        <details>
          <summary className="min-h-11 cursor-pointer py-2 font-semibold">
            What both confirmed before
          </summary>
          <ul className="flex flex-col gap-2 text-sm">
            {c.visits.map((v) => (
              <li key={`${v.kind} ${v.at}`}>
                {v.kind === 'in' ? 'Brought' : 'Collected'}
                {v.at && ` ${when(v.at)}`}: {v.items.join(', ') || 'nothing'}.{' '}
                {v.seals.map((s) => `${sealLine(v.kind, s)} `)}
                {v.problem && `First they said: ${v.problem}`}
              </li>
            ))}
          </ul>
        </details>
      )}
      <ul className="flex flex-col gap-3">
        {c.notes.map((n) => (
          <li key={n.id}>
            <span className="text-sm text-muted">
              {names[n.side]}, {when(n.at)}
            </span>
            <span className="block break-words whitespace-pre-line">{n.words}</span>
            <HostPhotoRow paths={n.photos} urls={urls} />
          </li>
        ))}
      </ul>
      {c.status === 'open' ? (
        <>
          <TeamNoteForm key={c.notes.length} claim={c.id} />
          <CloseClaimForm id={c.id} />
        </>
      ) : (
        <p>
          <span className="font-semibold">
            {c.outcome ? HOST_CLAIM_OUTCOME[c.outcome] : 'Taken back'}
          </span>
          {c.closed_at && `, ${when(c.closed_at)}`}
          {c.closing_words && `. ${c.closing_words}`}
        </p>
      )}
    </li>
  );
}

function Report({ r }: { r: AdminHostReport }) {
  return (
    <li className={row}>
      <p>
        <Link href={`/admin/customers/${r.reporter_id}`} className="font-semibold underline">
          {r.reporter}
        </Link>{' '}
        about{' '}
        <Link href={`/admin/customers/${r.about_id}`} className="font-semibold underline">
          {r.about}
        </Link>
        <span className="block text-sm text-muted">
          {when(r.at)}
          {r.blocked && `. ${r.reporter} blocked them`}
        </span>
        <span className="block break-words whitespace-pre-line">{r.words}</span>
      </p>
      {r.closed_at ? <p>Done: {r.closing_words}</p> : <CloseReportForm id={r.id} />}
    </li>
  );
}

function MoveOut({ m, link, places }: { m: AdminMoveOut; link: boolean; places: PlaceRow[] }) {
  const left = m.people.flatMap((p) => p.left).length;
  return (
    <li className={row}>
      <p>
        <Who
          id={m.application_id}
          name={link ? m.host : m.ended_at ? 'Over' : 'Going on'}
          link={link}
        />
        <span className="block">
          {practiceWord(m.practice)}
          {m.reason}. {leavingLine(m.collect_by)}
        </span>
        <span className="block text-sm text-muted">
          Started {when(m.started_at)}
          {m.ended_at && `, ${m.called_off ? 'called off' : 'everything out'} ${when(m.ended_at)}`}
        </span>
      </p>
      {m.people.map((p) => (
        <div key={p.stay_id} className="flex flex-col gap-2 rounded-lg border border-line p-3">
          <p>
            <Link href={`/admin/customers/${p.renter_id}`} className="font-semibold underline">
              {p.renter}
            </Link>
            {p.phone && `, ${p.phone}`}
            {!m.ended_at && p.left.length > 0 && (
              <span className="block text-sm">
                {p.asked_us_at
                  ? 'Cannot come. We collect it.'
                  : p.visit_at
                    ? `Collects ${when(p.visit_at)}.`
                    : 'Has not booked a time to collect yet.'}
              </span>
            )}
          </p>
          {p.fetched.map((f) => (
            <p key={`${f.name} ${f.at}`}>
              ✓ {f.name}
              {f.to && `, to ${f.to}`}
              {f.seal_whole !== null &&
                `, seal ${f.seal ?? ''} ${f.seal_whole ? 'whole' : 'not whole'}`}
              {f.words && `. ${f.words}`}
            </p>
          ))}
          {p.left.map((l) => (
            <div key={l.id} className="flex flex-col gap-2">
              <p>
                ○ {l.name}
                {l.bin && `, ${l.things} ${l.things === 1 ? 'thing' : 'things'}`}
                {l.seal && `, seal ${l.seal}`}
              </p>
              <FetchForm moveOut={m.id} piece={l} places={places} practice={m.practice} />
            </div>
          ))}
          {!m.ended_at && p.left.length === 0 && (
            <p className="text-sm text-muted">Nothing of theirs is there any more.</p>
          )}
        </div>
      ))}
      {!m.ended_at && <EndMoveOutForm id={m.id} done={left === 0} />}
    </li>
  );
}
