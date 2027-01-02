'use client';
import {
  accessLine,
  otherTeamLine,
  shareBackWords,
  teamKey,
  type Space,
  type Team,
  type TeamAccess,
  type TeamMember,
} from '@storage/api';
import Link from 'next/link';
import { startTransition, useState, useTransition, type ReactNode } from 'react';
import { danger, Field, plain, primary } from '@/components/action-form';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { AccessFields } from './access-fields';
import { answer, changeAccess, invite, remove, saveTeamName, shareMine } from './actions';

const card = 'flex flex-col gap-3 rounded-xl border border-line bg-white p-4';
const LOOK: TeamAccess = { role: 'view', spaceIds: null };

/** Runs a change. When it worked, `onDone` gets the message, as what was changed may be gone. */
function useChange(onDone: (result: ActionResult) => void) {
  const [busy, start] = useTransition();
  const [error, setError] = useState<ActionResult>(null);
  const run = (action: () => Promise<ActionResult>) => {
    setError(null);
    onDone(null);
    start(async () => {
      const result = await action();
      // In a transition of its own, so that it shows together with the changed page, not before it.
      startTransition(() => (result?.ok ? onDone(result) : setError(result)));
    });
  };
  return { busy, error, setError, run };
}

/** What the team is called, in lists and in the invitation. */
export function TeamName({ name }: { name: string | null }) {
  const [typed, setTyped] = useState<string>();
  const { busy, error, setError, run } = useChange((done) => done && setTyped(undefined));
  if (typed === undefined)
    return (
      <div className={`mt-6 ${card}`}>
        <div>
          <p className="text-sm text-muted">Name of the team</p>
          <p className="font-semibold [overflow-wrap:anywhere]">{name ?? 'No name yet'}</p>
        </div>
        <button
          type="button"
          onClick={() => setTyped(name ?? '')}
          className={`self-start ${plain}`}
        >
          {name ? 'Change the name' : 'Give it a name'}
        </button>
      </div>
    );
  return (
    <form
      noValidate
      aria-label="Name of the team"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => saveTeamName(typed));
      }}
      className={`mt-6 ${card}`}
    >
      <Field
        label="Name of the team"
        value={typed}
        maxLength={40}
        autoComplete="off"
        onChange={(e) => setTyped(e.target.value)}
      />
      <p className="text-sm text-muted">Such as The Millers, or the name of your company.</p>
      <FormMessage state={error} />
      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={busy} className={primary}>
          Save the name
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setError(null);
            setTyped(undefined);
          }}
          className={plain}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

/** The people on their team, and inviting another. */
export function MyTeam({
  members,
  spaces,
  shares,
}: {
  members: TeamMember[];
  spaces: Space[];
  /** Something belongs to the team. */
  shares: boolean;
}) {
  const [inviting, setInviting] = useState(false);
  const [result, setResult] = useState<ActionResult>(null);
  return (
    <div className="mt-6 flex flex-col gap-3">
      {members.length > 0 && (
        <ul aria-label="People on my team" className="flex flex-col gap-3">
          {members.map((m) => (
            <Member key={m.id} member={m} spaces={spaces} onDone={setResult} />
          ))}
        </ul>
      )}
      <FormMessage state={result} />
      {inviting ? (
        <Invite
          spaces={spaces}
          shares={shares}
          onDone={(done) => {
            setResult(done);
            if (done) setInviting(false);
          }}
          onCancel={() => setInviting(false)}
        />
      ) : (
        <button
          type="button"
          onClick={() => {
            setResult(null);
            setInviting(true);
          }}
          className={`self-start ${primary}`}
        >
          {members.length === 0 ? 'Invite someone' : 'Invite someone else'}
        </button>
      )}
    </div>
  );
}

