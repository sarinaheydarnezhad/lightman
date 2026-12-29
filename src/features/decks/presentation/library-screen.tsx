import { useCallback, useState } from 'react';
import { router } from 'expo-router';
import { BookOpen, Layers, Library } from 'lucide-react-native';
import { Pressable, View } from 'react-native';
import { descendants, loadLibrary, type Collection } from '@/core/composition/library';
import { AppError } from '@/core/errors/app-error';
import { CloudError } from '@/core/sync/cloud-client';
import { useLocalization } from '@/shared/localization/localization-provider';
import { tabScreenEdges } from '@/shared/navigation/safe-area';
import { useFocusedResource } from '@/shared/navigation/use-focused-resource';
import { useThemeColors } from '@/shared/theme/theme-provider';
import { Card } from '@/shared/ui/card';
import { Screen } from '@/shared/ui/screen';
import { ScreenHeader } from '@/shared/ui/screen-header';
import { Text } from '@/shared/ui/text';
import { Button } from '@/shared/ui/button';
import { Chip } from '@/shared/ui/chip';
import { Input } from '@/shared/ui/input';
import { FeedbackNotice } from '@/shared/ui/feedback-notice';
import { LoadingState } from '@/shared/ui/loading-state';

export function LibraryScreen() {
  const { t, direction, number } = useLocalization();
  const colors = useThemeColors();
  const [type, setType] = useState<Collection['collectionType']>('Book');
  const [path, setPath] = useState<Collection[]>([]);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const resource = useFocusedResource(useCallback(() => loadLibrary(), []));
  const catalog = resource.data;
  const parent = path.at(-1);
  const rootIds = new Set(
    catalog?.collections
      .filter((c) => !c.parentId && c.collectionType === 'Topic')
      .map((c) => c.id),
  );
  const search = query.trim().toLowerCase();
  const collections =
    catalog?.collections.filter((c) => {
      if (c.collectionType !== type || (type === 'Topic' && !c.parentId)) return false;
      if (search) return c.title.toLowerCase().includes(search);
      if (parent) return c.parentId === parent.id;
      return type === 'Book' ? !c.parentId : rootIds.has(c.parentId!);
    }) ?? [];
  const decks =
    catalog?.decks.filter((deck) =>
      search
        ? deck.name.toLowerCase().includes(search) &&
          catalog.collections.some((c) => c.id === deck.collectionId && c.collectionType === type)
        : deck.collectionId === parent?.id,
    ) ?? [];

  async function add(kind: 'deck' | 'collection', id: string) {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await loadLibrary({ kind, id });
      resource.refresh();
    } catch (error) {
      if (
        (error instanceof AppError && error.code === 'free-tier-limit') ||
        (error instanceof CloudError && error.status === 403)
      )
        router.push('/settings/subscription');
      else setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  const row = {
    flexDirection: direction === 'rtl' ? 'row-reverse' : 'row',
    alignItems: 'center',
    gap: 12,
  } as const;
  function item(
    id: string,
    title: string,
    kind: 'collection' | 'deck',
    count: number,
    added: boolean,
    open?: () => void,
  ) {
    const Icon = kind === 'deck' ? Layers : BookOpen;
    return (
      <Card key={id} style={row}>
        <View className="rounded-lg bg-primarySoft p-md">
          <Icon color={colors.primary} size={24} />
        </View>
        <Pressable onPress={open} disabled={!open} className="flex-1 gap-xs">
          <Text variant="labelLarge">{title}</Text>
          <Text tone="secondary">{t('common.cardCount', { count: number(count) })}</Text>
        </Pressable>
        <Button
          label={t(added ? 'library.added' : 'library.add')}
          disabled={busy || added || count === 0}
          variant={added ? 'secondary' : 'primary'}
          onPress={() => void add(kind, id)}
        />
      </Card>
    );
  }
  return (
    <Screen scroll edges={tabScreenEdges}>
      <View className="gap-lg pb-xl">
        <View style={row}>
          <Library color={colors.primary} size={30} />
          <ScreenHeader title={t('nav.library')} />
        </View>
        <Input label={t('library.search')} value={query} onChangeText={setQuery} />
        <View style={row}>
          {(['Book', 'Topic'] as const).map((value) => (
            <Chip
              key={value}
              label={t(value === 'Book' ? 'library.books' : 'library.topics')}
              selected={value === type}
              onPress={() => {
                setType(value);
                setPath([]);
                setQuery('');
              }}
            />
          ))}
        </View>
        {parent && !search && (
          <Button
            variant="tertiary"
            label={parent.title}
            onPress={() => setPath(path.slice(0, -1))}
          />
        )}
        {(resource.error || failed) && (
          <FeedbackNotice message={t('common.loadErrorHint')} onRetry={resource.refresh} />
        )}
        {resource.loading && <LoadingState label={t('settings.loading')} />}
        {catalog && !collections.length && !decks.length && (
          <Text tone="secondary">{t('library.empty')}</Text>
        )}
        {catalog &&
          collections.map((c) => {
            const children = descendants(catalog, c.id);
            return item(
              c.id,
              c.title,
              'collection',
              children.reduce((sum, d) => sum + d.count, 0),
              children.length > 0 && children.every((d) => catalog.added.has(d.id)),
              () => {
                setPath(search ? [c] : [...path, c]);
                setQuery('');
              },
            );
          })}
        {decks.map((d) => {
          const added = catalog!.added.has(d.id);
          return item(
            d.id,
            d.name,
            'deck',
            d.count,
            added,
            added
              ? () => router.push({ pathname: '/decks/[deckId]', params: { deckId: d.id } })
              : undefined,
          );
        })}
      </View>
    </Screen>
  );
}
