import { Library } from 'lucide-react-native';
import { View } from 'react-native';
import { useLocalization } from '@/shared/localization/localization-provider';
import { tabScreenEdges } from '@/shared/navigation/safe-area';
import { useThemeColors } from '@/shared/theme/theme-provider';
import { Card } from '@/shared/ui/card';
import { Screen } from '@/shared/ui/screen';
import { ScreenHeader } from '@/shared/ui/screen-header';
import { Text } from '@/shared/ui/text';

export function LibraryScreen() {
  const { t } = useLocalization();
  const colors = useThemeColors();
  return (
    <Screen scroll edges={tabScreenEdges}>
      <View className="gap-xl">
        <ScreenHeader title={t('nav.library')} />
        <Card className="items-center gap-md py-3xl">
          <View className="rounded-lg bg-primarySoft p-lg">
            <Library color={colors.primary} size={36} />
          </View>
          <Text variant="headingSmall" align="center">
            {t('library.empty')}
          </Text>
          <Text tone="secondary" align="center">
            {t('library.hint')}
          </Text>
        </Card>
      </View>
    </Screen>
  );
}
