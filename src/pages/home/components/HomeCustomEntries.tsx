import { useNavigation } from '@react-navigation/native';
import { useMemo, useState } from 'react';
import {
    Pressable,
    StyleSheet,
    useWindowDimensions,
    View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Text } from '@/components/ui/Text';
import { config, useConfig } from '@/core/config';
import { borderWidth, layout, radius, space, useColors } from '@/design';
import { useT } from '@/i18n';

import {
    cycleHomeCardSize,
    DEFAULT_HOME_CARDS,
    moveHomeCard,
    normalizeHomeCards,
    setHomeCardHidden,
} from '../lib/homeCards';

import { DailyRecommendEntryCard } from './DailyRecommendEntryCard';
import { EntryTile, type EntryCardItem } from './EntryTile';
import { GuessYouLikeEntryCard } from './GuessYouLikeEntryCard';
import { HistoryEntryCard } from './HistoryEntryCard';
import { HomeSmartLists } from './HomeSmartLists';


import type {
    HomeCardConfig,
    HomeCardId,
    HomeCardSize,
} from '../lib/homeCards';
import type { IconName } from '@/components/ui/icons.generated';

/** 卡片间距与最小格宽（dp）：按可用宽度算 2–4 列 */
const GAP = space.md;
const MIN_CARD_WIDTH = 132;

interface HomeCustomEntriesProps {
    /** 横屏左栏由 HomeWide 给过外距，这里不再重复加 */
    flush?: boolean;
    /** 横屏左栏实测宽；竖屏按窗口宽算 */
    availableWidth?: number;
}

interface CardMeta {
    label: string;
    icon: IconName;
    a11yLabel: string;
    onPress: () => void;
}

