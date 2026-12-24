/**
 * 统一全屏播放页：首页（原「发现流」）与「正在播放」路由共用同一套 UI
 *
 * - 上下滑：切歌（走当前播放队列，随队列增删自动跟页）
 * - 左右滑：封面 / 歌词（当前曲内切换，可记忆到下一首）
 * - 右上角「…」：原封面工具行与歌词工具行的全部动作都收进这张表（首页额外带「换一批 / 音乐库」）
 * - 播到推荐队列最后一首时，后台自动续接新一批 20 首追加进队列（见 useQueueAutoExtend）
 */
import { DrawerActions, useNavigation } from '@react-navigation/native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import PagerView, {
    type PagerViewOnPageScrollEvent,
    type PagerViewOnPageSelectedEvent,
} from 'react-native-pager-view';
import { useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppBar } from '@/components/layout/AppBar';
import { Screen } from '@/components/layout/Screen';
import { ContentUnavailable } from '@/components/ui/ContentUnavailable';
import { Spinner } from '@/components/ui/Spinner';
import { Text } from '@/components/ui/Text';
import { config } from '@/core/config';
import { player, useCurrentMusic, useQueue } from '@/core/player';
import {
    recommend,
    useRecommendations,
    type Recommendation,
} from '@/core/recommend';
import { layout, space } from '@/design';
import { useT } from '@/i18n';
import { mediaKey } from '@/utils/media';
import { KeepScreenAwake } from '@/widgets/player/KeepScreenAwake';

import {
    markRecommendationQueue,
    useQueueAutoExtend,
} from '../hooks/useQueueAutoExtend';
import { PLAYER_COMPACT_NAV_HEIGHT, PLAYER_NAV_HEIGHT } from '../lib/layout';
import { type NowPlayingMode } from '../lib/mode';

import { NowPlayingNav } from './NowPlayingNav';
import { NowPlayingMoreButton } from './NowPlayingToolsMenu';
import { PlayerPage } from './PlayerPage';

import type { IconName } from '@/components/ui/icons.generated';
import type { ActionSheetItem } from '@/widgets/overlays/ActionSheetPanel';

/** 每次推荐流起播 / 续接的曲目数（与 PlayerPage 共用口径） */
const FEED_BATCH = 20;

/** 矮窗口（横屏 / 分屏）判据：收紧播放键与底距 */
const COMPACT_HEIGHT = 560;

const modeToIndex = (m: NowPlayingMode) => (m === 'cover' ? 0 : 1);

/**
 * 统一全屏播放页
 * @param home 首页实例：首键为抽屉菜单、启动时自动以推荐流起播、菜单多出「换一批 / 音乐库」；
 *             非首页实例（堆栈里的播放页）首键为返回
 */
