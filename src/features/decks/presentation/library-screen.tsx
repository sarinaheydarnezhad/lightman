import { useCallback, useState } from 'react';
import { router, useFocusEffect } from 'expo-router';
import {
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Library,
  Search,
  X,
} from 'lucide-react-native';
import { BackHandler, Image, Pressable, ScrollView, TextInput, View } from 'react-native';
import {
  descendants,
  loadLibrary,
  type Collection,
  type LibraryDeck,
} from '@/core/composition/library';
import { AppError } from '@/core/errors/app-error';
import { CloudError } from '@/core/sync/cloud-client';
import { learningInterests } from '@/features/settings/domain/learning-preferences';
import { fa } from '@/shared/localization/messages';
import { useLocalization } from '@/shared/localization/localization-provider';
import { tabScreenEdges } from '@/shared/navigation/safe-area';
import { useFocusedResource } from '@/shared/navigation/use-focused-resource';
import { useThemeColors, useThemeMode } from '@/shared/theme/theme-provider';
import { Screen } from '@/shared/ui/screen';
import { PageTitle } from '@/shared/ui/screen-header';
import { Text } from '@/shared/ui/text';
import { Button } from '@/shared/ui/button';
import { TopicCard, TopicGrid, upcomingTopics, topicImages } from '@/shared/ui/topic-grid';
import { FeedbackNotice } from '@/shared/ui/feedback-notice';
import { LoadingState } from '@/shared/ui/loading-state';

const levels = ['all', 'A1', 'A2', 'B1', 'B2', 'mixed'] as const;
function deckLevel(deck: LibraryDeck) {
  if (!deck.levels?.length) return undefined;
  return deck.levels.length === 1 && deck.levels[0] ? deck.levels[0] : 'mixed';
}

