import { spaceName, type Space, type TeamAccess } from '@storage/api';
import { useState } from 'react';
import { Choice } from '@/components/choice';

/** What someone on the team may do, and with which of the things. */
export function AccessFields({
  value,
  spaces,
  onChange,
}: {
  value: TeamAccess;
  /** Their own places with something in them. */
  spaces: Space[];
  onChange: (access: TeamAccess) => void;
}) {
  const { role, spaceIds } = value;
  const [picking, setPicking] = useState(!!spaceIds && spaceIds.length > 0);

  function which(ids: string[] | null, pick = false) {
    setPicking(pick);
    onChange({ ...value, spaceIds: ids });
  }

  return (
    <>
      <Group legend="What can they do?">
        <Choice
          type="radio"
          name="role"
          checked={role === 'view'}
          label="Look"
          detail="See the things, their photos and prices."
          onChange={() => onChange({ ...value, role: 'view' })}
        />
        <Choice
          type="radio"
          name="role"
          checked={role === 'manage'}
          label="Manage"
          detail={
            spaceIds
              ? 'Also add and change things, sell them and bring them home.'
              : 'Also add and change things, sell them, bring them home and book pickups.'
          }
          onChange={() => onChange({ ...value, role: 'manage' })}
        />
      </Group>
      <Group legend="Which things?">
        <Choice
          type="radio"
          name="things"
          checked={!!spaceIds && !picking}
          label="Shared spaces only"
          detail="What belongs to the team. Your own things stay private."
          onChange={() => which([])}
        />
        {(spaces.length > 0 || picking) && (
          <Choice
            type="radio"
            name="things"
            checked={!!spaceIds && picking}
            label="Shared spaces and some of mine"
            detail="You pick which of your own bins and places."
            onChange={() => which(spaceIds ?? [], true)}
          />
        )}
        <Choice
          type="radio"
          name="things"
          checked={!spaceIds}
          label="Everything"
          detail="Also all that is yours, and what you add later."
          onChange={() => which(null)}
        />
      </Group>
      {spaceIds && picking && (
        <Group legend="Places">
          {spaces.map((s) => {
            const on = spaceIds.includes(s.id);
            return (
              <Choice
                key={s.id}
                type="checkbox"
                checked={on}
                label={spaceName(s)}
                detail={`${s.things} ${s.things === 1 ? 'thing' : 'things'}`}
                onChange={() =>
                  which(on ? spaceIds.filter((id) => id !== s.id) : [...spaceIds, s.id], true)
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
