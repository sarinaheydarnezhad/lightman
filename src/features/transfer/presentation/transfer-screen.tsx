import { useCallback, useEffect, useRef, useState } from 'react';
import { router, useFocusEffect, type Href } from 'expo-router';
import { Pressable, View } from 'react-native';
import { ChevronDown, ChevronUp } from 'lucide-react-native';
import { useThemeColors } from '@/shared/theme/theme-provider';
import {
  downloadSampleFile,
  saveTransferFile,
  shareTransferFile,
  selectTransferFile,
  transferService,
} from '@/core/composition/transfer';
import type { Deck } from '@/features/decks/domain/deck';
import { SpreadsheetUnsafeCsvError, type TransferFormat } from '../domain/transfer';
import { useLocalization } from '@/shared/localization/localization-provider';
import { stackScreenEdges } from '@/shared/navigation/safe-area';
import { Button } from '@/shared/ui/button';
import { Card } from '@/shared/ui/card';
import { Chip } from '@/shared/ui/chip';
import { Screen } from '@/shared/ui/screen';
import { Text } from '@/shared/ui/text';
import { FeedbackNotice } from '@/shared/ui/feedback-notice';
import { formatTransferLocation } from './format-transfer-location';
import { transferFeedbackKey } from './transfer-feedback';

const formatHelp = [
  ['CSV / TSV', 'transfer.csvHelp'],
  ['XLSX', 'transfer.xlsxHelp'],
  ['Anki', 'transfer.ankiHelp'],
] as const;

