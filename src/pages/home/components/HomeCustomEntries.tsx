import { useNavigation } from '@react-navigation/native';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Text } from '@/components/ui/Text';
import { config, useConfig } from '@/core/config';
import { useDailyRecommend } from '@/core/dailyRecommend';
import { useHistory } from '@/core/history';
import { useCurrentMusic } from '@/core/player';
import {
    RECOMMEND_FEED_SIZE,
    recommend,
    type RecommendSnapshot,
} from '@/core/recommend';
import { borderWidth, layout, radius, space, useColors } from '@/design';
import { useT } from '@/i18n';
import { firstNonBlank } from '@/utils/text';

import {
    cycleHomeCardSize,
    DEFAULT_HOME_CARDS,
    moveHomeCard,
    normalizeHomeCards,
    reorderHomeCard,
    setHomeCardHidden,
} from '../lib/homeCards';

import { CustomCoverCard } from './CustomCoverCard';
import { DailyRecommendEntryCard } from './DailyRecommendEntryCard';
import { EntryTile, type EntryCardItem } from './EntryTile';
import { GuessYouLikeEntryCard } from './GuessYouLikeEntryCard';
import { HistoryEntryCard } from './HistoryEntryCard';
import { HomeSmartLists } from './HomeSmartLists';
import { DragHandle, useHomeCardDrag } from './useHomeCardDrag';

import type {
    HomeCardConfig,
    HomeCardId,
    HomeCardSize,
} from '../lib/homeCards';
import type { IconName } from '@/components/ui/icons.generated';

/** 卡片间距与最小格宽（dp）：按可用宽度算 2–4 列 */
const GAP = space.md;
const MIN_CARD_WIDTH = 132;
/** 带真实封面的内容入口（其余为纯导航类型入口） */
const CONTENT_IDS: readonly HomeCardId[] = [
    'dailyRecommend',
    'guessYouLike',
    'history',
];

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

