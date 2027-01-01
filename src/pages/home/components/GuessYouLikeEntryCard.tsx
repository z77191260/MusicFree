import { useNavigation } from '@react-navigation/native';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import {
    RECOMMEND_FEED_SIZE,
    recommend,
    type RecommendSnapshot,
} from '@/core/recommend';
import { borderWidth, opacity, radius, space, useColors } from '@/design';
import { useT } from '@/i18n';

import { EntryCover } from './EntryCover';

/** 与「最近播放」通栏卡同高，保证首页 header 高度恒定；随封面放大到 96 */
const CARD_HEIGHT = 96;

/** 「猜你喜欢」入口：本地算法推荐，左侧展示推荐队列第一首封面，副题展示已生成条数或冷启动提示 */
export function GuessYouLikeEntryCard({ onLongPress }: { onLongPress?: () => void } = {}) {
    const t = useT();
    const colors = useColors();
    const navigation = useNavigation();
    const [snapshot, setSnapshot] = useState<RecommendSnapshot | null>(() =>
        recommend?.getSnapshot() ?? null,
    );

    useEffect(() => {
        setSnapshot(recommend.getSnapshot());
        return recommend.subscribe(() => setSnapshot(recommend.getSnapshot()));
    }, []);

    // 实际可播放的就是推荐队列的 10 首滑动窗口，不按算法内部候选结果条数（40）展示
    const count = snapshot?.items.length
        ? Math.min(snapshot.items.length, RECOMMEND_FEED_SIZE)
        : 0;
    const subtitle = count
        ? t('media.songCount', { count })
        : t('recommendForYou.entryEmpty');

    return (
        <Pressable
            onPress={() => navigation.navigate('RecommendForYou')}
            onLongPress={onLongPress}
            accessibilityRole="button"
            accessibilityLabel={t('home.a11y.openRecommendForYou')}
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
            <EntryCover
                source={snapshot?.items[0]?.item.artwork}
                fallbackIcon="disc-3"
            />
            <View style={styles.text}>
                <Text size="md" weight="medium" numberOfLines={1}>
                    {t('recommendForYou.title')}
                </Text>
                <Text size="xs" color="textSecondary" numberOfLines={1}>
                    {subtitle} · {t('recommendForYou.entrySubtitle')}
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