export function LibraryScreen() {
  const { t, direction, number } = useLocalization();
  const colors = useThemeColors();
  const dark = useThemeMode() === 'dark';
  const rtl = direction === 'rtl';
  const accent = dark ? colors.primary : '#6444ac';
  const surface = dark ? colors.surface : 'white';
  const border = dark ? colors.border : '#ece7f5';
  const Arrow = rtl ? ChevronLeft : ChevronRight;
  const [type, setType] = useState<Collection['collectionType']>('Topic');
  const [path, setPath] = useState<Collection[]>([]);
  const [detail, setDetail] = useState<string>();
  const [level, setLevel] = useState<(typeof levels)[number]>('all');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const resource = useFocusedResource(useCallback(() => loadLibrary(), []));
  const catalog = resource.data;
  const parent = path.at(-1);
  const selected = catalog?.decks.find((d) => d.id === detail);
  const search = query.trim().toLowerCase();
  const filtering = !!search || level !== 'all';
  useFocusEffect(
    useCallback(() => {
      const listener = BackHandler.addEventListener('hardwareBackPress', () => {
        if (busy) return true;
        if (detail) setDetail(undefined);
        else if (filtering) {
          setQuery('');
          setLevel('all');
        } else if (path.length) setPath(path.slice(0, -1));
        else return false;
        return true;
      });
      return () => listener.remove();
    }, [busy, detail, filtering, path]),
  );
  const collections = catalog?.collections ?? [];
  const byId = new Map(collections.map((c) => [c.id, c]));
  const topics = learningInterests.filter((key) => key !== 'books');
  const topicKey = (c: Collection) =>
    topics.find(
      (key) =>
        t(`settings.interest.${key}`) === c.title || c.title === fa[`settings.interest.${key}`],
    );
  const visible = collections.filter(
    (c) =>
      c.collectionType === type &&
      (parent
        ? c.parentId === parent.id
        : type === 'Book'
          ? !c.parentId
          : !!c.parentId &&
            !byId.get(c.parentId)?.parentId &&
            !['اعداد', 'رنگ‌ها', 'Numbers', 'Colors'].includes(c.title) &&
            !/^[?\s]+$/.test(c.title)),
  );
  const decks =
    catalog?.decks.filter((d) => {
      const collection = byId.get(d.collectionId);
      if (collection?.collectionType !== type) return false;
      if (!filtering) return d.collectionId === parent?.id;
      return (
        (level === 'all' || deckLevel(d) === level) &&
        [
          d.name,
          d.description,
          collection.title,
          byId.get(collection.parentId ?? '')?.title,
          deckLevel(d),
        ].some((value) => value?.toLowerCase().includes(search))
      );
    }) ?? [];
  const row = {
    flexDirection: rtl ? 'row-reverse' : 'row',
    alignItems: 'center',
    gap: 11,
  } as const;
  const card = {
    backgroundColor: surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: border,
    padding: 12,
  };
  const count = (n: number) => t('library.words', { count: number(n) });
  const levelName = (value: string) => (value === 'mixed' ? t('library.mixed') : value);

  function reset(value: Collection['collectionType']) {
    setType(value);
    setPath([]);
    setQuery('');
    setLevel('all');
    setFailed(false);
  }

  function openCollection(c: Collection) {
    setPath([...path, c]);
  }

  function cover(c?: Collection, large = false) {
    const key = c && topicKey(c);
    const source = key
      ? topicImages[key]
      : c?.image
        ? { uri: 'data:image/png;base64,' + c.image }
        : undefined;
    const width = large ? 86 : 45;
    const height = c?.collectionType === 'Book' ? (large ? 108 : 55) : width;
    return source ? (
      <Image
        source={source}
        resizeMode="contain"
        style={{ width, height, borderRadius: large ? 10 : 13 }}
      />
    ) : (
      <View
        style={{
          width,
          height,
          backgroundColor: colors.primarySoft,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: 13,
        }}
      >
        <BookOpen size={24} color={accent} />
      </View>
    );
  }

  function deckRow(d: LibraryDeck) {
    const added = catalog?.added.has(d.id);
    const label = deckLevel(d);
    return (
      <Pressable
        key={d.id}
        accessibilityRole="button"
        onPress={() => setDetail(d.id)}
        style={{ ...card, ...row }}
      >
        {cover(byId.get(d.collectionId))}
        <View style={{ flex: 1, gap: 4 }}>
          <Text weight="bold" style={{ fontSize: 14, lineHeight: 21 }}>
            {d.name}
          </Text>
          <Text tone="secondary" style={{ fontSize: 11, lineHeight: 17 }}>
            {label ? levelName(label) + ' · ' : ''}
            {count(d.count)} ·{' '}
            {t(added ? 'library.added' : d.requiresPlus ? 'library.plus' : 'library.free')}
          </Text>
          {!!d.description && (
            <Text tone="secondary" style={{ fontSize: 11, lineHeight: 18 }}>
              {d.description}
            </Text>
          )}
        </View>
        {added ? <Check size={20} color={accent} /> : <Arrow size={20} color={accent} />}
      </Pressable>
    );
  }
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

  const added = selected ? catalog?.added.has(selected.id) : false;
  const children = parent && catalog ? descendants(catalog, parent.id) : [];
  const collectionAdded = children.length > 0 && children.every((d) => catalog?.added.has(d.id));
  const rootTopics = type === 'Topic' && !parent && !filtering;
  const orderedTopics = [...visible].sort((a, b) => {
    const order = (c: Collection) => topics.findIndex((key) => key === topicKey(c));
    return (order(a) < 0 ? topics.length : order(a)) - (order(b) < 0 ? topics.length : order(b));
  });
  return (
    <Screen scroll edges={tabScreenEdges}>
      <View style={{ gap: 15, paddingBottom: 16 }}>
        {selected ? (
          <>
            <Button
              variant="tertiary"
              label={t('common.back')}
              onPress={() => setDetail(undefined)}
              disabled={busy}
            />
            <View
              style={{
                ...card,
                padding: 20,
                borderRadius: 22,
                gap: 8,
                alignItems: rtl ? 'flex-end' : 'flex-start',
              }}
            >
              {cover(byId.get(selected.collectionId), true)}
              <Text variant="headingMedium">{selected.name}</Text>
              <Text tone="secondary">
                {count(selected.count)} ·{' '}
                {t(selected.requiresPlus ? 'library.plus' : 'library.free')}
              </Text>
              {!!selected.description && <Text tone="secondary">{selected.description}</Text>}
            </View>
            <Button
              label={t(added ? 'library.open' : 'library.add')}
              disabled={busy || !selected.count}
              onPress={() =>
                added
                  ? router.push({ pathname: '/decks/[deckId]', params: { deckId: selected.id } })
                  : void add('deck', selected.id)
              }
            />
          </>
        ) : (
          <>
            <View style={row}>
              <View style={{ flex: 1, gap: 4 }}>
                <Text
                  weight="bold"
                  style={{
                    fontSize: 10,
                    letterSpacing: 2,
                    color: accent,
                    textAlign: rtl ? 'right' : 'left',
                  }}
                >
                  DISCOVER
                </Text>
                <PageTitle>{t('nav.library')}</PageTitle>
                <Text tone="secondary" style={{ fontSize: 13 }}>
                  {t('library.subtitle')}
                </Text>
              </View>
              <View
                style={{
                  ...card,
                  width: 54,
                  height: 54,
                  borderRadius: 18,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Library color={accent} size={26} />
              </View>
            </View>
            <View style={{ ...card, ...row, paddingVertical: 6, borderRadius: 15 }}>
              <Search color={colors.secondaryText} size={21} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                accessibilityLabel={t('library.search')}
                placeholder={t('library.search')}
                placeholderTextColor={colors.secondaryText}
                style={{
                  flex: 1,
                  fontSize: 13,
                  color: colors.primaryText,
                  textAlign: rtl ? 'right' : 'left',
                  paddingVertical: 8,
                }}
              />
              {!!query && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('library.clear')}
                  onPress={() => setQuery('')}
                >
                  <X color={colors.secondaryText} size={18} />
                </Pressable>
              )}
            </View>
            <View
              style={{
                ...row,
                gap: 4,
                padding: 4,
                borderRadius: 15,
                backgroundColor: dark ? colors.primarySoft : '#eae5f6',
              }}
            >
              {(['Topic', 'Book'] as const).map((value) => (
                <Pressable
                  key={value}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: value === type }}
                  onPress={() => reset(value)}
                  style={{
                    flex: 1,
                    paddingVertical: 11,
                    borderRadius: 11,
                    backgroundColor: value === type ? surface : 'transparent',
                  }}
                >
                  <Text
                    align="center"
                    weight={value === type ? 'bold' : 'medium'}
                    style={{ fontSize: 12, color: value === type ? accent : colors.secondaryText }}
                  >
                    {t(value === 'Topic' ? 'library.topics' : 'library.books')}
                  </Text>
                </Pressable>
              ))}
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ ...row, gap: 6 }}
            >
              {levels.map((value) => (
                <Pressable
                  key={value}
                  accessibilityRole="button"
                  accessibilityState={{ selected: level === value }}
                  onPress={() => setLevel(value)}
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 7,
                    minHeight: 35,
                    justifyContent: 'center',
                    borderRadius: 18,
                    borderWidth: 1,
                    borderColor: level === value ? accent : border,
                    backgroundColor: level === value ? accent : surface,
                  }}
                >
                  <Text
                    weight="medium"
                    style={{
                      fontSize: 11,
                      color: level === value ? colors.primaryForeground : colors.primaryText,
                    }}
                  >
                    {value === 'all' ? t('library.allLevels') : levelName(value)}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
            {parent && !filtering && (
              <>
                <Button
                  variant="tertiary"
                  label={t('common.back')}
                  onPress={() => setPath(path.slice(0, -1))}
                />
                <View style={{ ...card, ...row, borderRadius: 22, padding: 18 }}>
                  {cover(parent, true)}
                  <View style={{ flex: 1, gap: 5 }}>
                    <Text variant="headingSmall">{parent.title}</Text>
                    <Text tone="secondary">
                      {count(children.reduce((sum, d) => sum + d.count, 0))}
                    </Text>
                  </View>
                </View>
              </>
            )}
            {catalog && rootTopics && (
              <>
                <View style={{ ...row, justifyContent: 'space-between' }}>
                  <Text variant="headingSmall">{t('library.allTopics')}</Text>
                  <Text tone="secondary" variant="bodySmall">
                    {t('library.topicCount', {
                      count: number(visible.length + upcomingTopics.length),
                    })}
                  </Text>
                </View>
                <TopicGrid>
                  {orderedTopics.map((c) => (
                    <TopicCard
                      key={c.id}
                      topic={topicKey(c)}
                      title={c.title}
                      image={c.image}
                      caption={t('library.deckCount', {
                        count: number(catalog.decks.filter((d) => d.collectionId === c.id).length),
                      })}
                      onPress={() => openCollection(c)}
                    />
                  ))}
                  {upcomingTopics.map((topic) => (
                    <TopicCard key={topic} topic={topic} caption={t('library.soon')} />
                  ))}
                </TopicGrid>
              </>
            )}
            {catalog && !filtering && !rootTopics && (
              <>
                {type === 'Book' && !parent && visible.length > 0 && (
                  <View
                    style={{
                      ...card,
                      ...row,
                      padding: 20,
                      borderRadius: 22,
                      backgroundColor: dark ? colors.primarySoft : '#f0ebfa',
                    }}
                  >
                    {visible[0]?.title === 'Espresso' ? (
                      <View
                        style={{
                          width: 86,
                          height: 108,
                          backgroundColor: '#6545a8',
                          borderRadius: 10,
                          padding: 10,
                          justifyContent: 'space-between',
                        }}
                      >
                        <Text style={{ fontSize: 10, color: 'white', textAlign: 'left' }}>
                          ITALIANO
                        </Text>
                        <Text
                          weight="bold"
                          style={{ fontSize: 14, color: 'white', textAlign: 'left' }}
                        >
                          Espresso
                        </Text>
                        <Text style={{ fontSize: 22, color: 'white', textAlign: 'left' }}>✳</Text>
                        <Text
                          style={{
                            fontSize: 10,
                            color: 'white',
                            textAlign: 'left',
                            writingDirection: 'ltr',
                          }}
                        >
                          A1 — B2
                        </Text>
                      </View>
                    ) : (
                      cover(visible[0], true)
                    )}
                    <View style={{ flex: 1, gap: 5 }}>
                      <Text
                        weight="bold"
                        style={{
                          fontSize: 10,
                          letterSpacing: 1,
                          color: accent,
                          textAlign: rtl ? 'right' : 'left',
                        }}
                      >
                        STUDY COMPANION
                      </Text>
                      <Text variant="headingSmall">{t('library.bookTitle')}</Text>
                      <Text tone="secondary" variant="bodySmall">
                        {t('library.bookHint')}
                      </Text>
                    </View>
                  </View>
                )}
                {visible.map((c) => (
                  <Pressable
                    key={c.id}
                    accessibilityRole="button"
                    style={{ ...card, ...row }}
                    onPress={() => openCollection(c)}
                  >
                    {cover(c)}
                    <View style={{ flex: 1, gap: 4 }}>
                      <Text weight="bold" style={{ fontSize: 14 }}>
                        {c.title}
                      </Text>
                      <Text tone="secondary" style={{ fontSize: 11 }}>
                        {count(descendants(catalog, c.id).reduce((sum, d) => sum + d.count, 0))}
                      </Text>
                    </View>
                    <Arrow color={accent} size={20} />
                  </Pressable>
                ))}
              </>
            )}
            {decks.map(deckRow)}
            {parent && !filtering && children.length > 0 && (
              <Button
                label={t(collectionAdded ? 'library.added' : 'library.addAll')}
                disabled={busy || collectionAdded}
                onPress={() => void add('collection', parent.id)}
              />
            )}
            {catalog && !decks.length && (filtering || !visible.length) && (
              <Text tone="secondary">{t(filtering ? 'library.noResults' : 'library.empty')}</Text>
            )}
          </>
        )}
        {(resource.error || failed) && (
          <FeedbackNotice
            message={t('common.loadErrorHint')}
            onRetry={() => {
              setFailed(false);
              resource.refresh();
            }}
          />
        )}
        {resource.loading && <LoadingState label={t('settings.loading')} />}
      </View>
    </Screen>
  );
}