/** 自定义首页入口网格：长按进编辑态，可拖拽 / 上下移动 / 切尺寸 / 隐藏 / 加回 / 恢复默认 */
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

    // 内容卡封面：供宽格 / 小格复用，避免自定义首页退化成纯图标条
    const daily = useDailyRecommend();
    const history = useHistory();
    const current = useCurrentMusic();
    const [recSnapshot, setRecSnapshot] = useState<RecommendSnapshot | null>(
        () => recommend?.getSnapshot() ?? null,
    );
    useEffect(() => {
        if (!recommend) {
            return;
        }
        setRecSnapshot(recommend.getSnapshot());
        return recommend.subscribe(() => setRecSnapshot(recommend.getSnapshot()));
    }, []);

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

    const coverInfo = useMemo<
        Record<HomeCardId, { cover?: string; subtitle?: string }>
    >(() => {
        const dailyCount = daily.items.length;
        const recCount = recSnapshot?.items.length
            ? Math.min(recSnapshot.items.length, RECOMMEND_FEED_SIZE)
            : 0;
        const recent = history
            .slice(0, 3)
            .map(item => firstNonBlank(item.title) ?? t('media.unknownTitle'))
            .join(' · ');
        return {
            dailyRecommend: {
                cover: daily.items[0]?.artwork,
                subtitle: dailyCount
                    ? `${t('media.songCount', { count: dailyCount })} · ${t('dailyRecommend.entrySubtitle')}`
                    : t('dailyRecommend.entryEmpty'),
            },
            guessYouLike: {
                cover: recSnapshot?.items[0]?.item.artwork,
                subtitle: recCount
                    ? `${t('media.songCount', { count: recCount })} · ${t('recommendForYou.entrySubtitle')}`
                    : t('recommendForYou.entryEmpty'),
            },
            history: {
                cover: firstNonBlank(current?.artwork, history[0]?.artwork),
                subtitle: recent || t('history.empty'),
            },
            localMusic: {},
            downloadManager: {},
            topList: {},
            recommend: {},
            smartLists: {},
        };
    }, [daily.items, recSnapshot, history, current?.artwork, t]);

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
    const { gridRef, slotLayout, panHandlersFor } = useHomeCardDrag({
        active: editing,
        cards,
        onReorder: (fromId, toIndex) =>
            update(reorderHomeCard(cards, fromId, toIndex)),
    });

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
    const enterEdit = () => setEditing(true);

    const renderCard = (card: HomeCardConfig) => {
        const width = widthOf(card.size);
        const item: EntryCardItem = {
            key: card.id,
            label: meta[card.id].label,
            icon: meta[card.id].icon,
            a11yLabel: meta[card.id].a11yLabel,
            onPress: meta[card.id].onPress,
        };
        const isContent = CONTENT_IDS.includes(card.id);
        // 非编辑态通栏直接用原内容卡（带封面、副题、计数）；编辑态统一走 CustomCoverCard，
        // 与实际同宽、同封面，编辑页所见即所得，且不干扰拖拽与编辑条
        const fullContent =
            !editing && card.size === 'full'
                ? card.id === 'dailyRecommend' ? (
                      <DailyRecommendEntryCard onLongPress={enterEdit} />
                  ) : card.id === 'guessYouLike' ? (
                      <GuessYouLikeEntryCard onLongPress={enterEdit} />
                  ) : card.id === 'history' ? (
                      <HistoryEntryCard onLongPress={enterEdit} />
                  ) : card.id === 'smartLists' ? (
                      <HomeSmartLists onLongPress={enterEdit} />
                  ) : null
                : null;

        const body = fullContent ? (
            fullContent
        ) : isContent ? (
            <CustomCoverCard
                size={card.size}
                width={width}
                cover={coverInfo[card.id].cover}
                fallbackIcon={meta[card.id].icon}
                title={item.label}
                subtitle={coverInfo[card.id].subtitle}
                a11yLabel={item.a11yLabel}
                onPress={editing ? () => {} : item.onPress}
                onLongPress={enterEdit}
            />
        ) : card.size === 'small' && !editing ? (
            <EntryTile
                item={item}
                width={width}
                onLongPress={enterEdit}
            />
        ) : (
            <CustomCoverCard
                size={card.size}
                width={width}
                fallbackIcon={meta[card.id].icon}
                title={item.label}
                a11yLabel={item.a11yLabel}
                onPress={editing ? () => {} : item.onPress}
                onLongPress={enterEdit}
            />
        );

        return (
            <View
                key={card.id}
                onLayout={slotLayout(card.id)}
                style={[
                    styles.slot,
                    {
                        width,
                        borderWidth: editing ? borderWidth.hairline : 0,
                        borderColor: colors.primary,
                    },
                ]}
            >
                {editing ? (
                    <View style={styles.editBar}>
                        <DragHandle
                            id={card.id}
                            panHandlers={panHandlersFor(card.id)}
                        />
                        <Text
                            size="xs"
                            color="textSecondary"
                            style={styles.sizeText}
                        >
                            {sizeLabel(card.size)}
                        </Text>
                        <IconButton
                            icon="chevron-up"
                            compact
                            accessibilityLabel={t('home.customCards.moveUp')}
                            onPress={() =>
                                update(moveHomeCard(cards, card.id, -1))
                            }
                        />
                        <IconButton
                            icon="chevron-down"
                            compact
                            accessibilityLabel={t('home.customCards.moveDown')}
                            onPress={() =>
                                update(moveHomeCard(cards, card.id, 1))
                            }
                        />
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
                {body}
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
            <View ref={gridRef} style={styles.grid}>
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
        paddingTop: space.xs,
    },
    sizeText: {
        minWidth: 32,
        textAlign: 'center',
    },
    hiddenBox: {
        gap: space.sm,
        paddingTop: space.sm,
        borderTopWidth: borderWidth.hairline,
    },
});
