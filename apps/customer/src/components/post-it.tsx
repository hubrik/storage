// Posting a thing on other sites: the words and photos to take along, and saying where it is. eBay has a page
// of its own, and all the others share one.
import {
  galleryPhotos,
  OTHER_SITE,
  otherMarketplaces,
  photoUrls,
  type MyItem,
  type SiteChoice,
} from '@storage/api';
import {
  priceText,
  priceToPost,
  siteNotes,
  wordsForAnySite,
  wordsToPost,
  type Marketplace,
} from '@storage/core';
import { radii } from '@storage/ui';
import * as Clipboard from 'expo-clipboard';
import * as Linking from 'expo-linking';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { SectionTitle } from '@/components/back-screen';
import { LineIcon } from '@/components/line-icon';
import { Body, Button, Outcome } from '@/components/primitives';
import { SiteNameField } from '@/components/sell-myself';
import { type } from '@/lib/fonts';
import { plainError } from '@/lib/plain-error';
import { SAVED_IN, savePhotos } from '@/lib/save-photos';
import { supabase } from '@/lib/supabase';
import { tapped } from '@/lib/tap';
import { themedStyles, useColors } from '@/lib/theme';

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

function CopyWords({
  item,
  words,
}: {
  item: MyItem;
  words: { title: string | null; description: string };
}) {
  const price = priceToPost(item);
  return (
    <>
      <SectionTitle>1. Copy the words</SectionTitle>
      <Body muted>Read them first, because your own notes are in them.</Body>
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
    </>
  );
}

function SavePhotos({ item, site }: { item: MyItem; site?: Marketplace }) {
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<{ text: string; ok?: boolean }>();
  const all = galleryPhotos(item);
  const photos = all.slice(0, site?.photos_max ?? undefined);
  const some = photos.length === 1 ? 'the photo' : `${photos.length} photos`;

  async function save() {
    setBusy(true);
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
      setBusy(false);
    }
  }

  return (
    <>
      <SectionTitle>2. Save the photos</SectionTitle>
      {photos.length > 0 ? (
        <>
          {all.length > photos.length && (
            <Body
              muted
            >{`${site?.name} takes ${photos.length} photos, so these are the first.`}</Body>
          )}
          <Button
            label={`Save ${some}`}
            variant="secondary"
            busy={busy}
            onPress={() => void save()}
          />
          {saved && <Outcome text={saved.text} ok={saved.ok} />}
        </>
      ) : (
        <Body muted>It has no photos yet. Buyers want to see it, so add some on its page.</Body>
      )}
    </>
  );
}

const HOW =
  'Paste the words, pick the photos and post it with your own account. You answer the buyers, and hand it over or mail it yourself.';

/** On one site. */
export function PostIt({
  item,
  site,
  onPosted,
}: {
  item: MyItem;
  site: Marketplace;
  onPosted: (site: SiteChoice) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const url = site.post_url;
  return (
    <>
      {!!site.tip && <Body>{site.tip}</Body>}
      <CopyWords item={item} words={wordsToPost(item, site)} />
      <SavePhotos item={item} site={site} />
      <SectionTitle>{`3. Post it on ${site.name}`}</SectionTitle>
      <Body muted>{HOW}</Body>
      {url && <Button label={`Open ${site.name}`} onPress={() => void Linking.openURL(url)} />}
      <Button
        label="I posted it"
        variant="secondary"
        busy={busy}
        onPress={() => {
          setBusy(true);
          setProblem(undefined);
          onPosted({ marketplace: site.slug }).catch((e: unknown) => {
            setProblem(plainError(e));
            setBusy(false);
          });
        }}
      />
      {problem && <Outcome text={problem} />}
    </>
  );
}

/** On any of the other sites: the same words and photos for all of them, and then a button for each. */
export function PostAnywhere({
  item,
  sites,
  onPosted,
}: {
  item: MyItem;
  sites: Marketplace[];
  onPosted: (site: SiteChoice) => Promise<void>;
}) {
  const styles = useStyles();
  const [busy, setBusy] = useState<string>();
  const [problem, setProblem] = useState<{ at: string; text: string }>();
  const [name, setName] = useState('');
  const words = wordsForAnySite(item);
  const photos = galleryPhotos(item).length;

  async function posted(slug: string, siteName: string | null) {
    setBusy(slug);
    setProblem(undefined);
    try {
      await onPosted({ marketplace: slug, siteName });
      setName('');
    } catch (e) {
      setProblem({ at: slug, text: plainError(e) });
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <>
      <CopyWords item={item} words={words} />
      <SavePhotos item={item} />
      <SectionTitle>3. Post it</SectionTitle>
      <Body muted>{HOW}</Body>
      {otherMarketplaces(sites).map((site) => {
        const other = site.slug === OTHER_SITE;
        const posts = item.posts.filter((p) => p.marketplace === site.slug);
        const notes = siteNotes(site, words, photos);
        const url = site.post_url;
        return (
          <View key={site.slug} style={styles.box}>
            <View style={{ gap: 2 }}>
              <Text style={styles.name}>{site.name}</Text>
              <Text style={styles.detail}>
                {site.tip ?? 'Another site, a group or a yard sale.'}
              </Text>
            </View>
            {other && posts.map((p) => <Posted key={p.id} text={`Posted on ${p.site_name}`} />)}
            {!other && posts.length > 0 ? (
              <Posted text="You posted it here" />
            ) : (
              <>
                {!!notes && <Text style={styles.detail}>{notes}</Text>}
                {other && <SiteNameField value={name} onChange={setName} />}
                <View style={styles.buttons}>
                  {url && (
                    <View style={styles.button}>
                      <Button
                        label="Open"
                        spoken={`Open ${site.name}`}
                        onPress={() => void Linking.openURL(url)}
                      />
                    </View>
                  )}
                  <View style={styles.button}>
                    <Button
                      label="I posted it"
                      spoken={other ? undefined : `I posted it on ${site.name}`}
                      variant="secondary"
                      busy={busy === site.slug}
                      disabled={(!!busy && busy !== site.slug) || (other && !name.trim())}
                      onPress={() => void posted(site.slug, other ? name.trim() : null)}
                    />
                  </View>
                </View>
              </>
            )}
            {problem?.at === site.slug && <Outcome text={problem.text} />}
          </View>
        );
      })}
    </>
  );
}

function Posted({ text }: { text: string }) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <View accessibilityLiveRegion="polite" style={styles.posted}>
      <LineIcon name="check" size={20} color={colors.green} />
      <Text style={styles.postedText}>{text}</Text>
    </View>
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
  name: { fontFamily: type.semibold, fontSize: 16, lineHeight: 22, color: colors.ink },
  detail: { fontFamily: type.body, fontSize: 14, lineHeight: 20, color: colors.muted },
  buttons: { flexDirection: 'row', gap: 10 },
  button: { flex: 1 },
  posted: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  postedText: {
    flexShrink: 1,
    fontFamily: type.semibold,
    fontSize: 16,
    lineHeight: 22,
    color: colors.ink,
  },
  text: { fontFamily: type.body, fontSize: 16, lineHeight: 23, color: colors.ink },
}));
