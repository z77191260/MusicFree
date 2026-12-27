/**
 * 单个歌曲页：
 * - 活动页：全屏封面（封面模式，完整显示 + 边缘羽化 + 同色模糊底）/ 歌词（歌词模式），左右滑切换；
 *   封面页顶部空出的氛围区展示「歌名 - 歌手 + 当前歌词」；底部为信息、工具、进度与三键
 * - 非活动页：相邻页只铺同款全屏封面占位，远处页只留空壳，长无限流挂几十上百页也不拖慢
 * - 竖向切歌由外层 PagerView 负责；歌词页在外层关闭竖向滚动，上下滑只滚歌词
 */
import { Image as ExpoImage } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import {
    memo,
    useCallback,
    useEffect,
    useId,
    useState,
    type RefObject,
} from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import PagerView, {
    type PagerViewOnPageSelectedEvent,
} from 'react-native-pager-view';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, {
    Defs,
    Image as SvgImage,
    LinearGradient as SvgLinearGradient,
    Mask,
    Rect,
    Stop,
} from 'react-native-svg';

import { useResolvedArtwork } from '@/components/hooks/useResolvedArtwork';
import { layout, useColors } from '@/design';
import { useT } from '@/i18n';
import { colord } from '@/utils/color';
import { mediaKey } from '@/utils/media';
import { firstNonBlank } from '@/utils/text';
import {
    Backdrop,
    BackdropVeil,
} from '@/widgets/player/Backdrop';
import {
    containCoverRect,
    coverAspectRatioFromEvent,
} from '@/widgets/player/coverGeometry';

import { type NowPlayingMode } from '../lib/mode';

import { LyricToggles } from './LyricToggles';
import { LyricView } from './LyricView';
import { NowPlayingHead } from './NowPlayingHead';
import { PlayerDock } from './PlayerDock';
import { PlayerWide } from './PlayerWide';

import type { Recommendation } from '@/core/recommend';
import type { PlainKey } from '@/i18n';
import type { MusicItem } from '@/types';
import type { ActionSheetItem } from '@/widgets/overlays/ActionSheetPanel';

const modeToIndex = (m: NowPlayingMode) => (m === 'cover' ? 0 : 1);

// 封面上下边缘羽化长度：占封面高度的比例，并有上下限（dp）
const FEATHER_RATIO = 0.16;
const FEATHER_MAX = 96;
const FEATHER_MIN = 16;

const REASON_KEYS: Record<Recommendation['reason'], PlainKey> = {
    coplay: 'recommendForYou.reason.coplay',
    similar: 'recommendForYou.reason.similar',
    artist: 'recommendForYou.reason.artist',
    session: 'recommendForYou.reason.session',
    favorite: 'recommendForYou.reason.favorite',
    hot: 'recommendForYou.reason.hot',
    explore: 'recommendForYou.reason.explore',
};

/**
 * 全屏封面：
 * - 原图按自身比例 contain 完整显示（不裁切、不拉伸变形），底层 Backdrop 用同一矩形
 *   铺镜像模糊底，边缘颜色连续
 * - 封面本身在上/下边缘做 alpha 羽化（SVG 渐变蒙版），像参考的沉浸播放页一样溶进背景，
 *   不再出现一条硬直线；文字由上层统一的一张 veil 保证对比度
 */