/** 自定义首页入口网格：长按进编辑态，可挪位 / 切尺寸 / 隐藏 / 加回 / 恢复默认 */
export function HomeCustomEntries({
    flush = false,
    availableWidth,
}: HomeCustomEntriesProps) {
    const t = useT();
    const colors = useColors();
    const navigation = useNavigation();
    const { width: windowWidth } = useWindowDimensions();
    const insets = useSafeAreaInsets();
    const [editing, setEditing] = useState(false);

    const rawCards = useConfig('appearance.homeCards');
    const cards = useMemo(
        () => normalizeHomeCards(rawCards),
        [rawCards],
    );

    const meta = useMemo<Record<HomeCardId, CardMeta>>(
        () => ({
            dailyRecommend: {
                label: t('dailyRecommend.title'),
                icon: 'sun',
                a11yLabel: t('home.a11y.openDailyRecommend'),
                onPress: () => navigation.navigate('DailyRecommend'),
            },
            guessYouLike: {
                label: t('recommendForYou.title'),
                icon: 'disc-3',
                a11yLabel: t('home.a11y.openRecommendForYou'),
                onPress: () => navigation.navigate('RecommendForYou'),
            },
            history: {
                label: t('history.title'),
                icon: 'history',
                a11yLabel: t('home.a11y.openHistory'),
                onPress: () => navigation.navigate('History'),
            },
            localMusic: {
                label: t('localMusic.title'),
                icon: 'folder-open',
                a11yLabel: t('home.a11y.openLocalMusic'),
                onPress: () => navigation.navigate('LocalMusic'),
            },
            downloadManager: {
                label: t('downloadManager.title'),
                icon: 'download',
                a11yLabel: t('home.a11y.openDownloadManager'),
                onPress: () => navigation.navigate('DownloadManager'),
            },
            topList: {
                label: t('topList.title'),
                icon: 'trophy',
                a11yLabel: t('home.a11y.openTopList'),
                onPress: () => navigation.navigate('TopList'),
            },
            recommend: {
                label: t('recommendPlaylists.title'),
                icon: 'flame',
                a11yLabel: t('home.a11y.openRecommendPlaylists'),
                onPress: () => navigation.navigate('RecommendPlaylists'),
            },
            smartLists: {
                label: t('smartLists.title'),
                icon: 'sliders-vertical',
                a11yLabel: t('smartLists.title'),
                onPress: () => navigation.navigate('SmartLists'),
            },
        }),
        [navigation, t],
    );

    const rawWidth =
        availableWidth ?? windowWidth - insets.left - insets.right;
    const contentWidth = flush
        ? rawWidth
        : Math.min(rawWidth, layout.listContentMaxWidth) -
          layout.screenGutter * 2;
    const columns = Math.max(
        2,
        Math.min(4, Math.floor((contentWidth + GAP) / (MIN_CARD_WIDTH + GAP))),
    );
    const cellWidth = Math.floor(
        (contentWidth - GAP * (columns - 1)) / columns,
    );
    const widthOf = (size: HomeCardSize): number =>
        size === 'full'
            ? contentWidth
            : size === 'wide'
              ? Math.min(cellWidth * 2 + GAP, contentWidth)
              : cellWidth;

    const update = (next: readonly HomeCardConfig[]) => {
        config.set('appearance.homeCards', [...next]);
    };

    const visible = cards.filter(c => !c.hidden);
    const hidden = cards.filter(c => c.hidden);
    const sizeLabel = (size: HomeCardSize) =>
        t(
            size === 'full'
                ? 'home.customCards.sizeFull'
                : size === 'wide'
                  ? 'home.customCards.sizeWide'
                  : 'home.customCards.sizeSmall',
        );

    const renderCard = (card: HomeCardConfig) => {
        const width = widthOf(card.size);
        const item: EntryCardItem = {
            key: card.id,
            label: meta[card.id].label,
            icon: meta[card.id].icon,
            a11yLabel: meta[card.id].a11yLabel,
            onPress: meta[card.id].onPress,
        };
        // 编辑态统一用紧凑卡，避免 Pressable 嵌套且让尺寸切换所见即所得
        const fullContent =
            !editing && card.size === 'full'
                ? card.id === 'dailyRecommend' ? (
                      <DailyRecommendEntryCard />
                  ) : card.id === 'guessYouLike' ? (
                      <GuessYouLikeEntryCard />
                  ) : card.id === 'history' ? (
                      <HistoryEntryCard />
                  ) : card.id === 'smartLists' ? (
                      <HomeSmartLists />
                  ) : null
                : null;

        return (
            <View
                key={card.id}
                style={[
                    styles.slot,
                    {
                        width,
                        borderWidth: editing ? borderWidth.hairline : 0,
                        borderColor: colors.primary,
                    },
                ]}
            >
                {fullContent ? (
                    <Pressable
                        onLongPress={() => setEditing(true)}
                        accessibilityRole="button"
                        accessibilityLabel={item.a11yLabel}
                    >
                        {fullContent}
                    </Pressable>
                ) : (
                    <EntryTile
                        item={{
                            ...item,
                            onPress: editing ? () => {} : item.onPress,
                        }}
                        width={width}
                        onLongPress={() => setEditing(true)}
                    />
                )}
                {editing ? (
                    <View style={styles.editBar}>
                        <IconButton
                            icon="chevron-up"
                            compact
                            accessibilityLabel={t('home.customCards.moveUp')}
                            onPress={() =>
                                update(moveHomeCard(cards, card.id, -columns))
                            }
                        />
                        <IconButton
                            icon="chevron-left"
                            compact
                            accessibilityLabel={t('home.customCards.moveLeft')}
                            onPress={() =>
                                update(moveHomeCard(cards, card.id, -1))
                            }
                        />
                        <IconButton
                            icon="chevron-right"
                            compact
                            accessibilityLabel={t('home.customCards.moveRight')}
                            onPress={() =>
                                update(moveHomeCard(cards, card.id, 1))
                            }
                        />
                        <IconButton
                            icon="chevron-down"
                            compact
                            accessibilityLabel={t('home.customCards.moveDown')}
                            onPress={() =>
                                update(moveHomeCard(cards, card.id, columns))
                            }
                        />
                        <Text size="xs" color="textSecondary" style={styles.sizeText}>
                            {sizeLabel(card.size)}
                        </Text>
                        <IconButton
                            icon="layout-grid"
                            compact
                            accessibilityLabel={`${t('home.customCards.resize')} · ${sizeLabel(card.size)}`}
                            onPress={() =>
                                update(cycleHomeCardSize(cards, card.id))
                            }
                        />
                        <IconButton
                            icon="x"
                            compact
                            tone="danger"
                            accessibilityLabel={t('home.customCards.hide')}
                            onPress={() =>
                                update(
                                    setHomeCardHidden(cards, card.id, true),
                                )
                            }
                        />
                    </View>
                ) : null}
            </View>
        );
    };

    return (
        <View style={[styles.root, flush ? null : styles.gutter]}>
            {editing ? (
                <View style={styles.editHead}>
                    <Text size="xs" color="textSecondary" style={styles.hint}>
                        {t('home.customCards.hint')}
                    </Text>
                    <View style={styles.headActions}>
                        <Button
                            size="sm"
                            variant="outline"
                            tone="neutral"
                            icon="rotate-ccw"
                            onPress={() => update(DEFAULT_HOME_CARDS)}
                        >
                            {t('home.customCards.reset')}
                        </Button>
                        <Button
                            size="sm"
                            variant="soft"
                            icon="check"
                            onPress={() => setEditing(false)}
                        >
                            {t('home.customCards.done')}
                        </Button>
                    </View>
                </View>
            ) : null}
            <View style={styles.grid}>
                {visible.map(renderCard)}
            </View>
            {editing && hidden.length > 0 ? (
                <View
                    style={[
                        styles.hiddenBox,
                        { borderTopColor: colors.border },
                    ]}
                >
                    <Text size="xs" color="textSecondary">
                        {t('home.customCards.hidden')}
                    </Text>
                    <View style={styles.headActions}>
                        {hidden.map(card => (
                            <Button
                                key={card.id}
                                size="sm"
                                variant="outline"
                                tone="neutral"
                                icon="plus"
                                onPress={() =>
                                    update(
                                        setHomeCardHidden(cards, card.id, false),
                                    )
                                }
                            >
                                {meta[card.id].label}
                            </Button>
                        ))}
                    </View>
                </View>
            ) : null}
        </View>
    );
}

const styles = StyleSheet.create({
    root: {
        width: '100%',
        alignSelf: 'center',
        gap: space.md,
    },
    gutter: {
        paddingHorizontal: layout.screenGutter,
    },
    grid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: GAP,
    },
    slot: {
        gap: space.xs,
        borderRadius: radius.md,
        borderWidth: borderWidth.hairline,
    },
    editHead: {
        gap: space.sm,
        paddingBottom: space.xs,
    },
    hint: {
        flexShrink: 1,
    },
    headActions: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: space.sm,
        alignItems: 'center',
    },
    editBar: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: space.xs,
        paddingHorizontal: space.xs,
        paddingBottom: space.xs,
    },
    sizeText: {
        minWidth: 36,
        textAlign: 'center',
    },
    hiddenBox: {
        gap: space.sm,
        paddingTop: space.sm,
        borderTopWidth: borderWidth.hairline,
    },
});
