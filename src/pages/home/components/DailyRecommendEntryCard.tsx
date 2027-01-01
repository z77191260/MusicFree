import { useNavigation } from '@react-navigation/native';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import { useDailyRecommend } from '@/core/dailyRecommend';
import { borderWidth, opacity, radius, space, useColors } from '@/design';
import { useT } from '@/i18n';

import { EntryCover } from './EntryCover';

/** 与「猜你喜欢 / 最近播放」通栏卡同高，保证首页 header 高度恒定；随封面放大到 96 */
const CARD_HEIGHT = 96;

/** 「每日推荐」入口：每天零点更新 30 首歌单，左侧展示今日歌单第一首封面，副题展示当前曲数或更新提示 */
export function DailyRecommendEntryCard({ onLongPress }: { onLongPress?: () => void } = {}) {
    const t = useT();
    const colors = useColors();
    const navigation = useNavigation();
    const { items } = useDailyRecommend();

    const subtitle = items.length
        ? `${t('media.songCount', { count: items.length })} · ${t(
              'dailyRecommend.entrySubtitle',
          )}`
        : t('dailyRecommend.entryEmpty');

    return (
        <Pressable
            onPress={() => navigation.navigate('DailyRecommend')}
            onLongPress={onLongPress}
            accessibilityRole="button"
            accessibilityLabel={t('dailyRecommend.a11yOpen')}
            accessibilityValue={{ text: subtitle }}
            style={({ pressed }) => [
                styles.card,
                {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    opacity: pressed ? opacity.pressed : 1,
                },
            ]}
        >
            <EntryCover source={items[0]?.artwork} fallbackIcon="sun" />
            <View style={styles.text}>
                <Text size="md" weight="medium" numberOfLines={1}>
                    {t('dailyRecommend.title')}
                </Text>
                <Text size="xs" color="textSecondary" numberOfLines={1}>
                    {subtitle}
                </Text>
            </View>
            <Icon name="chevron-right" size="sm" color="textSecondary" />
        </Pressable>
    );
}

const styles = StyleSheet.create({
    card: {
        width: '100%',
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        height: CARD_HEIGHT,
        paddingLeft: space.sm,
        paddingRight: space.md,
        borderRadius: radius.md,
        borderWidth: borderWidth.hairline,
    },
    text: {
        flex: 1,
        minWidth: 0,
        gap: space.xs,
    },
});