const HeroArtwork = memo(function HeroArtworkBase({
    artwork,
}: {
    artwork?: string;
}) {
    const window = useWindowDimensions();
    const insets = useSafeAreaInsets();
    const width = Math.max(0, window.width - insets.left - insets.right);
    const height = window.height;
    const uri =
        typeof artwork === 'string' && artwork.trim() ? artwork : undefined;
    // 需鉴权的封面（如飞牛音乐）：先由 JS 侧带 Cookie 下载到本地缓存，SVG 图与 expo-image 量尺寸
    // 都拿解析后的 file:// 地址；解析中不出图（避免原 URL 必然失败 / 量不到比例）
    const resolved = useResolvedArtwork(uri);
    const loadUri = resolved.pending ? undefined : resolved.uri;
    // 记住「哪张图量到的比例」：换歌先按正方起步，图加载完再校正
    const [natural, setNatural] = useState<{
        uri: string;
        ratio: number;
    } | null>(null);
    const rawId = useId();
    // SVG Image 命中 Fresco 内存缓存时不会再派发 onLoad，比例不能只靠它；
    // 走 expo-image（与氛围底同一缓存）主动量一次尺寸，命中缓存时几乎即时返回
    useEffect(() => {
        if (!uri || !loadUri) {
            return;
        }
        let cancelled = false;
        const loadSource =
            loadUri === uri && resolved.headers
                ? { uri: loadUri, headers: resolved.headers }
                : loadUri;
        ExpoImage.loadAsync(loadSource)
            .then(ref => {
                if (cancelled || !(ref.width > 0) || !(ref.height > 0)) {
                    return;
                }
                const ratio = ref.width / ref.height;
                setNatural(prev =>
                    prev && prev.uri === uri && prev.ratio === ratio
                        ? prev
                        : { uri, ratio },
                );
            })
            .catch(() => {
                // 量不到就按正方处理，背景仍由氛围底兜住
            });
        return () => {
            cancelled = true;
        };
    }, [uri, loadUri, resolved.headers]);
    const onLoad = useCallback(
        (event: unknown) => {
            const measured = coverAspectRatioFromEvent(event);
            if (uri && measured) {
                setNatural(prev =>
                    prev && prev.uri === uri && prev.ratio === measured
                        ? prev
                        : { uri, ratio: measured },
                );
            }
        },
        [uri],
    );
    if (!uri) {
        return null;
    }
    const ratio = natural && natural.uri === uri ? natural.ratio : 1;
    const box = containCoverRect(width, height, ratio);
    if (box.width <= 0 || box.height <= 0) {
        return null;
    }
    const feather = Math.max(
        FEATHER_MIN,
        Math.min(FEATHER_MAX, box.height * FEATHER_RATIO),
    );
    // 渐变端点比例：羽化段不超过半张图，避免上下羽化相接
    const fade = Math.min(0.45, feather / box.height);
    // SVG id 只允许字母数字与 -_；useId 的冒号会破坏 url(#id)
    const suffix = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
    const gradId = `hero-fade-${suffix}`;
    const maskId = `hero-mask-${suffix}`;
    return (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
            <Svg width={width} height={height}>
                <Defs>
                    <SvgLinearGradient
                        id={gradId}
                        x1={box.x}
                        y1={box.y}
                        x2={box.x}
                        y2={box.y + box.height}
                        gradientUnits="userSpaceOnUse"
                    >
                        <Stop offset={0} stopColor="#ffffff" stopOpacity={0} />
                        <Stop offset={fade} stopColor="#ffffff" stopOpacity={1} />
                        <Stop
                            offset={1 - fade}
                            stopColor="#ffffff"
                            stopOpacity={1}
                        />
                        <Stop offset={1} stopColor="#ffffff" stopOpacity={0} />
                    </SvgLinearGradient>
                    <Mask
                        id={maskId}
                        maskUnits="userSpaceOnUse"
                        maskContentUnits="userSpaceOnUse"
                        x={box.x}
                        y={box.y}
                        width={box.width}
                        height={box.height}
                    >
                        <Rect
                            x={box.x}
                            y={box.y}
                            width={box.width}
                            height={box.height}
                            fill={`url(#${gradId})`}
                        />
                    </Mask>
                </Defs>
                {loadUri ? (
                    <SvgImage
                        x={box.x}
                        y={box.y}
                        width={box.width}
                        height={box.height}
                        href={
                            loadUri === uri && resolved.headers
                                ? { uri: loadUri, headers: resolved.headers }
                                : loadUri
                        }
                        preserveAspectRatio="xMidYMid meet"
                        mask={`url(#${maskId})`}
                        onLoad={onLoad}
                    />
                ) : null}
            </Svg>
        </View>
    );
});

interface PlayerPageProps {
    item: MusicItem;
    rec: Recommendation | undefined;
    active: boolean;
    /** 相邻页：渲染全屏封面占位，拖动进场时不空白；远处页只铺氛围底 */
    neighbor: boolean;
    mode: NowPlayingMode;
    topInset: number;
    bottomInset: number;
    /** 矮窗口（横屏 / 分屏）：收起顶部歌词区，避免压住封面与底部信息 */
    compact: boolean;
    /** 横屏宽屏（平板横屏 / 车机横屏）：左封面与控件、右歌词卡两栏并排 */
    wide: boolean;
    innerRef: RefObject<PagerView | null>;
    onInnerPageSelected: (e: PagerViewOnPageSelectedEvent) => void;
    onToggleMode: () => void;
    extraItems?: readonly ActionSheetItem[];
}

/**
 * 单曲页：活动页承载横向翻页（封面 / 歌词）+ 底部 Dock；非活动页只做轻量占位
 * 只有活动页订阅歌词与进度，几十页同时挂载也不会拖慢
 */
