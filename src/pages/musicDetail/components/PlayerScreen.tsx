/**
 * 统一全屏播放页：首页（原「发现流」）与「正在播放」路由共用同一套 UI
 *
 * - 顶栏：菜单 / 返回 · 页面标题 · 搜索
 * - 中部：全屏封面（封面模式）/ 歌词（歌词模式），左右滑切换
 * - 上下滑：切歌（歌词页关闭竖向切歌，上下滑只滚歌词）；推荐流模式下无限下滑（像抖音一样一直有新歌）
 * - 底部：歌名/歌手/音质 · 收藏/不喜欢/评论/下载 | 队列/更多 · 细进度条 · 音乐库/播放暂停/歌词三键
 * - 猜你喜欢队列固定 10 首滑动窗口：播到最后 2 首时后台从推荐候选补歌到队尾并剔除队首旧歌
 *   （见 useQueueAutoExtend，全局宿主挂载）；万一滑到末尾还没补上，末尾有「加载下一首」占位页
 *   接住这次滑动，补上后自动播放下一首
 */
import { DrawerActions, useNavigation } from '@react-navigation/native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, StyleSheet, useWindowDimensions, View } from 'react-native';
import PagerView, {
    type PagerViewOnPageSelectedEvent,
} from 'react-native-pager-view';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppBar } from '@/components/layout/AppBar';
import { Screen } from '@/components/layout/Screen';
import { ContentUnavailable } from '@/components/ui/ContentUnavailable';
import { Spinner } from '@/components/ui/Spinner';
import { Text } from '@/components/ui/Text';
import { config } from '@/core/config';
import { player, useCurrentMusic, useQueue } from '@/core/player';
import {
    isRecommendationQueue,
    markRecommendationQueue,
    RECOMMEND_FEED_SIZE,
    recommend,
    useRecommendations,
    type Recommendation,
} from '@/core/recommend';
import { space } from '@/design';
import { useT } from '@/i18n';
import { mediaKey } from '@/utils/media';
import { Backdrop } from '@/widgets/player/Backdrop';
import { KeepScreenAwake } from '@/widgets/player/KeepScreenAwake';

import { appendNextFeedBatch } from '../hooks/useQueueAutoExtend';
import { PLAYER_COMPACT_NAV_HEIGHT, PLAYER_NAV_HEIGHT } from '../lib/layout';
import { type NowPlayingMode } from '../lib/mode';
import { syncPagerWindow } from '../lib/pagerWindow';
import { isWidePlayerLayout } from '../lib/wideLayout';

import { PlayerPage } from './PlayerPage';
import { PlayerTopBar } from './PlayerTopBar';

import type { PagerWindow } from '../lib/pagerWindow';
import type { IconName } from '@/components/ui/icons.generated';
import type { MusicItem } from '@/types';
import type { ActionSheetItem } from '@/widgets/overlays/ActionSheetPanel';

/** 推荐流起播曲目数：滑动窗口固定 10 首（见 core/recommend/feedQueue） */
const FEED_BATCH = RECOMMEND_FEED_SIZE;

/** 矮窗口（横屏 / 分屏）判据：顶栏收一档 */
const COMPACT_HEIGHT = 560;

const modeToIndex = (m: NowPlayingMode) => (m === 'cover' ? 0 : 1);

/**
 * 推荐流末尾的「加载下一首」占位页：无限下滑时若下一批还没补上，先接住这次滑动；
 * 新一批追加进队列后这一页自动变成新歌页并开始播放（见 PlayerScreen 的 pendingFeedPlayRef）
 */
