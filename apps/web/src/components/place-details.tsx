'use client';
// The picture and the size of a place, in the back office and on My places.
import { removePlacePhoto } from '@storage/api';
import {
  placeSizeText,
  sizeFields,
  sizeUnit,
  UNIT_WORD,
  type MapKind,
  type PlaceSize,
} from '@storage/core';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ActionForm, Field, plain } from '@/components/action-form';
import { PhotoButton } from '@/components/add-photo';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { Gallery } from '@/components/gallery';
import { errorMessage } from '@/lib/errors';
import { uploadPlacePhoto } from '@/lib/photos';
import { createClient } from '@/lib/supabase/client';

type Props = {
  id: string;
  kind: MapKind;
  name: string;
  size: PlaceSize;
  hasPhoto: boolean;
  /** A link to its picture. Missing when it has none, or it could not be made. */
  photo?: string;
  canChange: boolean;
  saveSize: (prev: ActionResult, form: FormData) => Promise<ActionResult>;
};

export function PlaceDetails({
  id,
  kind,
  name,
  size,
  hasPhoto,
  photo,
  canChange,
  saveSize,
}: Props) {
  const text = placeSizeText(kind, size);
  if (!canChange && !photo && !text) return null;
  const fields = sizeFields(kind, size);
  return (
    <section
      aria-labelledby="details"
      className="mt-6 grid gap-6 rounded-xl border border-line bg-white p-4 sm:grid-cols-2"
    >
      <h2 id="details" className="sr-only">
        Photo and size
      </h2>
      {(photo || canChange) && (
        <div>
          {photo ? (
            <Gallery photos={[photo]} small={[photo]} title={name} />
          ) : (
            <p className="text-muted">No photo of {name} yet.</p>
          )}
          {canChange && (
            <div className="flex flex-wrap items-start gap-x-3">
              <PhotoButton
                send={(file) => uploadPlacePhoto(id, file)}
                label={hasPhoto ? 'Change the photo' : 'Add a photo'}
                name={`Photo of ${name}`}
                done="Photo saved."
              />
              {hasPhoto && <RemovePhoto id={id} />}
            </div>
          )}
        </div>
      )}
      <div>
        <h3 className="font-display text-xl font-bold">Size</h3>
        <p>
          {text ?? <span className="text-muted">Not measured yet.</span>}
          {text && size.width !== null && (
            <span className="block text-sm text-muted">
              {size.height !== null ? 'Width × depth × height' : 'Width × depth'}
            </span>
          )}
        </p>
        {canChange && (
          <div className="mt-3">
            <ActionForm action={saveSize} submit="Save the size" buttonClass={plain}>
              <input type="hidden" name="id" value={id} />
              <input type="hidden" name="kind" value={kind} />
              <div className="grid grid-cols-3 gap-3 [&_input]:w-full">
                {(['width', 'depth', 'height'] as const).map((side) => (
                  <Field
                    key={`${side} ${fields[side]}`}
                    label={{ width: 'Width', depth: 'Depth', height: 'Height' }[side]}
                    name={side}
                    defaultValue={fields[side]}
                    inputMode="decimal"
                    maxLength={8}
                    autoComplete="off"
                  />
                ))}
              </div>
              <p className="text-sm text-muted">
                In {UNIT_WORD[sizeUnit(kind)]}. Leave out what you do not know.
              </p>
            </ActionForm>
          </div>
        )}
      </div>
    </section>
  );
}

function RemovePhoto({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<ActionResult>(null);
  async function remove() {
    setBusy(true);
    try {
      await removePlacePhoto(createClient(), id);
      router.refresh();
    } catch (e) {
      setState({ ok: false, message: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mt-3">
      <button type="button" disabled={busy} onClick={() => void remove()} className={plain}>
        {busy ? 'Removing…' : 'Remove the photo'}
      </button>
      <FormMessage state={state} />
    </div>
  );
}

/** Its picture in a list, small. */
export function PlaceThumb({ src }: { src: string | undefined }) {
  if (!src) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- signed, short-lived URLs
    <img src={src} alt="" loading="lazy" className="size-12 shrink-0 rounded-md object-cover" />
  );
}