export function PlayerScreen({ home = false }: { home?: boolean }) {
    const t = useT();
    const navigation = useNavigation();
    const insets = useSafeAreaInsets();
    const { width, height } = useWindowDimensions();
    const queue = useQueue();
    const current = useCurrentMusic();
    const { snapshot, loading } = useRecommendations();
    const compact = height < COMPACT_HEIGHT;
    const navHeight = compact ? PLAYER_COMPACT_NAV_HEIGHT : PLAYER_NAV_HEIGHT;

    const recItems = useMemo(
        () => (snapshot?.items ?? []).slice(0, FEED_BATCH),
        [snapshot],
    );
    const recByKey = useMemo(() => {
        const map = new Map<string, Recommendation>();
        for (const rec of snapshot?.items ?? []) {
            map.set(mediaKey(rec.item), rec);
        }
        return map;
    }, [snapshot]);

    const currentKey = current ? mediaKey(current) : null;
    const activeIndex = useMemo(() => {
        if (!currentKey) {
            return -1;
        }
        return queue.findIndex(item => mediaKey(item) === currentKey);
    }, [queue, currentKey]);

    // —— 首页实例：首次拿到推荐且队列为空时，以推荐流起播 ——
    const bootedRef = useRef(false);
    useEffect(() => {
        if (!home || bootedRef.current || recItems.length === 0) {
            return;
        }
        bootedRef.current = true;
        if (player.getQueue().length > 0) {
            // 已有会话恢复的队列：不覆盖
            return;
        }
        const first = recItems[0];
        if (!first) {
            return;
        }
        const list = recItems.map(rec => rec.item);
        markRecommendationQueue(list);
        player.replaceQueueAndPlay(first.item, list).catch(() => {});
    }, [home, recItems]);

    // 播完推荐队列最后一首前，后台自动续接新的一批（首页与其他入口都挂；非推荐队列内部会自动跳过）
    useQueueAutoExtend(true);

    // —— 换一批：清缓存、强制重排，并用新的前 20 首替换队列 ——
    const regenerate = useCallback(async () => {
        recommend.clearCache();
        try {
            const snap = await recommend.refresh({ force: true });
            const list = snap.items.slice(0, FEED_BATCH).map(rec => rec.item);
            const first = list[0];
            if (!first) {
                return;
            }
            markRecommendationQueue(list);
            await player.replaceQueueAndPlay(first, list);
        } catch {
            // 失败保留当前队列
        }
    }, []);

    const openDrawer = useCallback(() => {
        navigation.dispatch(DrawerActions.openDrawer());
    }, [navigation]);
    const goBack = useCallback(() => {
        if (navigation.canGoBack()) {
            navigation.goBack();
        }
    }, [navigation]);
    const openLibrary = useCallback(() => {
        navigation.navigate('Library');
    }, [navigation]);

    const extraItems = useMemo<ActionSheetItem[]>(
        () =>
            home
                ? [
                      {
                          icon: 'refresh-cw',
                          label: t('discover.refresh'),
                          onPress: () => {
                              regenerate().catch(() => {});
                          },
                      },
                      {
                          icon: 'list-music',
                          label: t('discover.library'),
                          onPress: openLibrary,
                      },
                  ]
                : [],
        [home, t, regenerate, openLibrary],
    );

    // —— 竖向翻页（切歌）——
    const pagerRef = useRef<PagerView>(null);
    const pageRef = useRef(-1);
    const lastQueueRef = useRef(queue);
    useEffect(() => {
        const queueChanged = lastQueueRef.current !== queue;
        lastQueueRef.current = queue;
        if (activeIndex < 0) {
            return;
        }
        if (!queueChanged && activeIndex === pageRef.current) {
            return;
        }
        pageRef.current = activeIndex;
        pagerRef.current?.setPageWithoutAnimation(activeIndex);
    }, [activeIndex, queue]);

    const onPageSelected = useCallback(
        (e: PagerViewOnPageSelectedEvent) => {
            const pos = e.nativeEvent.position;
            pageRef.current = pos;
            const item = queue[pos];
            if (!item) {
                return;
            }
            const cur = player.getCurrentMusic();
            if (cur && mediaKey(cur) === mediaKey(item)) {
                return;
            }
            // 队列内切歌：只切槽，不重排队列（保留随机 / 循环语义）
            player.play(item).catch(() => {});
        },
        [queue],
    );

    // —— 横向翻页（封面 / 歌词），模式跨歌保留 ——
    const [mode, setMode] = useState<NowPlayingMode>(
        () => config.get('musicDetail.defaultView') ?? 'cover',
    );
    const pagerPosition = useSharedValue(modeToIndex(mode));
    const innerRef = useRef<PagerView>(null);
    const settledInnerRef = useRef(modeToIndex(mode));

    useEffect(() => {
        const target = modeToIndex(mode);
        if (target !== settledInnerRef.current) {
            innerRef.current?.setPage(target);
        }
    }, [mode]);

    // 活动页换人（切歌）后：新的横向 pager 从当前模式起步，下划线位置也对齐
    useEffect(() => {
        const target = modeToIndex(mode);
        settledInnerRef.current = target;
        pagerPosition.value = target;
    }, [activeIndex, mode, pagerPosition]);

    const onInnerPageScroll = useCallback(
        (e: PagerViewOnPageScrollEvent) => {
            pagerPosition.value = e.nativeEvent.position + e.nativeEvent.offset;
        },
        [pagerPosition],
    );
    const onInnerPageSelected = useCallback(
        (e: PagerViewOnPageSelectedEvent) => {
            const pos = e.nativeEvent.position;
            settledInnerRef.current = pos;
            setMode(pos === 0 ? 'cover' : 'lyric');
        },
        [],
    );

    // —— 空态：还没有队列（首次启动正在起播 / 无推荐）——
    if (queue.length === 0) {
        const leading = home
            ? {
                  icon: 'menu' as IconName,
                  label: t('home.a11y.openDrawer'),
                  onPress: openDrawer,
              }
            : {
                  icon: 'chevron-left' as IconName,
                  label: t('common.back'),
                  onPress: goBack,
              };
        const actions = home
            ? [
                  {
                      icon: 'refresh-cw' as IconName,
                      label: t('discover.refresh'),
                      onPress: () => {
                          regenerate().catch(() => {});
                      },
                  },
              ]
            : [];
        return (
            <Screen edges={[]}>
                <AppBar
                    title={t('discover.title')}
                    leading={leading}
                    actions={actions}
                />
                {loading || recItems.length > 0 ? (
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
    const topInset = insets.top + navHeight + space.sm;
    const bottomInset = insets.bottom + space.xl;
    const safeIndex = activeIndex >= 0 ? activeIndex : 0;
    const positionText = `${safeIndex + 1}/${queue.length}`;

    return (
        <Screen background="coverVeil" edges={[]}>
            <KeepScreenAwake tag="player" />
            <PagerView
                ref={pagerRef}
                style={styles.vPager}
                orientation="vertical"
                initialPage={safeIndex}
                overScrollMode="never"
                // 歌词页单独关掉竖向切歌：上下滑只滚动歌词，左右滑回封面页才恢复切歌
                scrollEnabled={mode === 'cover'}
                onPageSelected={onPageSelected}
            >
                {queue.map((item, i) => (
                    <View key={mediaKey(item)} style={styles.slot}>
                        <PlayerPage
                            item={item}
                            rec={recByKey.get(mediaKey(item))}
                            active={i === activeIndex}
                            neighbor={Math.abs(i - safeIndex) <= 1}
                            mode={mode}
                            coverSize={coverSize}
                            compact={compact}
                            topInset={topInset}
                            bottomInset={bottomInset}
                            navHeight={navHeight}
                            positionText={positionText}
                            innerRef={innerRef}
                            onInnerPageScroll={onInnerPageScroll}
                            onInnerPageSelected={onInnerPageSelected}
                        />
                    </View>
                ))}
            </PagerView>
            {/* 浮在翻页之上的顶栏：透明底，文字用沉浸页恒浅的 cover 令牌 */}
            <View
                style={[styles.topBar, { paddingTop: insets.top }]}
                pointerEvents="box-none"
            >
                <NowPlayingNav
                    position={pagerPosition}
                    mode={mode}
                    onModeChange={setMode}
                    compact={compact}
                    leadingIcon={home ? 'menu' : 'chevron-left'}
                    leadingLabel={
                        home ? t('home.a11y.openDrawer') : t('common.back')
                    }
                    onLeadingPress={home ? openDrawer : goBack}
                    trailing={<NowPlayingMoreButton extraItems={extraItems} />}
                />
            </View>
        </Screen>
    );
}

const styles = StyleSheet.create({
    vPager: {
        flex: 1,
    },
    slot: {
        flex: 1,
    },
    topBar: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
    },
    state: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        gap: space.md,
    },
});
