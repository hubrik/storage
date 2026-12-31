// Posting a thing on one site: the words and photos to take along, and saying that it is there.
import { galleryPhotos, OTHER_SITE, photoUrls, type MyItem, type SiteChoice } from '@storage/api';
import { priceText, priceToPost, wordsToPost, type Marketplace } from '@storage/core';
import { radii } from '@storage/ui';
import * as Clipboard from 'expo-clipboard';
import * as Linking from 'expo-linking';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { SectionTitle } from '@/components/back-screen';
import { Body, Button, Outcome } from '@/components/primitives';
import { SiteNameField } from '@/components/sell-myself';
import { type } from '@/lib/fonts';
import { plainError } from '@/lib/plain-error';
import { SAVED_IN, savePhotos } from '@/lib/save-photos';
import { supabase } from '@/lib/supabase';
import { tapped } from '@/lib/tap';
import { themedStyles } from '@/lib/theme';

/** Something to paste, with a button that copies it. */
function ToCopy({ what, text, show = text }: { what: string; text: string; show?: string }) {
  const styles = useStyles();
  const [copied, setCopied] = useState(false);
  return (
    <View style={styles.box}>
      <Text selectable style={styles.text}>
        {show}
      </Text>
      <Button
        label={copied ? `Copied the ${what}` : `Copy the ${what}`}
        icon={copied ? 'check' : undefined}
        variant="secondary"
        onPress={() => {
          tapped();
          void Clipboard.setStringAsync(text).then(() => setCopied(true));
        }}
      />
    </View>
  );
}

export function PostIt({
  item,
  site,
  onPosted,
}: {
  item: MyItem;
  site: Marketplace;
  onPosted: (site: SiteChoice) => Promise<void>;
}) {
  const [busy, setBusy] = useState<'photos' | 'posted'>();
  const [saved, setSaved] = useState<{ text: string; ok?: boolean }>();
  const [problem, setProblem] = useState<string>();
  const [name, setName] = useState('');
  const other = site.slug === OTHER_SITE;
  const words = wordsToPost(item, site);
  const price = priceToPost(item);
  const all = galleryPhotos(item);
  const photos = all.slice(0, site.photos_max ?? undefined);
  const some = photos.length === 1 ? 'the photo' : `${photos.length} photos`;

  async function save() {
    setBusy('photos');
    setSaved(undefined);
    try {
      const urls = await photoUrls(
        supabase,
        photos.map((p) => p.storage_path),
      );
      const found = photos.flatMap((p) => {
        const url = urls[p.storage_path];
        return url ? [{ id: p.id, url }] : [];
      });
      if (found.length < photos.length)
        throw new Error('Could not get the photos. Check your connection.');
      await savePhotos(found);
      setSaved({
        text: `${photos.length === 1 ? 'It is' : 'They are'} in ${SAVED_IN}.`,
        ok: true,
      });
    } catch (e) {
      setSaved({ text: plainError(e) });
    } finally {
      setBusy(undefined);
    }
  }

  async function posted() {
    setBusy('posted');
    setProblem(undefined);
    try {
      await onPosted({ marketplace: site.slug, siteName: other ? name.trim() : null });
    } catch (e) {
      setProblem(plainError(e));
      setBusy(undefined);
    }
  }

  return (
    <>
      {!!site.tip && <Body>{site.tip}</Body>}
      <SectionTitle>1. Copy the words</SectionTitle>
      <Body muted>
        {`Read them first, because your own notes are in them.${words.title === null ? ` ${site.name} has no title: it shows the first line.` : ''}`}
      </Body>
      {!!words.title && <ToCopy what="title" text={words.title} />}
      {!!words.description && <ToCopy what="description" text={words.description} />}
      {price !== null ? (
        <ToCopy
          what="price"
          text={priceText(price)}
          show={`$${priceText(price)}${item.list_price === null ? ', our estimate' : ''}`}
        />
      ) : (
        <Body muted>It has no price yet. You can add an asking price on its page.</Body>
      )}

      <SectionTitle>2. Save the photos</SectionTitle>
      {photos.length > 0 ? (
        <>
          {all.length > photos.length && (
            <Body
              muted
            >{`${site.name} takes ${photos.length} photos, so these are the first.`}</Body>
          )}
          <Button
            label={`Save ${some}`}
            variant="secondary"
            busy={busy === 'photos'}
            disabled={busy === 'posted'}
            onPress={() => void save()}
          />
          {saved && <Outcome text={saved.text} ok={saved.ok} />}
        </>
      ) : (
        <Body muted>It has no photos yet. Buyers want to see it, so add some on its page.</Body>
      )}

      <SectionTitle>{`3. Post it${other ? '' : ` on ${site.name}`}`}</SectionTitle>
      <Body muted>
        Paste the words, pick the photos and post it with your own account. You answer the buyers,
        and hand it over or mail it yourself.
      </Body>
      {site.post_url && (
        <Button
          label={`Open ${site.name}`}
          onPress={() => {
            if (site.post_url) void Linking.openURL(site.post_url);
          }}
        />
      )}
      {other && <SiteNameField value={name} onChange={setName} />}
      <Button
        label="I posted it"
        variant={other ? 'primary' : 'secondary'}
        busy={busy === 'posted'}
        disabled={busy === 'photos' || (other && !name.trim())}
        onPress={() => void posted()}
      />
      {problem && <Outcome text={problem} />}
    </>
  );
}

const useStyles = themedStyles((colors) => ({
  box: {
    gap: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    backgroundColor: colors.white,
  },
  text: { fontFamily: type.body, fontSize: 16, lineHeight: 23, color: colors.ink },
}));
