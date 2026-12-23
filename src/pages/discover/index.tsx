import { DrawerActions, useNavigation } from '@react-navigation/native';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import PagerView, {
    type PagerViewOnPageSelectedEvent,
} from 'react-native-pager-view';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppBar } from '@/components/layout/AppBar';
import { Screen } from '@/components/layout/Screen';
import { ContentUnavailable } from '@/components/ui/ContentUnavailable';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { Spinner } from '@/components/ui/Spinner';
import { Text } from '@/components/ui/Text';
import { player, useCurrentMusic } from '@/core/player';
import { recommend, useRecommendations } from '@/core/recommend';
import { layout, space, useColors } from '@/design';
import { useT } from '@/i18n';
import { Backdrop } from '@/pages/musicDetail/components/Backdrop';
import { KeepScreenAwake } from '@/pages/musicDetail/components/KeepScreenAwake';
import { PlayControls } from '@/pages/musicDetail/components/PlayControls';
import { PlayerCoverArt } from '@/pages/musicDetail/components/PlayerCoverArt';
import { Progress } from '@/pages/musicDetail/components/Progress';
import { mediaKey } from '@/utils/media';
import { firstNonBlank } from '@/utils/text';

import type { IconName } from '@/components/ui/icons.generated';
import type { Recommendation } from '@/core/recommend';
import type { PlainKey } from '@/i18n';

/** 发现流最多放多少首：竖向翻页页数过多会一次挂载过多封面 */
const FEED_LIMIT = 20;

const REASON_KEYS: Record<Recommendation['reason'], PlainKey> = {
    coplay: 'recommendForYou.reason.coplay',
    similar: 'recommendForYou.reason.similar',
    artist: 'recommendForYou.reason.artist',
    session: 'recommendForYou.reason.session',
    favorite: 'recommendForYou.reason.favorite',
    hot: 'recommendForYou.reason.hot',
};

/** 推荐理由：与推荐列表行同一套口径（锚点曲优先于抽象理由） */
function useReasonText(rec: Recommendation): string {
    const t = useT();
    const anchor = firstNonBlank(rec.anchor);
    if (anchor && rec.reason !== 'hot' && rec.reason !== 'artist') {
        return t('recommendForYou.reason.anchor', { title: anchor });
    }
    return t(REASON_KEYS[rec.reason]);
}

/**
 * 单页推荐卡：模糊封面氛围底 + 大封面 + 曲名/歌手/推荐理由 + 当前页的进度与播放控制
 * 只有当前页渲染进度与控件，避免十几页同时订阅播放进度
 */
const DiscoverSlide = memo(function DiscoverSlideBase({
    rec,
    active,
    coverSize,
    topInset,
    bottomInset,
    onOpenPlayer,
}: {
    rec: Recommendation;
    active: boolean;
    coverSize: number;
    topInset: number;
    bottomInset: number;
    onOpenPlayer: () => void;
}) {
    const t = useT();
    const colors = useColors();
    const reason = useReasonText(rec);
    const { item } = rec;
    const title = firstNonBlank(item.title) ?? t('media.unknownTitle');
    const artist = firstNonBlank(item.artist) ?? t('media.unknownArtist');
    return (
        <View style={styles.page}>
            <Backdrop artwork={item.artwork} />
            <View
                style={[
                    styles.slide,
                    {
                        paddingTop: topInset,
                        paddingBottom: bottomInset,
                    },
                ]}
            >
                <View style={styles.upper}>
                    <View style={styles.chipRow}>
                        <View
                            style={[
                                styles.chip,
                                { backgroundColor: colors.coverBorder },
                            ]}
                        >
                            <Icon name="audio-lines" size="xs" color="coverText" />
                            <Text
                                size="xs"
                                color="coverText"
                                numberOfLines={1}
                                style={styles.chipText}
                            >
                                {reason}
                            </Text>
                        </View>
                    </View>
                    <Pressable
                        onPress={onOpenPlayer}
                        accessibilityRole="button"
                        accessibilityLabel={t('discover.a11yCover')}
                        style={styles.coverWrap}
                    >
                        <PlayerCoverArt artwork={item.artwork} size={coverSize} />
                    </Pressable>
                    <View style={styles.info}>
                        <Text
                            size="2xl"
                            weight="bold"
                            color="coverText"
                            numberOfLines={1}
                        >
                            {title}
                        </Text>
                        <Text size="md" color="coverTextSecondary" numberOfLines={1}>
                            {artist}
                        </Text>
                    </View>
                </View>
                <View style={styles.lower}>
                    {active ? (
                        <>
                            <Progress key={mediaKey(item)} />
                            <PlayControls />
                        </>
                    ) : null}
                    <View style={styles.hintRow}>
                        <Icon
                            name="chevron-up"
                            size="xs"
                            color="coverTextSecondary"
                        />
                        <Text size="xs" color="coverTextSecondary">
                            {t('discover.swipeHint')}
                        </Text>
                    </View>
                </View>
            </View>
        </View>
    );
});

