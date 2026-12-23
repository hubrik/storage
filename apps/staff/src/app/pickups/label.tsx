// At the door, one thing at a time: (name it, if it was not listed), scan its new label, take a photo.
import { SIZE_LABELS, type SizeCategory } from '@storage/core';
import { colors, radii, touch } from '@storage/ui';
import * as Crypto from 'expo-crypto';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PhotoStep } from '@/components/photo-step';
import { Body, Button, Field, Heading } from '@/components/primitives';
import { Scanner } from '@/components/scanner';
import { useFeedback } from '@/lib/feedback';
import { useQueue } from '@/lib/queue';
import { rememberDoorScan } from '@/lib/stops';

const SIZES: SizeCategory[] = ['small', 'medium', 'large', 'oversized'];

export default function LabelThing() {
  const params = useLocalSearchParams<{
    pickupId: string;
    itemId?: string;
    title?: string;
    isNew?: string;
    /** Set when it came from a photo list: its name and size are already checked. */
    size?: SizeCategory;
  }>();
  const isNew = params.isNew === '1';
  const [itemId] = useState(() => params.itemId ?? Crypto.randomUUID());
  const [title, setTitle] = useState(params.title ?? '');
  const [size, setSize] = useState<SizeCategory | undefined>(params.size);
  const [step, setStep] = useState<'details' | 'scan' | 'photo'>(
    isNew && !(params.title && params.size) ? 'details' : 'scan',
  );
  const [code, setCode] = useState<string>();
  const queue = useQueue();
  const feedback = useFeedback();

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
            <Body>Put a new label on it, then scan the label.</Body>
            <Scanner
              prompt="Scan its new label"
              onScan={(scanned) => {
                feedback.ok();
                setCode(scanned);
                setStep('photo');
              }}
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
                  ...(isNew ? { title: title.trim(), size } : {}),
                };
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
