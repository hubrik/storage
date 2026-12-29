// At the door, one thing at a time: (name it, if it was not listed), scan its new label, take a photo.
import { SIZE_LABELS, type SizeCategory } from '@storage/core';
import { radii, touch } from '@storage/ui';
import * as Crypto from 'expo-crypto';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PhotoStep } from '@/components/photo-step';
import { Body, Button, ErrorText, Field, Heading } from '@/components/primitives';
import { Scanner } from '@/components/scanner';
import { checkLabel } from '@/lib/check-label';
import { useFeedback } from '@/lib/feedback';
import { useQueue } from '@/lib/queue';
import { rememberDoorScan } from '@/lib/stops';
import { useColors } from '@/lib/theme';

const SIZES: SizeCategory[] = ['small', 'medium', 'large', 'oversized'];

export default function LabelThing() {
  const colors = useColors();
  const params = useLocalSearchParams<{
    pickupId: string;
    itemId?: string;
    title?: string;
    isNew?: string;
    /** Set when it came from a photo list: its name and size are already checked. */
    size?: SizeCategory;
    brand?: string;
    model?: string;
    /** In cents. */
    estimate?: string;
    replacement?: string;
    /** Its category, and the kind within it. */
    category?: string;
    sort?: string;
  }>();
  const isNew = params.isNew === '1';
  const [itemId] = useState(() => params.itemId ?? Crypto.randomUUID());
  const [title, setTitle] = useState(params.title ?? '');
  const [size, setSize] = useState<SizeCategory | undefined>(params.size);
  const [step, setStep] = useState<'details' | 'scan' | 'photo'>(
    isNew && !(params.title && params.size) ? 'details' : 'scan',
  );
  const [code, setCode] = useState<string>();
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string>();
  const queue = useQueue();
  const feedback = useFeedback();

  // A label that is already on something is refused here, while the driver can still swap it. With
  // no signal the scan counts, and the stop shows it if the server refuses it later.
  async function onLabel(scanned: string) {
    setError(undefined);
    setChecking(true);
    const label = await checkLabel(scanned);
    setChecking(false);
    if (label && (!label.found || label.retired || (label.bound && label.item_id !== itemId))) {
      feedback.error();
      setError(
        label.found
          ? `That label is already ${label.location_name ? `on ${label.location_name}` : 'used'}. Put a blank label on this thing and scan that.`
          : 'Not a STOR.IST label.',
      );
      return;
    }
    feedback.ok();
    setCode(scanned);
    setStep('photo');
  }

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView
        contentContainerStyle={{ padding: 20, gap: 14, flexGrow: 1 }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        <Heading>{title || 'New thing'}</Heading>

        {step === 'details' && (
          <>
            <Field label="What is it?" value={title} onChangeText={setTitle} autoFocus />
            <View
              style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}
              accessibilityRole="radiogroup"
            >
              {SIZES.map((s) => (
                <Pressable
                  key={s}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: size === s }}
                  onPress={() => setSize(s)}
                  style={{
                    minHeight: touch.staff,
                    minWidth: 140,
                    flexGrow: 1,
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderRadius: radii.md,
                    borderWidth: 2,
                    borderColor: size === s ? colors.ink : colors.borderStrong,
                    backgroundColor: size === s ? colors.ink : colors.white,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 18,
                      fontWeight: '700',
                      color: size === s ? colors.white : colors.ink,
                    }}
                  >
                    {SIZE_LABELS[s]}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Button
              label={title.trim() && size ? 'Next: scan its label' : 'Name and size first'}
              variant="go"
              onPress={() => {
                if (title.trim() && size) setStep('scan');
              }}
            />
          </>
        )}

        {step === 'scan' && (
          <>
            <Body>Put a blank label on it, then scan the label.</Body>
            {error && <ErrorText>{error}</ErrorText>}
            <Scanner
              prompt="Scan its new label"
              paused={checking}
              onScan={(scanned) => void onLabel(scanned)}
            />
          </>
        )}

        {step === 'photo' && code && (
          <>
            <Body>Label {code}. Now a photo of it, label showing.</Body>
            <PhotoStep
              label="Take photo"
              onPhoto={(photo) => {
                const scan = {
                  kind: 'door_scan' as const,
                  pickupId: params.pickupId,
                  itemId,
                  labelCode: code,
                  ...(params.brand ? { brand: params.brand } : {}),
                  ...(params.model ? { model: params.model } : {}),
                  ...(params.estimate && (!isNew || title.trim() === params.title)
                    ? { estimate: Number(params.estimate) }
                    : {}),
                  ...(params.replacement && (!isNew || title.trim() === params.title)
                    ? { replacement: Number(params.replacement) }
                    : {}),
                  ...(params.category && (!isNew || title.trim() === params.title)
                    ? { sorted: { category: params.category, kind: params.sort ?? null } }
                    : {}),
                  ...(isNew ? { title: title.trim(), size } : {}),
                };
                // This replaces a scan of the same thing that was refused, and its photo.
                for (const e of queue.entries)
                  if (
                    e.failed &&
                    (e.op.kind === 'door_scan' || e.op.kind === 'photo') &&
                    e.op.itemId === itemId
                  )
                    queue.discard(e.id);
                queue.add(scan);
                void rememberDoorScan(scan);
                queue.add({
                  kind: 'photo',
                  photoId: photo.id,
                  itemId,
                  uri: photo.uri,
                  photoKind: 'door_verification',
                });
                feedback.done();
                router.back();
              }}
            />
          </>
        )}

        <Button label="Cancel" variant="secondary" onPress={() => router.back()} />
      </ScrollView>
    </SafeAreaView>
  );
}
