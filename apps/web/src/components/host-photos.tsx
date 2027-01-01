'use client';
import { HOST_PHOTOS_MAX } from '@storage/api';
import { useState } from 'react';
import { control } from '@/components/button-styles';
import { FormMessage } from '@/components/form-message';
import { errorMessage } from '@/lib/errors';
import { uploadHostPhoto } from '@/lib/photos';

/** Photos that a host, or someone who stores, adds to what they send. Each goes along as "photo". */
export function HostPhotos({ me, hint, alt }: { me: string; hint: string; alt: string }) {
  const [photos, setPhotos] = useState<{ path: string; url: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  async function add(files: File[]) {
    setBusy(true);
    setProblem(undefined);
    try {
      for (const file of files.slice(0, HOST_PHOTOS_MAX - photos.length)) {
        const path = await uploadHostPhoto(me, file);
        setPhotos((was) => [...was, { path, url: URL.createObjectURL(file) }]);
      }
    } catch (e) {
      setProblem(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {photos.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {photos.map((p, i) => (
            <li key={p.path}>
              <input type="hidden" name="photo" value={p.path} />
              {/* eslint-disable-next-line @next/next/no-img-element -- it is on this computer */}
              <img
                src={p.url}
                alt={`Photo ${i + 1} ${alt}`}
                className="size-24 rounded-lg object-cover"
              />
            </li>
          ))}
        </ul>
      )}
      {photos.length < HOST_PHOTOS_MAX && (
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Photos
          <span className="font-normal text-muted">{busy ? 'Adding…' : hint}</span>
          <input
            type="file"
            accept="image/*"
            multiple
            disabled={busy}
            onChange={(e) => {
              void add([...(e.target.files ?? [])]);
              e.target.value = '';
            }}
            className={`${control} py-2`}
          />
        </label>
      )}
      {problem && <FormMessage state={{ ok: false, message: problem }} />}
    </>
  );
}