export function TransferScreen({ initialDeckId }: { initialDeckId?: string }) {
  const { t, direction } = useLocalization();
  const colors = useThemeColors();
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [decksOpen, setDecksOpen] = useState(false);
  const [decks, setDecks] = useState<Deck[]>([]);
  const [deckId, setDeckId] = useState(initialDeckId);
  const [format, setFormat] = useState<TransferFormat>('csv');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const active = useRef(false);
  const mounted = useRef(true);
  const importTextStyle = {
    textAlign: direction === 'rtl' ? 'right' : 'left',
    writingDirection: direction,
  } as const;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useFocusEffect(
    useCallback(() => {
      let focused = true;
      setLoaded(false);
      void transferService
        .listExportableDecks()
        .then((items) => {
          if (focused) {
            setDecks(items);
            setLoaded(true);
          }
        })
        .catch(() => {
          if (focused) setError(t('common.genericError'));
        });
      return () => {
        focused = false;
      };
    }, [t]),
  );

  const selectedDeck = decks.find((deck) => deck.id === deckId);
  const invalidDeck = !!deckId && !selectedDeck;
  const exportDisabled = busy || !loaded || invalidDeck || !decks.length;
  const row = {
    flexDirection: direction === 'rtl' ? 'row-reverse' : 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  } as const;

  async function run(operation: () => Promise<void>) {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      await operation();
    } catch (cause) {
      if (mounted.current)
        setError(
          cause instanceof SpreadsheetUnsafeCsvError
            ? t(format === 'tsv' ? 'transfer.tsvUnsafe' : 'transfer.csvUnsafe')
            : t(transferFeedbackKey(cause, 'transfer.operationError')),
        );
    } finally {
      active.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return (
    <Screen scroll edges={stackScreenEdges}>
      <View className="gap-2xl">
        <Card className="gap-md">
          <Text
            variant="headingSmall"
            weight="bold"
            accessibilityRole="header"
            style={importTextStyle}
          >
            {t('transfer.import')}
          </Text>
          <Text tone="secondary" style={importTextStyle}>
            {t('transfer.importHint')}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: columnsOpen }}
            onPress={() => setColumnsOpen(!columnsOpen)}
            style={row}
            className="min-h-iconButton"
          >
            <Text variant="labelLarge">{t('transfer.columns')}</Text>
            {columnsOpen ? (
              <ChevronUp color={colors.secondaryText} size={20} />
            ) : (
              <ChevronDown color={colors.secondaryText} size={20} />
            )}
          </Pressable>
          {columnsOpen ? (
            <>
              <View className="gap-lg py-sm">
                <View className="gap-sm">
                  <Text variant="bodySmall" style={importTextStyle}>
                    {t('transfer.requiredColumns')}
                  </Text>
                  <Text
                    variant="bodySmall"
                    weight="semibold"
                    style={{ ...importTextStyle, writingDirection: 'ltr' }}
                  >
                    Front, Back
                  </Text>
                </View>
                <View className="gap-sm">
                  <Text variant="bodySmall" style={importTextStyle}>
                    {t('transfer.optionalColumns')}
                  </Text>
                  <Text
                    variant="bodySmall"
                    weight="semibold"
                    style={{ ...importTextStyle, writingDirection: 'ltr' }}
                  >
                    Deck, Phonetic, Category, Examples
                  </Text>
                  <Text variant="bodySmall" tone="secondary" style={importTextStyle}>
                    {t('transfer.additionalColumnsHint')}
                  </Text>
                </View>
              </View>
              <View className="gap-lg border-t border-border pt-lg">
                {formatHelp.map(([name, description]) => (
                  <View key={name} className="gap-sm">
                    <Text weight="bold" style={{ ...importTextStyle, writingDirection: 'ltr' }}>
                      {name}
                    </Text>
                    <Text variant="bodySmall" tone="secondary" style={importTextStyle}>
                      {t(description)}
                    </Text>
                  </View>
                ))}
              </View>
            </>
          ) : null}
          <Button
            label={t('transfer.sample')}
            variant="secondary"
            disabled={busy}
            onPress={() =>
              void run(async () => {
                const name = await downloadSampleFile();
                setResult(t('transfer.saved', { name: formatTransferLocation(name) }));
              })
            }
          />
          <Button
            label={t('transfer.select')}
            disabled={busy}
            loading={busy}
            onPress={() =>
              void run(async () => {
                const file = await selectTransferFile();
                if (!file || !mounted.current) return;
                const cancelPreview = transferService.cancel;
                const next = await transferService.preview(file.format, file.bytes, file.name);
                if (!mounted.current) {
                  cancelPreview(next);
                  return;
                }
                router.push('/settings/import-preview' as Href);
              })
            }
          />
        </Card>
        <Card className="gap-md">
          <Text variant="headingSmall" weight="bold" accessibilityRole="header">
            {t('transfer.export')}
          </Text>
          <Text tone="secondary">{t('transfer.exportHint')}</Text>
          <Text variant="labelLarge">{t('transfer.deck')}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('transfer.deck')}
            accessibilityState={{ expanded: decksOpen, disabled: busy || !loaded }}
            disabled={busy || !loaded}
            onPress={() => setDecksOpen(!decksOpen)}
            style={row}
            className="min-h-input rounded-md border border-border bg-background px-lg py-md"
          >
            <Text variant="bodyMedium" className="flex-1">
              {selectedDeck?.name ??
                t(invalidDeck ? 'transfer.unavailableDeck' : 'transfer.allDecks')}
            </Text>
            {decksOpen ? (
              <ChevronUp color={colors.secondaryText} size={20} />
            ) : (
              <ChevronDown color={colors.secondaryText} size={20} />
            )}
          </Pressable>
          {decksOpen ? (
            <View className="rounded-md border border-border bg-surface px-md">
              {[{ id: undefined, name: t('transfer.allDecks') }, ...decks].map((deck) => (
                <Pressable
                  key={deck.id ?? 'all'}
                  accessibilityRole="button"
                  accessibilityLabel={deck.name}
                  accessibilityState={{ selected: deck.id === deckId }}
                  onPress={() => {
                    setDeckId(deck.id);
                    setDecksOpen(false);
                  }}
                  style={row}
                  className="min-h-iconButton border-b border-border py-sm"
                >
                  <Text tone={deck.id === deckId ? 'accent' : 'primary'}>{deck.name}</Text>
                  {deck.id === deckId ? <Text tone="accent">{'\u2713'}</Text> : null}
                </Pressable>
              ))}
            </View>
          ) : null}
          {loaded && !decks.length ? (
            <Text tone="secondary">{t('transfer.noOwnedDecks')}</Text>
          ) : null}
          <View
            style={{
              flexDirection: direction === 'rtl' ? 'row-reverse' : 'row',
              flexWrap: 'wrap',
              gap: 8,
            }}
          >
            {(['csv', 'xlsx', 'tsv', 'apkg'] as const).map((choice) => (
              <Chip
                key={choice}
                label={choice === 'apkg' ? 'Anki (.apkg)' : choice.toUpperCase()}
                selected={format === choice}
                disabled={busy}
                onPress={() => setFormat(choice)}
              />
            ))}
          </View>
          <Button
            label={t('transfer.save')}
            disabled={exportDisabled}
            onPress={() =>
              void run(async () => {
                const bytes = await transferService.export(format, deckId);
                const name = await saveTransferFile(format, bytes);
                setResult(t('transfer.saved', { name: formatTransferLocation(name) }));
              })
            }
          />
          <Button
            label={t('transfer.share')}
            variant="secondary"
            disabled={exportDisabled}
            onPress={() =>
              void run(async () => {
                const bytes = await transferService.export(format, deckId);
                const name = await shareTransferFile(format, bytes);
                setResult(t('transfer.shared', { name: formatTransferLocation(name) }));
              })
            }
          />
        </Card>
        <FeedbackNotice message={result} tone="success" onDismiss={() => setResult(null)} />
        <FeedbackNotice message={error} onDismiss={() => setError(null)} />
      </View>
    </Screen>
  );
}