export const PlayerPage = memo(function PlayerPageBase({
    item,
    rec,
    active,
    neighbor,
    mode,
    topInset,
    bottomInset,
    compact,
    wide,
    innerRef,
    onInnerPageSelected,
    onToggleMode,
    extraItems,
}: PlayerPageProps) {
    const t = useT();
    const colors = useColors();
    const key = mediaKey(item);
    const title = firstNonBlank(item.title) ?? t('media.unknownTitle');
    const artist = firstNonBlank(item.artist);
    const reason = rec ? rec : undefined;
    const anchor = reason ? firstNonBlank(reason.anchor) : undefined;
    const reasonText = reason
        ? anchor &&
          reason.reason !== 'hot' &&
          reason.reason !== 'artist' &&
          reason.reason !== 'explore'
            ? t('recommendForYou.reason.anchor', { title: anchor })
            : t(REASON_KEYS[reason.reason])
        : undefined;

    if (!active) {
        // 无限流里远处页会越堆越多：只有相邻页铺封面占位，其余页留空壳（底色由外层 Screen 的 coverVeil 兜住）
        if (!neighbor) {
            return <View style={styles.pageRoot} />;
        }
        // 横屏宽屏只有氛围底，没有铺满全屏的羽化封面（封面改由左栏卡片承载）
        if (wide) {
            return (
                <View style={styles.pageRoot}>
                    <Backdrop artwork={item.artwork} />
                </View>
            );
        }
        return (
            <View style={styles.pageRoot}>
                <Backdrop artwork={item.artwork} veil={false} />
                <HeroArtwork artwork={item.artwork} />
                <BackdropVeil />
            </View>
        );
    }

    // 横屏宽屏：左栏封面 + 信息 + 控件，右栏歌词卡；上下切歌由外层 PagerView 关闭手势（歌词可滚动）
    if (wide) {
        return (
            <View style={styles.pageRoot}>
                <Backdrop artwork={item.artwork} />
                <PlayerWide
                    artwork={item.artwork}
                    title={title}
                    artist={artist}
                    reasonText={reasonText}
                    topInset={topInset}
                    bottomInset={bottomInset}
                    extraItems={extraItems}
                />
            </View>
        );
    }

    return (
        <View style={styles.pageRoot}>
            <Backdrop artwork={item.artwork} veil={false} />
            {mode === 'cover' ? <HeroArtwork artwork={item.artwork} /> : null}
            {/* 单层 veil 同时压住氛围底与清晰封面，交界处亮度一致、不会一边暗一边亮 */}
            <BackdropVeil />
            <View
                style={[
                    styles.content,
                    { paddingTop: topInset, paddingBottom: bottomInset },
                ]}
            >
                <PagerView
                    ref={innerRef}
                    style={styles.hPager}
                    initialPage={modeToIndex(mode)}
                    overScrollMode="never"
                    onPageSelected={onInnerPageSelected}
                >
                    {/* 封面页：背景即全屏封面，不重复绘制 */}
                    <View style={styles.hPage} />
                    <View style={styles.lyricPage}>
                        {/* 与歌词画布等大的一层：给右下角的翻译 / 音译开关一个定位基准 */}
                        <View style={styles.lyricCanvas}>
                            <LyricView key={key} visible={mode === 'lyric'} />
                            <LyricToggles />
                        </View>
                    </View>
                </PagerView>
                <PlayerDock
                    title={title}
                    artist={artist}
                    reasonText={reasonText}
                    mode={mode}
                    onToggleMode={onToggleMode}
                    extraItems={extraItems}
                />
            </View>
            {mode === 'cover' && !compact ? (
                <View style={styles.head} pointerEvents="none">
                    {/* 顶部信息区自带一层向下淡出的压暗，亮封面上的白字也够看 */}
                    <LinearGradient
                        colors={[
                            colord(colors.coverVeil).alpha(0.34).toRgbString(),
                            colord(colors.coverVeil).alpha(0).toRgbString(),
                        ]}
                        style={StyleSheet.absoluteFill}
                    />
                    <View style={{ paddingTop: topInset }}>
                        <NowPlayingHead />
                    </View>
                </View>
            ) : null}
        </View>
    );
});

const styles = StyleSheet.create({
    pageRoot: {
        flex: 1,
    },
    content: {
        flex: 1,
    },
    head: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
    },
    hPager: {
        flex: 1,
    },
    hPage: {
        flex: 1,
    },
    lyricPage: {
        flex: 1,
        paddingHorizontal: layout.screenGutter,
    },
    lyricCanvas: {
        flex: 1,
    },
});
