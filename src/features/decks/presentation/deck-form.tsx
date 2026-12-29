import { useEffect, useRef, useState } from 'react';
import { router } from 'expo-router';
import { FeedbackNotice } from '@/shared/ui/feedback-notice';
import { Keyboard, TextInput, View } from 'react-native';

import type { CreateDeckInput } from '@/core/application/create-application';
import { application } from '@/core/composition/application';
import { supportedLanguageTag } from '@/core/domain/values';
import { AppError } from '@/core/errors/app-error';
import { haptics } from '@/core/composition/haptics';
import {
  validateDeckTitle,
  type Deck,
  type DeckTextAlignment,
  type TypographySize,
} from '@/features/decks/domain/deck';
import { stackScreenEdges } from '@/shared/navigation/safe-area';
import { useLocalization } from '@/shared/localization/localization-provider';
import { Button } from '@/shared/ui/button';
import { Chip } from '@/shared/ui/chip';
import { Input } from '@/shared/ui/input';
import { Screen } from '@/shared/ui/screen';
import { ScreenHeader } from '@/shared/ui/screen-header';
import { Text } from '@/shared/ui/text';

export function DeckForm({
  existing,
  onSubmit,
}: {
  existing?: Deck;
  onSubmit: (values: CreateDeckInput) => Promise<void>;
}) {
  const { t, direction } = useLocalization();
  const optionRowStyle = {
    direction: 'ltr',
    flexDirection: direction === 'rtl' ? 'row-reverse' : 'row',
  } as const;
  const [name, setName] = useState(existing?.name ?? '');
  const [description, setDescription] = useState(existing?.description ?? '');
  const [alignment, setAlignment] = useState<DeckTextAlignment>(existing?.textAlignment ?? 'ltr');
  const [size, setSize] = useState<TypographySize>(existing?.typographySize ?? 'medium');
  const [saving, setSaving] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const submitting = useRef(false);
  const mounted = useRef(true);
  const descriptionRef = useRef<TextInput>(null);
  const nameRef = useRef<TextInput>(null);

  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );

  async function save() {
    if (submitting.current) return;
    setNameError(null);
    setError(null);
    if (!name.trim()) {
      setNameError(t('form.deckNameRequired'));
      nameRef.current?.focus();
      void haptics.actionRejected();
      return;
    }
    let validName: string;
    try {
      validName = validateDeckTitle(name);
    } catch {
      setNameError(t('form.deckNameInvalid'));
      nameRef.current?.focus();
      void haptics.actionRejected();
      return;
    }
    submitting.current = true;
    Keyboard.dismiss();
    setSaving(true);
    try {
      await onSubmit({
        name: validName,
        description: description.trim(),
        language: existing?.language ?? supportedLanguageTag('en'),
        textAlignment: alignment,
        typographySize: size,
      });
    } catch (cause) {
      if (mounted.current) {
        setError(
          cause instanceof AppError && cause.code === 'free-tier-limit'
            ? t('guest.deckLimit')
            : t('form.deckSaveError'),
        );
      }
      void haptics.actionRejected();
    } finally {
      submitting.current = false;
      if (mounted.current) setSaving(false);
    }
  }

  return (
    <Screen scroll keyboardAware edges={stackScreenEdges}>
      <View className="gap-xl pb-3xl">
        <ScreenHeader
          title={existing ? t('form.editDeck', { name: existing.name }) : t('form.createDeck')}
          description={t('form.deckHint')}
        />
        {!existing ? (
          <Button
            label={t('transfer.import')}
            variant="secondary"
            disabled={saving}
            onPress={() => {
              Keyboard.dismiss();
              router.push('/settings/transfer');
            }}
          />
        ) : null}
        <View className="gap-md">
          <Input
            ref={nameRef}
            label={t('form.deckName')}
            value={name}
            onChangeText={(value) => {
              setName(value);
              setNameError(null);
            }}
            error={nameError ?? undefined}
            maxLength={121}
            returnKeyType="next"
            onSubmitEditing={() => descriptionRef.current?.focus()}
            autoFocus={!existing}
          />
          <Input
            ref={descriptionRef}
            label={t('form.description')}
            value={description}
            onChangeText={setDescription}
            multiline
            numberOfLines={3}
            maxLength={1000}
            placeholder={t('form.descriptionPlaceholder')}
          />
        </View>
        <View className="gap-sm">
          <Text variant="labelLarge">{t('form.alignment')}</Text>
          <View className="flex-row flex-wrap gap-sm" style={optionRowStyle}>
            {(['ltr', 'rtl', 'center'] as const).map((choice) => (
              <Chip
                key={choice}
                label={t(`form.alignment.${choice}`)}
                selected={alignment === choice}
                onPress={() => setAlignment(choice)}
              />
            ))}
          </View>
        </View>
        <View className="gap-sm">
          <Text variant="labelLarge">{t('form.size')}</Text>
          <View className="flex-row flex-wrap gap-sm" style={optionRowStyle}>
            {(['small', 'medium', 'large'] as const).map((choice) => (
              <Chip
                key={choice}
                label={t(`form.size.${choice}`)}
                selected={size === choice}
                onPress={() => setSize(choice)}
              />
            ))}
          </View>
        </View>
        {error ? <FeedbackNotice message={error} onDismiss={() => setError(null)} /> : null}
        <Button
          label={t(existing ? 'form.saveDeck' : 'form.createDeckAction')}
          loading={saving}
          onPress={() => void save()}
        />
      </View>
    </Screen>
  );
}