function FeedLoadingPage({ artwork }: { artwork?: string }) {
    const t = useT();
    return (
        <View style={styles.feedLoading}>
            <Backdrop artwork={artwork} />
            <View style={styles.feedLoadingCenter}>
                <Spinner size="lg" color="coverText" />
                <Text size="sm" color="coverTextSecondary">
                    {t('musicDetail.feedLoadingNext')}
                </Text>
            </View>
        </View>
    );
}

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
    const { snapshot, loading } = useRecommendations({ autoRefresh: home });
    const compact = height < COMPACT_HEIGHT;
    // 横屏宽屏（平板横屏 / 车机横屏）：覆盖层改走两栏宽屏播放页
    const wide = isWidePlayerLayout(width, height);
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

    // —— 外层 PagerView 的页窗口：只增不删（见 lib/pagerWindow）——
    // 推荐流滑动窗口会剔除队首旧歌；直接删 PagerView 子页会让原生 ViewPager2 页视图错位（按钮点不动）
    const windowRef = useRef<PagerWindow<MusicItem>>({ epoch: 0, rows: [] });
    const prevQueueRef = useRef<readonly MusicItem[]>([]);
    const synced = syncPagerWindow(
        windowRef.current,
        prevQueueRef.current,
        queue,
        mediaKey,
    );
    windowRef.current = synced.window;
    prevQueueRef.current = queue;
    const rows = synced.window.rows;
    const pagerEpoch = synced.window.epoch;
    // rows = 历史占位页 + 当前队列页（尾部与 queue 一一对应）
    const queueOffset = rows.length - queue.length;
    const activeRowIndex = activeIndex >= 0 ? queueOffset + activeIndex : -1;
    const safeIndex = activeRowIndex >= 0 ? activeRowIndex : 0;
    /** 新挂载的 PagerView 实际以哪一页作为 initialPage（重挂时由它决定要不要再 setPage 对齐） */
    const initialPageRef = useRef({ epoch: 0, page: 0 });
    if (synced.epochChanged) {
        initialPageRef.current = { epoch: pagerEpoch, page: safeIndex };
    }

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

    // 当前队列是否整份由推荐流生成：是的话就是抖音式无限流，末尾挂加载占位页
    const feedMode = useMemo(() => isRecommendationQueue(queue), [queue]);

    // 推荐队列滑动窗口补歌由 RootNavigator 的全局宿主统一处理（任何页面播放都能续上）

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
    const openSearch = useCallback(() => {
        navigation.navigate('SearchPage');
    }, [navigation]);

    // 首页实例专属入口：只留「换一批」——音乐库与封面底部左键重复，已从菜单剔除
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
                  ]
                : [],
        [home, t, regenerate],
    );

    // —— 竖向翻页（切歌）——
    const pagerRef = useRef<PagerView>(null);
    const pageRef = useRef(-1);
    /** 停在末尾「加载下一首」占位页上：新一批追加进来后自动播放补上的第一首新歌 */
    const pendingFeedPlayRef = useRef(false);
    /** onPageSelected 读最新值，避免回调重建 / 闭包过期 */
    const queueRef = useRef(queue);
    queueRef.current = queue;
    const queueOffsetRef = useRef(queueOffset);
    queueOffsetRef.current = queueOffset;
    const activeQueueIndexRef = useRef(activeIndex);
    activeQueueIndexRef.current = activeIndex;
    const epochRef = useRef(pagerEpoch);
    /** 回前台强制对齐标记：后台期间原生页位置可能与 pageRef 失配 */
    const forceAlignRef = useRef(false);
    const [foregroundTick, setForegroundTick] = useState(0);

    useEffect(() => {
        const sub = AppState.addEventListener('change', state => {
            if (state === 'active') {
                forceAlignRef.current = true;
                setForegroundTick(v => v + 1);
                // 亮屏那一帧原生页视图可能还没恢复，补一帧兜底对齐到当前曲
                setTimeout(() => {
                    const idx = activeQueueIndexRef.current;
                    const offset = queueOffsetRef.current;
                    if (idx >= 0) {
                        pagerRef.current?.setPageWithoutAnimation(offset + idx);
                    }
                }, 0);
            }
        });
        return () => sub.remove();
    }, []);

    useEffect(() => {
        // 停在占位页等新歌：窗口滑动补进新歌后，当前曲后面有了下一首 → 自动播它
        if (pendingFeedPlayRef.current) {
            if (!isRecommendationQueue(queue)) {
                pendingFeedPlayRef.current = false;
            } else {
                const cur = player.getCurrentMusic();
                const curIdx = cur
                    ? queue.findIndex(
                          item => mediaKey(item) === mediaKey(cur),
                      )
                    : -1;
                if (curIdx >= 0 && curIdx + 1 < queue.length) {
                    pendingFeedPlayRef.current = false;
                    const next = queue[curIdx + 1];
                    if (next) {
                        player.play(next).catch(() => {});
                    }
                }
                return;
            }
        }
        if (activeIndex < 0) {
            return;
        }
        const target = queueOffset + activeIndex;
        if (epochRef.current !== pagerEpoch) {
            // 按新 epoch 重挂：原生起始页是挂载时的 initialPage，若当前曲后来才确定则需补一次对齐
            epochRef.current = pagerEpoch;
            pageRef.current =
                initialPageRef.current.epoch === pagerEpoch
                    ? initialPageRef.current.page
                    : safeIndex;
        }
        const force = forceAlignRef.current;
        if (pageRef.current === target && !force) {
            // 当前曲所在页没变：滑动窗口剔除队首 / 追加新页时页下标保持不变，不打断正在进行的滑动
            return;
        }
        forceAlignRef.current = false;
        pageRef.current = target;
        pagerRef.current?.setPageWithoutAnimation(target);
    }, [queue, activeIndex, queueOffset, pagerEpoch, safeIndex, foregroundTick]);

    const onPageSelected = useCallback(
        (e: PagerViewOnPageSelectedEvent) => {
            const pos = e.nativeEvent.position;
            pageRef.current = pos;
            const liveQueue = queueRef.current;
            const offset = queueOffsetRef.current;
            if (pos >= offset + liveQueue.length) {
                // 滑到末尾占位页：立即催一次续接，并暂停当前曲（避免这首播完自动绕回队首），新歌到了自动起播
                pendingFeedPlayRef.current = true;
                player.pause().catch(() => {});
                appendNextFeedBatch().catch(() => {});
                return;
            }
            if (pos < offset) {
                // 历史占位页（已滑出推荐窗口的旧歌）：不重播旧歌，弹回当前曲所在页
                const back = offset + Math.max(0, activeQueueIndexRef.current);
                pageRef.current = back;
                pagerRef.current?.setPageWithoutAnimation(back);
                return;
            }
            pendingFeedPlayRef.current = false;
            const item = liveQueue[pos - offset];
            if (!item) {
                return;
            }
            const cur = player.getCurrentMusic();
            if (cur && mediaKey(cur) === mediaKey(item)) {
                // 从占位页 / 历史页滑回当前这首：若刚才暂停了就恢复播放
                player.play().catch(() => {});
                return;
            }
            // 队列内切歌：只切槽，不重排队列（保留随机 / 循环语义）
            player.play(item).catch(() => {});
        },
        [],
    );

    // —— 横向翻页（封面 / 歌词），模式跨歌保留 ——
    const [mode, setMode] = useState<NowPlayingMode>(
        () => config.get('musicDetail.defaultView') ?? 'cover',
    );
    const innerRef = useRef<PagerView>(null);
    const settledInnerRef = useRef(modeToIndex(mode));

    useEffect(() => {
        const target = modeToIndex(mode);
        if (target !== settledInnerRef.current) {
            innerRef.current?.setPage(target);
        }
    }, [mode]);

    // 活动页换人（切歌）后：新的横向 pager 从当前模式起步
    useEffect(() => {
        settledInnerRef.current = modeToIndex(mode);
    }, [activeIndex, mode]);

    const onInnerPageSelected = useCallback(
        (e: PagerViewOnPageSelectedEvent) => {
            const pos = e.nativeEvent.position;
            settledInnerRef.current = pos;
            setMode(pos === 0 ? 'cover' : 'lyric');
        },
        [],
    );

    const toggleMode = useCallback(() => {
        setMode(prev => (prev === 'cover' ? 'lyric' : 'cover'));
    }, []);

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

    const topInset = insets.top + navHeight + space.sm;
    const bottomInset = insets.bottom + space.lg;
    const lastArtwork = queue[queue.length - 1]?.artwork;

    // PagerView 内部会对每个子元素取 props（Children.map 会遍历到 null 并直接崩），
    // 所以条件性的占位页只能拼进数组，不能写成 `{cond ? <X/> : null}`；
    // rows 只增不删：历史页保留页槽（只作占位 / 滑动预览，不参与点播），新页只插在末尾占位页之前
    const pages = rows.map((row, i) => (
        <View key={row.key} style={styles.slot}>
            <PlayerPage
                item={row.item}
                rec={recByKey.get(row.key)}
                active={i === activeRowIndex}
                neighbor={Math.abs(i - safeIndex) <= 1}
                mode={mode}
                topInset={topInset}
                bottomInset={bottomInset}
                compact={compact}
                wide={wide}
                innerRef={innerRef}
                onInnerPageSelected={onInnerPageSelected}
                onToggleMode={toggleMode}
                extraItems={extraItems}
            />
        </View>
    ));
    if (feedMode) {
        pages.push(
            <View key="__feed_loading__" style={styles.slot}>
                <FeedLoadingPage artwork={lastArtwork} />
            </View>,
        );
    }

    return (
        <Screen background="coverVeil" edges={[]}>
            <KeepScreenAwake tag="player" />
            <PagerView
                key={pagerEpoch}
                ref={pagerRef}
                style={styles.vPager}
                orientation="vertical"
                initialPage={safeIndex}
                overScrollMode="never"
                // 歌词页单独关掉竖向切歌：上下滑只滚动歌词，左右滑回封面页才恢复切歌；
                // 宽屏歌词常驻右栏，同理关闭竖向切歌手势（切歌用左栏上一首 / 下一首）
                scrollEnabled={!wide && mode === 'cover'}
                onPageSelected={onPageSelected}
            >
                {pages}
            </PagerView>
            {/* 浮在翻页之上的顶栏：透明底，文字用沉浸页恒浅的 cover 令牌 */}
            <View
                style={[styles.topBar, { paddingTop: insets.top }]}
                pointerEvents="box-none"
            >
                <PlayerTopBar
                    title={
                        home
                            ? t('musicDetail.recommendTitle')
                            : t('musicDetail.nowPlayingTitle')
                    }
                    leadingIcon={home ? 'menu' : 'chevron-left'}
                    leadingLabel={
                        home ? t('home.a11y.openDrawer') : t('common.back')
                    }
                    onLeadingPress={home ? openDrawer : goBack}
                    onSearch={openSearch}
                    compact={compact}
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
    feedLoading: {
        flex: 1,
    },
    feedLoadingCenter: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        gap: space.md,
    },
});
