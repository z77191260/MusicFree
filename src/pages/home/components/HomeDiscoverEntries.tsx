import { useNavigation } from '@react-navigation/native';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { MediaCover } from '@/components/ui/MediaCover';
import { Text } from '@/components/ui/Text';
import { useDailyRecommend } from '@/core/dailyRecommend';
import { useHistory } from '@/core/history';
import { useCurrentMusic } from '@/core/player';
import {
    RECOMMEND_FEED_SIZE,
    recommend,
    type RecommendSnapshot,
} from '@/core/recommend';
import { borderWidth, opacity, radius, space, useColors } from '@/design';
import { useT } from '@/i18n';
import { firstNonBlank } from '@/utils/text';

import { CompactEntryTiles } from './CompactEntryTiles';
import { HomeSmartLists } from './HomeSmartLists';
import { HomeTemplateFrame } from './HomeTemplateFrame';

import type { IconName } from '@/components/ui/icons.generated';

/** 每日推荐大卡：左侧大封面 + 右侧标题 / 副题，比经典通栏卡更突出「今天听什么」 */
function DailyHero() {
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
            accessibilityRole="button"
            accessibilityLabel={t('dailyRecommend.a11yOpen')}
            accessibilityValue={{ text: subtitle }}
            style={({ pressed }) => [
                styles.hero,
                {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    opacity: pressed ? opacity.pressed : 1,
                },
            ]}
        >
            <MediaCover
                source={items[0]?.artwork}
                fallbackIcon="sun"
                size={104}
                radius={radius.lg}
            />
            <View style={styles.heroText}>
                <Text size="lg" weight="bold" numberOfLines={1}>
                    {t('dailyRecommend.title')}
                </Text>
                <Text size="sm" color="textSecondary" numberOfLines={2}>
                    {subtitle}
                </Text>
            </View>
            <Icon name="chevron-right" size="md" color="textSecondary" />
        </Pressable>
    );
}

interface SideCardProps {
    cover?: string;
    fallbackIcon: IconName;
    title: string;
    subtitle: string;
    a11yLabel: string;
    a11yValue?: string;
    onPress(): void;
}

/** 发现流并排小卡：封面在上、标题 / 副题在下 */
function SideCard({
    cover,
    fallbackIcon,
    title,
    subtitle,
    a11yLabel,
    a11yValue,
    onPress,
}: SideCardProps) {
    const colors = useColors();
    return (
        <Pressable
            onPress={onPress}
            accessibilityRole="button"
            accessibilityLabel={a11yLabel}
            accessibilityValue={a11yValue ? { text: a11yValue } : undefined}
            style={({ pressed }) => [
                styles.sideCard,
                {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    opacity: pressed ? opacity.pressed : 1,
                },
            ]}
        >
            <MediaCover
                source={cover}
                fallbackIcon={fallbackIcon}
                size={48}
                radius={radius.md}
            />
            <View style={styles.sideText}>
                <Text size="md" weight="medium" numberOfLines={1}>
                    {title}
                </Text>
                <Text size="xs" color="textSecondary" numberOfLines={1}>
                    {subtitle}
                </Text>
            </View>
        </Pressable>
    );
}

/** 「猜你喜欢」小卡的封面与条数：与经典卡同一数据口径 */
function useGuessSideData(): { cover?: string; subtitle: string } {
    const t = useT();
    const [snapshot, setSnapshot] = useState<RecommendSnapshot | null>(
        () => recommend?.getSnapshot() ?? null,
    );
    useEffect(() => {
        setSnapshot(recommend.getSnapshot());
        return recommend.subscribe(() => setSnapshot(recommend.getSnapshot()));
    }, []);
    const count = snapshot?.items.length
        ? Math.min(snapshot.items.length, RECOMMEND_FEED_SIZE)
        : 0;
    return {
        cover: snapshot?.items[0]?.item.artwork,
        subtitle: count
            ? t('media.songCount', { count })
            : t('recommendForYou.entryEmpty'),
    };
}

/**
 * 发现流模板：每日推荐大卡置顶 + 猜你喜欢 / 最近播放并排小卡 + 类型入口一排
 * 与经典模板相比更像内容流首页，入口信息层级从「三张同权通栏」变为「一主二副」
 */
export function HomeDiscoverEntries({ flush = false }: { flush?: boolean }) {
    const t = useT();
    const navigation = useNavigation();
    const history = useHistory();
    const current = useCurrentMusic();
    const guess = useGuessSideData();
    const historyCover = firstNonBlank(current?.artwork, history[0]?.artwork);
    const recentTitle =
        firstNonBlank(history[0]?.title) ?? t('media.unknownTitle');
    return (
        <HomeTemplateFrame flush={flush}>
            <DailyHero />
            <View style={styles.sideRow}>
                <SideCard
                    cover={guess.cover}
                    fallbackIcon="disc-3"
                    title={t('recommendForYou.title')}
                    subtitle={guess.subtitle}
                    a11yLabel={t('home.a11y.openRecommendForYou')}
                    a11yValue={guess.subtitle}
                    onPress={() => navigation.navigate('RecommendForYou')}
                />
                <SideCard
                    cover={historyCover}
                    fallbackIcon="history"
                    title={t('history.title')}
                    subtitle={recentTitle}
                    a11yLabel={t('home.a11y.openHistory')}
                    a11yValue={recentTitle}
                    onPress={() => navigation.navigate('History')}
                />
            </View>
            <CompactEntryTiles />
            <HomeSmartLists />
        </HomeTemplateFrame>
    );
}

const styles = StyleSheet.create({
    hero: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        padding: space.sm,
        borderRadius: radius.md,
        borderWidth: borderWidth.hairline,
    },
    heroText: {
        flex: 1,
        minWidth: 0,
        gap: space.xs,
    },
    sideRow: {
        flexDirection: 'row',
        gap: space.md,
    },
    sideCard: {
        flex: 1,
        gap: space.xs,
        padding: space.sm,
        borderRadius: radius.md,
        borderWidth: borderWidth.hairline,
    },
    sideText: {
        gap: 2,
    },
});