function Invite({
  spaces,
  shares,
  onDone,
  onCancel,
}: {
  spaces: Space[];
  shares: boolean;
  onDone: (result: ActionResult) => void;
  onCancel: () => void;
}) {
  const [email, setEmail] = useState('');
  // When something belongs to the team, that is what they get to begin with.
  const [access, setAccess] = useState<TeamAccess>({ ...LOOK, spaceIds: shares ? [] : null });
  const { busy, error, run } = useChange(onDone);
  return (
    <form
      noValidate
      aria-label="Invite someone"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => invite({ email, ...access }));
      }}
      className={card}
    >
      <Field
        label="Their email"
        type="email"
        autoComplete="off"
        maxLength={254}
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <AccessFields value={access} spaces={spaces} onChange={setAccess} />
      <p className="text-sm text-muted">
        They sign in with this email, here or in the app, and say yes. Until then they see nothing.
      </p>
      <FormMessage state={error} />
      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={busy} className={primary}>
          Send the invitation
        </button>
        <button type="button" disabled={busy} onClick={onCancel} className={plain}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function Member({
  member,
  spaces,
  onDone,
}: {
  member: TeamMember;
  spaces: Space[];
  onDone: (result: ActionResult) => void;
}) {
  const [open, setOpen] = useState<'change' | 'remove'>();
  const [access, setAccess] = useState(LOOK);
  const { busy, error, setError, run } = useChange((done) => {
    onDone(done);
    if (done) setOpen(undefined);
  });
  const { id, joined } = member;
  const name = member.name?.trim() || member.email;

  function start(what: 'change' | 'remove') {
    onDone(null);
    setError(null);
    setAccess({
      role: member.role,
      // A place that is empty now is not in the list, so saving takes it off.
      spaceIds: member.everything
        ? null
        : member.space_ids.filter((s) => spaces.some((space) => space.id === s)),
    });
    setOpen(what);
  }
  const cancel = () => {
    setError(null);
    setOpen(undefined);
  };

  return (
    <li className={card}>
      <div className="[overflow-wrap:anywhere]">
        <p className="font-semibold">{name}</p>
        {name !== member.email && <p className="text-sm text-muted">{member.email}</p>}
        <p className="text-sm text-muted">{accessLine(member, spaces)}</p>
        {!joined && <p className="text-sm font-semibold">Waiting for them to say yes</p>}
      </div>
      {open === 'change' && (
        <form
          aria-label={`What ${name} can do`}
          onSubmit={(e) => {
            e.preventDefault();
            run(() => changeAccess({ id, ...access }, name));
          }}
          className="flex flex-col gap-3"
        >
          <AccessFields value={access} spaces={spaces} onChange={setAccess} />
          <FormMessage state={error} />
          <div className="flex flex-wrap gap-3">
            <button type="submit" disabled={busy} className={primary}>
              Save
            </button>
            <button type="button" disabled={busy} onClick={cancel} className={plain}>
              Cancel
            </button>
          </div>
        </form>
      )}
      {open === 'remove' && (
        <Sure
          question={joined ? `Take ${name} off your team?` : `Take back the invitation to ${name}?`}
          detail={joined ? 'They stop seeing your things right away.' : undefined}
          yes={joined ? 'Yes, take them off' : 'Yes, take it back'}
          no="Keep it as it is"
          busy={busy}
          error={error}
          onYes={() =>
            run(() =>
              remove(
                id,
                joined ? `${name} is off your team.` : `The invitation to ${name} is taken back.`,
              ),
            )
          }
          onNo={cancel}
        />
      )}
      {!open && (
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={() => start('change')} className={plain}>
            Change what they can do<span className="sr-only"> ({name})</span>
          </button>
          <button type="button" onClick={() => start('remove')} className={plain}>
            {joined ? 'Take off the team' : 'Take back the invitation'}
            <span className="sr-only"> ({name})</span>
          </button>
        </div>
      )}
    </li>
  );
}

