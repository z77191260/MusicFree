import { useNavigation } from '@react-navigation/native';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { MediaCover } from '@/components/ui/MediaCover';
import { Text } from '@/components/ui/Text';
import { useDailyRecommend } from '@/core/dailyRecommend';
import { useHistory } from '@/core/history';
import { useCurrentMusic } from '@/core/player';
import { recommend, type RecommendSnapshot } from '@/core/recommend';
import { borderWidth, opacity, radius, space, useColors } from '@/design';
import { useT } from '@/i18n';
import { firstNonBlank } from '@/utils/text';

import type { IconName } from '@/components/ui/icons.generated';

interface QuickCard {
    key: string;
    label: string;
    icon: IconName;
    cover?: string;
    a11yLabel: string;
    onPress(): void;
}

/**
 * 紧凑模板的三张快捷入口：每日推荐 / 猜你喜欢 / 最近播放并排一行
 * 只留封面与标题，副题与卡片高度都省掉，把首页首屏让给歌单列表
 */
export function HomeQuickEntries() {
    const t = useT();
    const colors = useColors();
    const navigation = useNavigation();
    const { items: daily } = useDailyRecommend();
    const history = useHistory();
    const current = useCurrentMusic();
    const [snapshot, setSnapshot] = useState<RecommendSnapshot | null>(
        () => recommend?.getSnapshot() ?? null,
    );

    useEffect(() => {
        setSnapshot(recommend.getSnapshot());
        return recommend.subscribe(() => setSnapshot(recommend.getSnapshot()));
    }, []);

    const cards: QuickCard[] = [
        {
            key: 'daily',
            label: t('dailyRecommend.title'),
            icon: 'sun',
            cover: daily[0]?.artwork,
            a11yLabel: t('dailyRecommend.a11yOpen'),
            onPress: () => navigation.navigate('DailyRecommend'),
        },
        {
            key: 'guess',
            label: t('recommendForYou.title'),
            icon: 'disc-3',
            cover: snapshot?.items[0]?.item.artwork,
            a11yLabel: t('home.a11y.openRecommendForYou'),
            onPress: () => navigation.navigate('RecommendForYou'),
        },
        {
            key: 'history',
            label: t('history.title'),
            icon: 'history',
            cover: firstNonBlank(current?.artwork, history[0]?.artwork),
            a11yLabel: t('home.a11y.openHistory'),
            onPress: () => navigation.navigate('History'),
        },
    ];

    return (
        <View style={styles.row}>
            {cards.map(card => (
                <Pressable
                    key={card.key}
                    onPress={card.onPress}
                    accessibilityRole="button"
                    accessibilityLabel={card.a11yLabel}
                    style={({ pressed }) => [
                        styles.card,
                        {
                            backgroundColor: colors.surface,
                            borderColor: colors.border,
                            opacity: pressed ? opacity.pressed : 1,
                        },
                    ]}
                >
                    <MediaCover
                        source={card.cover}
                        fallbackIcon={card.icon}
                        size={36}
                        radius={radius.md}
                    />
                    <Text
                        size="xs"
                        weight="medium"
                        numberOfLines={1}
                        style={styles.label}
                    >
                        {card.label}
                    </Text>
                </Pressable>
            ))}
        </View>
    );
}

const styles = StyleSheet.create({
    row: {
        flexDirection: 'row',
        gap: space.sm,
    },
    card: {
        flex: 1,
        alignItems: 'center',
        gap: space.xs,
        paddingVertical: space.sm,
        paddingHorizontal: space.xs,
        borderRadius: radius.md,
        borderWidth: borderWidth.hairline,
    },
    label: {
        textAlign: 'center',
    },
});
