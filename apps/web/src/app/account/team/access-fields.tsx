import { spaceName, type Space, type TeamAccess } from '@storage/api';

/** What someone on the team may do, and with which of the things. */
export function AccessFields({
  value,
  spaces,
  onChange,
}: {
  value: TeamAccess;
  spaces: Space[];
  onChange: (access: TeamAccess) => void;
}) {
  const { role, spaceIds } = value;
  return (
    <>
      <Group legend="What can they do?">
        <Choice
          name="role"
          checked={role === 'view'}
          label="Look"
          detail="See the things, their photos and prices."
          onChange={() => onChange({ ...value, role: 'view' })}
        />
        <Choice
          name="role"
          checked={role === 'manage'}
          label="Manage"
          detail={
            spaceIds
              ? 'Also change details, sell things and bring them home.'
              : 'Also change details, sell things, bring them home and book pickups.'
          }
          onChange={() => onChange({ ...value, role: 'manage' })}
        />
      </Group>
      <Group legend="Which things?">
        <Choice
          name="things"
          checked={!spaceIds}
          label="Everything"
          detail="Also what you store later."
          onChange={() => onChange({ ...value, spaceIds: null })}
        />
        {(spaces.length > 0 || spaceIds) && (
          <Choice
            name="things"
            checked={!!spaceIds}
            label="Only some places"
            detail="You pick the bins and spots."
            onChange={() => onChange({ ...value, spaceIds: spaceIds ?? [] })}
          />
        )}
      </Group>
      {spaceIds && (
        <Group legend="Places">
          {spaces.map((s) => {
            const on = spaceIds.includes(s.id);
            return (
              <Choice
                key={s.id}
                checked={on}
                label={spaceName(s)}
                detail={`${s.things} ${s.things === 1 ? 'thing' : 'things'}`}
                onChange={() =>
                  onChange({
                    ...value,
                    spaceIds: on ? spaceIds.filter((id) => id !== s.id) : [...spaceIds, s.id],
                  })
                }
              />
            );
          })}
        </Group>
      )}
    </>
  );
}

function Group({ legend, children }: { legend: string; children: React.ReactNode }) {
  return (
    <fieldset>
      <legend className="text-sm font-semibold">{legend}</legend>
      <div className="mt-2 flex flex-col gap-2">{children}</div>
    </fieldset>
  );
}

/** One of a group when it has a name, otherwise a tick box. */
function Choice({
  name,
  checked,
  label,
  detail,
  onChange,
}: {
  name?: string;
  checked: boolean;
  label: string;
  detail: string;
  onChange: () => void;
}) {
  return (
    <label className="flex min-h-14 cursor-pointer items-center gap-3 rounded-lg border border-line-strong px-3 py-2 has-checked:border-green has-checked:bg-green-tint">
      <input
        type={name ? 'radio' : 'checkbox'}
        name={name}
        checked={checked}
        onChange={onChange}
        className="size-5 shrink-0"
      />
      <span>
        <span className="block font-semibold">{label}</span>
        <span className="block text-sm text-muted">{detail}</span>
      </span>
    </label>
  );
}