/** The teams of others: invitations to answer first, then those they are on. */
export function OtherTeams({
  teams,
  sharedBack,
}: {
  teams: Team[];
  /** The teams whose holder sees everything of theirs too, by id. */
  sharedBack: string[];
}) {
  const [result, setResult] = useState<ActionResult>(null);
  const joined = teams.filter((t) => t.joined);
  return (
    <>
      <div className="mt-6 flex flex-col gap-3 empty:hidden">
        {teams
          .filter((t) => !t.joined)
          .map((t) => (
            <Invitation key={t.id} team={t} onDone={setResult} />
          ))}
        <FormMessage state={result} />
      </div>
      {joined.length > 0 && (
        <section aria-labelledby="other-teams" className="mt-6 flex flex-col gap-3">
          <h2 id="other-teams" className="font-display text-xl font-bold">
            Teams I am on
          </h2>
          <ul className="flex flex-col gap-3">
            {joined.map((t) => (
              <OtherTeam
                key={t.id}
                team={t}
                sharedBack={sharedBack.includes(t.id)}
                onDone={setResult}
              />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function Invitation({ team, onDone }: { team: Team; onDone: (result: ActionResult) => void }) {
  const { id, owner_name: owner } = team;
  const { busy, error, run } = useChange(onDone);
  const name = team.team_name;
  const what = team.everything
    ? 'their things'
    : team.own
      ? 'some of their things'
      : 'what the team shares';
  return (
    <section
      aria-label={`Invitation from ${owner}`}
      className="flex flex-col gap-3 rounded-xl border border-green bg-green-tint p-4"
    >
      <h2 className="font-semibold [overflow-wrap:anywhere]">
        {owner} invited you to {name ?? 'their team'}
      </h2>
      <p>
        {team.role === 'manage'
          ? `You can see and manage ${what}.`
          : `You can see ${what}, not change them.`}{' '}
        You pay nothing for them, and your own things stay private.
      </p>
      <FormMessage state={error} />
      <div className="flex flex-wrap gap-3">
        {[true, false].map((accept) => (
          <button
            key={String(accept)}
            type="button"
            disabled={busy}
            onClick={() => run(() => answer({ id, accept }, name ?? `the team of ${owner}`))}
            className={accept ? primary : plain}
          >
            {accept ? (name ? `Join ${name}` : 'Join their team') : 'No thanks'}
          </button>
        ))}
      </div>
    </section>
  );
}

function OtherTeam({
  team,
  sharedBack,
  onDone,
}: {
  team: Team;
  sharedBack: boolean;
  onDone: (result: ActionResult) => void;
}) {
  const { id, owner_id, owner_name: owner } = team;
  const name = team.team_name ?? `the team of ${owner}`;
  const words = shareBackWords(team);
  const [asking, setAsking] = useState<'leave' | 'share'>();
  const { busy, error, setError, run } = useChange((done) => {
    onDone(done);
    if (done) setAsking(undefined);
  });
  const cancel = () => {
    setError(null);
    setAsking(undefined);
  };
  return (
    <li className={card}>
      <div className="[overflow-wrap:anywhere]">
        <p className="font-semibold">{team.team_name ?? owner}</p>
        {team.team_name && <p className="text-sm text-muted">Team of {owner}</p>}
        <p className="text-sm text-muted">{otherTeamLine(team)}</p>
        {sharedBack && <p className="text-sm text-muted">{words.shared}</p>}
      </div>
      {asking === 'share' && (
        <div role="group" aria-label={words.question} className="flex flex-col gap-3">
          <p role="status">
            <strong>{words.question}</strong> {words.detail}
          </p>
          <FormMessage state={error} />
          <div className="flex flex-wrap gap-3">
            {(['view', 'manage'] as const).map((role) => (
              <button
                key={role}
                type="button"
                disabled={busy}
                onClick={() => run(() => shareMine({ id, role }, words.done))}
                className={role === 'view' ? primary : plain}
              >
                {role === 'view' ? words.look : words.manage}
              </button>
            ))}
            <button type="button" disabled={busy} onClick={cancel} className={plain}>
              Keep them private
            </button>
          </div>
        </div>
      )}
      {asking === 'leave' && (
        <Sure
          question={`Leave ${name}?`}
          detail={`You stop seeing what the team has, and what you added stays there. They can invite you again.${sharedBack ? ` ${words.leaving}` : ''}`}
          yes="Yes, leave"
          no="Stay"
          busy={busy}
          error={error}
          onYes={() => run(() => remove(id, `You left ${name}.`))}
          onNo={cancel}
        />
      )}
      {!asking && (
        <div className="flex flex-wrap gap-3">
          <Link
            href={`/stuff?whose=${teamKey(owner_id)}&whose=${owner_id}`}
            className={`flex items-center ${plain}`}
          >
            See their things<span className="sr-only"> ({owner})</span>
          </Link>
          {!sharedBack && (
            <button type="button" onClick={() => setAsking('share')} className={plain}>
              {words.start}
            </button>
          )}
          <button type="button" onClick={() => setAsking('leave')} className={plain}>
            Leave this team<span className="sr-only"> ({owner})</span>
          </button>
        </div>
      )}
    </li>
  );
}

function Sure({
  question,
  detail,
  yes,
  no,
  busy,
  error,
  onYes,
  onNo,
}: {
  question: ReactNode;
  detail?: string;
  yes: string;
  no: string;
  busy: boolean;
  error: ActionResult;
  onYes: () => void;
  onNo: () => void;
}) {
  return (
    <div role="group" aria-label="Are you sure?" className="flex flex-col gap-3">
      <p role="status">
        <strong>{question}</strong> {detail}
      </p>
      <FormMessage state={error} />
      <div className="flex flex-wrap gap-3">
        <button type="button" disabled={busy} onClick={onYes} className={danger}>
          {yes}
        </button>
        <button type="button" disabled={busy} onClick={onNo} className={plain}>
          {no}
        </button>
      </div>
    </div>
  );
}
