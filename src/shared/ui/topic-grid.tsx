import type { PropsWithChildren } from 'react';
import { Image, Pressable, View, Text as NativeText } from 'react-native';
import type { LearningPreferences } from '@/features/settings/domain/learning-preferences';
import { useLocalization } from '@/shared/localization/localization-provider';
import { useThemeColors, useThemeMode } from '@/shared/theme/theme-provider';
import { Text } from './text';

export const upcomingTopics = ['sports', 'food', 'shopping', 'home'] as const;
type Topic = LearningPreferences['interests'][number] | (typeof upcomingTopics)[number];

export const topicImages = {
  work: require('../../../assets/topics/work.png'),
  uni: require('../../../assets/topics/uni.png'),
  study: require('../../../assets/topics/study.png'),
  greetings: require('../../../assets/topics/greetings.png'),
  family: require('../../../assets/topics/family.png'),
  weather: require('../../../assets/topics/weather.png'),
  daily: require('../../../assets/topics/daily.png'),
  travel: require('../../../assets/topics/travel.png'),
  admin: require('../../../assets/topics/admin.png'),
  advanced: require('../../../assets/topics/advanced.png'),
  books: require('../../../assets/topics/books.png'),
};
const upcoming = { sports: '⚽', food: '🍝', shopping: '🛍️', home: '🏠' };
export function TopicGrid({ children }: PropsWithChildren) {
  const { direction } = useLocalization();
  return (
    <View
      style={{
        flexDirection: direction === 'rtl' ? 'row-reverse' : 'row',
        flexWrap: 'wrap',
        gap: 8,
      }}
    >
      {children}
    </View>
  );
}

export function TopicCard({
  topic,
  title,
  image,
  selected,
  caption,
  onPress,
}: {
  topic?: Topic;
  title?: string;
  image?: string | null;
  selected?: boolean;
  caption?: string;
  onPress?: () => void;
}) {
  const { t, direction } = useLocalization();
  const colors = useThemeColors();
  const dark = useThemeMode() === 'dark';
  const source =
    topic && topic in topicImages
      ? topicImages[topic as keyof typeof topicImages]
      : image
        ? { uri: 'data:image/png;base64,' + image }
        : undefined;
  const accent = dark ? colors.primary : '#6444ac';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected, disabled: !onPress }}
      disabled={!onPress}
      onPress={onPress}
      style={{
        width: '48%',
        flexGrow: 1,
        maxWidth: '49%',
        minHeight: caption ? 104 : 90,
        alignItems: direction === 'rtl' ? 'flex-end' : 'flex-start',
        justifyContent: 'center',
        padding: selected ? 10 : 11,
        gap: 5,
        borderRadius: 16,
        borderWidth: selected ? 2 : 1,
        borderColor: selected ? accent : dark ? colors.border : '#ede8f6',
        backgroundColor: dark
          ? selected
            ? colors.primarySoft
            : colors.surface
          : selected
            ? '#f9f6ff'
            : 'white',
        opacity: onPress ? 1 : 0.5,
      }}
    >
      {source ? (
        <Image
          source={source}
          style={{ width: 39, height: 39, borderRadius: 12, marginBottom: 2 }}
          resizeMode="contain"
        />
      ) : (
        <View
          style={{
            width: 39,
            height: 39,
            borderRadius: 12,
            backgroundColor: '#eee',
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: 2,
          }}
        >
          <NativeText style={{ fontSize: 22 }}>
            {topic && topic in upcoming ? upcoming[topic as keyof typeof upcoming] : '📚'}
          </NativeText>
        </View>
      )}
      <Text weight="bold" style={{ fontSize: 12, lineHeight: 18 }}>
        {title ?? (topic && t(`settings.interest.${topic}`))}
      </Text>
      {caption && (
        <Text tone="secondary" style={{ fontSize: 10, lineHeight: 15 }}>
          {caption}
        </Text>
      )}
      {selected && (
        <View
          style={{
            position: 'absolute',
            top: 7,
            left: direction === 'rtl' ? 8 : undefined,
            right: direction === 'ltr' ? 8 : undefined,
            backgroundColor: accent,
            borderRadius: 9,
            width: 18,
            height: 18,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <NativeText style={{ color: 'white', fontSize: 12 }}>✓</NativeText>
        </View>
      )}
    </Pressable>
  );
}