/**
 * 首页发现流：默认首屏就是「猜你喜欢」，直接进入全屏播放页
 * 竖向分页 —— 上滑 / 下滑切歌，滑到哪首就播哪首，播完自动接队列里下一首并跟页
 * 推荐仍由本地混合算法生成，播放地址走现有插件解析，插件协议零改动
 */
export default function DiscoverScreen() {
    const t = useT();
    const navigation = useNavigation();
    const insets = useSafeAreaInsets();
    const { width, height } = useWindowDimensions();
    const { snapshot, loading, refresh } = useRecommendations();
    const items = useMemo(
        () => (snapshot?.items ?? []).slice(0, FEED_LIMIT),
        [snapshot],
    );
    const current = useCurrentMusic();
    const currentKey = current ? mediaKey(current) : null;
    // 从音乐库 / 其他页播了歌再回到发现流：当前曲不在推荐里时把它插到最前，
    // 避免「页面是 A、进度与控件却是 B」的错位；滑到下一首即回到推荐队列
    const feedItems = useMemo<Recommendation[]>(() => {
        if (!current || !currentKey) {
            return items;
        }
        if (items.some(rec => mediaKey(rec.item) === currentKey)) {
            return items;
        }
        return [
            {
                item: current,
                score: 0,
                reason: 'session',
                breakdown: {
                    cf: 0,
                    content: 0,
                    session: 0,
                    affinity: 0,
                    popularity: 0,
                    penalty: 0,
                    diversity: 0,
                },
            },
            ...items,
        ];
    }, [current, currentKey, items]);
    const musicList = useMemo(
        () => feedItems.map(rec => rec.item),
        [feedItems],
    );

    const pagerRef = useRef<PagerView>(null);
    const indexRef = useRef(0);
    const bootstrappedRef = useRef(false);
    const [index, setIndex] = useState(0);

    const openDrawer = useCallback(() => {
        navigation.dispatch(DrawerActions.openDrawer());
    }, [navigation]);
    const openLibrary = useCallback(() => {
        navigation.navigate('Library');
    }, [navigation]);
    const openPlayer = useCallback(() => {
        navigation.navigate('MusicDetail');
    }, [navigation]);

    const regenerate = useCallback(() => {
        recommend.clearCache();
        refresh(true).catch(() => {});
    }, [refresh]);

    // 首屏有推荐就立刻起播：会话里已有当前曲且就在推荐里则保留它，否则直接播第一首
    useEffect(() => {
        if (items.length === 0 || bootstrappedRef.current) {
            return;
        }
        bootstrappedRef.current = true;
        const cur = player.getCurrentMusic();
        const curKey = cur ? mediaKey(cur) : null;
        const pos = curKey
            ? items.findIndex(rec => mediaKey(rec.item) === curKey)
            : -1;
        if (pos >= 0) {
            indexRef.current = pos;
            setIndex(pos);
            pagerRef.current?.setPageWithoutAnimation(pos);
            return;
        }
        indexRef.current = 0;
        setIndex(0);
        const first = items[0];
        if (!first) {
            return;
        }
        player.replaceQueueAndPlay(first.item, musicList).catch(() => {});
    }, [items, musicList]);

    // 外部切歌（播完自动下一首 / 播放条换歌 / 控制中心）→ 翻页跟到当前曲
    useEffect(() => {
        if (!currentKey || feedItems.length === 0) {
            return;
        }
        const pos = feedItems.findIndex(
            rec => mediaKey(rec.item) === currentKey,
        );
        if (pos < 0 || pos === indexRef.current) {
            return;
        }
        indexRef.current = pos;
        setIndex(pos);
        pagerRef.current?.setPageWithoutAnimation(pos);
    }, [currentKey, feedItems]);

    // 手指滑到哪一页就播哪一首；滑动过程中落点已同步则跳过（避免重复装槽）
    const onPageSelected = useCallback(
        (e: PagerViewOnPageSelectedEvent) => {
            const pos = e.nativeEvent.position;
            indexRef.current = pos;
            setIndex(pos);
            const rec = feedItems[pos];
            if (!rec) {
                return;
            }
            const cur = player.getCurrentMusic();
            if (cur && mediaKey(cur) === mediaKey(rec.item)) {
                return;
            }
            player.replaceQueueAndPlay(rec.item, musicList).catch(() => {});
        },
        [feedItems, musicList],
    );

    if (items.length === 0) {
        const leading = {
            icon: 'menu' as const,
            label: t('home.a11y.openDrawer'),
            onPress: openDrawer,
        };
        return (
            <Screen edges={[]}>
                <AppBar
                    title={t('discover.title')}
                    leading={leading}
                    actions={[
                        {
                            icon: 'refresh-cw' as IconName,
                            label: t('discover.refresh'),
                            onPress: regenerate,
                        },
                    ]}
                />
                {loading ? (
                    <View style={styles.state}>
                        <Spinner size="lg" color="primary" />
                        <Text size="sm" color="textSecondary">
                            {t('discover.loading')}
                        </Text>
                    </View>
                ) : (
                    <ContentUnavailable
                        icon="disc-3"
                        title={t('discover.emptyTitle')}
                        description={t('discover.emptyHint')}
                        action={{
                            label: t('discover.goLibrary'),
                            icon: 'list-music',
                            onPress: openLibrary,
                        }}
                    />
                )}
            </Screen>
        );
    }

    const coverSize = Math.max(
        120,
        Math.min(width - layout.screenGutter * 2, height * 0.38, 360),
    );
    const topInset = insets.top + layout.appBarHeight + space.sm;
    const bottomInset = insets.bottom + space.lg;
    const barStyle = { paddingTop: insets.top };

    return (
        <Screen background="coverVeil" edges={[]}>
            <KeepScreenAwake tag="discover" />
            <PagerView
                ref={pagerRef}
                style={styles.pager}
                orientation="vertical"
                initialPage={0}
                overScrollMode="never"
                onPageSelected={onPageSelected}
            >
                {feedItems.map((rec, i) => (
                    <View key={mediaKey(rec.item)} style={styles.slot}>
                        <DiscoverSlide
                            rec={rec}
                            active={i === index}
                            coverSize={coverSize}
                            topInset={topInset}
                            bottomInset={bottomInset}
                            onOpenPlayer={openPlayer}
                        />
                    </View>
                ))}
            </PagerView>
            {/* 浮在翻页之上的顶栏：透明底，文字用沉浸页恒浅的 cover 令牌 */}
            <View style={[styles.topBar, barStyle]} pointerEvents="box-none">
                <IconButton
                    icon="menu"
                    tone="coverText"
                    onPress={openDrawer}
                    accessibilityLabel={t('home.a11y.openDrawer')}
                />
                <Text
                    size="lg"
                    weight="bold"
                    color="coverText"
                    numberOfLines={1}
                    style={styles.topTitle}
                >
                    {t('discover.title')}
                </Text>
                <View style={styles.topActions}>
                    <Text size="xs" color="coverTextSecondary">
                        {index + 1}/{feedItems.length}
                    </Text>
                    <IconButton
                        icon="refresh-cw"
                        tone="coverText"
                        onPress={regenerate}
                        accessibilityLabel={t('discover.refresh')}
                    />
                    <IconButton
                        icon="list-music"
                        tone="coverText"
                        onPress={openLibrary}
                        accessibilityLabel={t('discover.library')}
                    />
                </View>
            </View>
        </Screen>
    );
}

const styles = StyleSheet.create({
    pager: {
        flex: 1,
    },
    slot: {
        flex: 1,
    },
    page: {
        flex: 1,
    },
    slide: {
        flex: 1,
        paddingHorizontal: layout.screenGutter,
        justifyContent: 'space-between',
        gap: space.md,
    },
    upper: {
        flex: 1,
        justifyContent: 'center',
        gap: space.lg,
    },
    chipRow: {
        flexDirection: 'row',
    },
    chip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.xs,
        paddingHorizontal: space.sm,
        paddingVertical: space.xs,
        borderRadius: 999,
        maxWidth: '90%',
    },
    chipText: {
        flexShrink: 1,
    },
    coverWrap: {
        alignItems: 'center',
        justifyContent: 'center',
    },
    info: {
        gap: space.xs,
    },
    lower: {
        gap: space.md,
    },
    hintRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: space.xs,
    },
    topBar: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: space.sm,
    },
    topTitle: {
        flex: 1,
        textAlign: 'center',
    },
    topActions: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.xs,
    },
    state: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        gap: space.md,
    },
});
