import { splitArticle } from '@/features/study/domain/vocabulary';
import { memo } from 'react';
import { ChevronRight } from 'lucide-react-native';
import { Pressable, View } from 'react-native';

import type { Deck } from '@/features/decks/domain/deck';
import type { Card as CardEntity } from '@/features/study/domain/card';
import { useLocalization } from '@/shared/localization/localization-provider';
import { useThemeColors } from '@/shared/theme/theme-provider';
import { useSurfaceStyle } from '@/shared/theme/use-surface-style';
import { icons } from '@/shared/theme/tokens';
import { Text } from '@/shared/ui/text';
import { deckContentStyle, deckTypography } from './deck-presentation';

export const CardListItem = memo(function CardListItem({
  card,
  deck,
  onPress,
}: {
  card: CardEntity;
  deck: Deck;
  onPress: (cardId: string) => void;
}) {
  const word = card.article ? card : splitArticle(card.frontText);
  const { t } = useLocalization();
  const colors = useThemeColors();
  const shadow = useSurfaceStyle();

  return (
    <Pressable
      className="mb-md min-h-listItem flex-row items-center gap-md rounded-lg border border-surface bg-surface p-lg"
      accessibilityRole="button"
      accessibilityLabel={t('details.openCard', {
        name: card.frontText,
        category: card.category ? `, ${card.category}` : '',
      })}
      accessibilityHint={t('details.openCardHint')}
      onPress={() => onPress(card.id)}
      style={(state) => [
        shadow,
        state.pressed ? { backgroundColor: colors.surfaceElevated } : undefined,
      ]}
    >
      <View className="min-w-0 flex-1 gap-xs">
        <Text
          variant={deckTypography[deck.typographySize]}
          weight="semibold"
          style={deckContentStyle(card.frontText, deck.textAlignment)}
          numberOfLines={2}
        >
          {word.article ? (
            <Text tone="accent">
              {word.article}
              {/[\u2019']$/.test(word.article) ? '' : ' '}
            </Text>
          ) : null}
          {word.frontText}
        </Text>
        {card.phonetic ? (
          <Text
            tone="secondary"
            variant="bodySmall"
            style={deckContentStyle(card.phonetic, deck.textAlignment)}
            numberOfLines={1}
          >
            {card.phonetic}
          </Text>
        ) : null}
        <Text
          tone="secondary"
          variant="bodySmall"
          numberOfLines={2}
          style={deckContentStyle(card.meaning, deck.textAlignment)}
        >
          {card.meaning}
        </Text>
        {card.category ? (
          <Text
            tone="tertiary"
            variant="caption"
            style={deckContentStyle(card.category, deck.textAlignment)}
          >
            {card.category}
          </Text>
        ) : null}
      </View>
      <ChevronRight color={colors.tertiaryText} size={icons.medium} />
    </Pressable>
  );
});
