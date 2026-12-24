/**
 * 单个歌曲页：
 * - 活动页：全屏封面（封面模式，铺满屏幕）/ 歌词（歌词模式），左右滑切换；底部为信息、工具、进度与三键
 * - 非活动页：相邻页只铺同款全屏封面占位，远处页只留空壳，长无限流挂几十上百页也不拖慢
 * - 竖向切歌由外层 PagerView 负责；歌词页在外层关闭竖向滚动，上下滑只滚歌词
 */
import { LinearGradient } from 'expo-linear-gradient';
import { memo, type RefObject } from 'react';
import { StyleSheet, View } from 'react-native';
import PagerView, {
    type PagerViewOnPageSelectedEvent,
} from 'react-native-pager-view';

import { Image } from '@/components/ui/Image';
import { coverBackdrop, layout, useColors } from '@/design';
import { useT } from '@/i18n';
import { colord } from '@/utils/color';
import { mediaKey } from '@/utils/media';
import { firstNonBlank } from '@/utils/text';
import { Backdrop } from '@/widgets/player/Backdrop';

import { type NowPlayingMode } from '../lib/mode';

import { LyricToggles } from './LyricToggles';
import { LyricView } from './LyricView';
import { PlayerDock } from './PlayerDock';

import type { Recommendation } from '@/core/recommend';
import type { PlainKey } from '@/i18n';
import type { MusicItem } from '@/types';
import type { ActionSheetItem } from '@/widgets/overlays/ActionSheetPanel';

const modeToIndex = (m: NowPlayingMode) => (m === 'cover' ? 0 : 1);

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
 * - 原图按自身比例 contain 完整显示（不裁切、不拉伸变形），
 *   余下区域由 Backdrop 的同图模糊底铺满，形成全屏同色过渡
 * - 再叠与 Backdrop 同款竖直 scrim，压住上下边缘、保证文字对比度
 */
const HeroArtwork = memo(function HeroArtworkBase({
    artwork,
}: {
    artwork?: string;
}) {
    const colors = useColors();
    const uri =
        typeof artwork === 'string' && artwork.trim() ? artwork : undefined;
    if (!uri) {
        return null;
    }
    const veil = colors.coverVeil;
    const [top, upper, middle, bottom]: readonly [
        number,
        number,
        number,
        number,
    ] = coverBackdrop.scrimAlphas;
    const veilColors = [
        colord(veil).alpha(top).toRgbString(),
        colord(veil).alpha(upper).toRgbString(),
        colord(veil).alpha(middle).toRgbString(),
        colord(veil).alpha(bottom).toRgbString(),
    ] as const;
    return (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
            <Image source={uri} style={styles.hero} contentFit="contain" />
            <LinearGradient
                colors={veilColors}
                locations={coverBackdrop.scrimLocations}
                style={StyleSheet.absoluteFill}
            />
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
    innerRef,
    onInnerPageSelected,
    onToggleMode,
    extraItems,
}: PlayerPageProps) {
    const t = useT();
    const key = mediaKey(item);
    const title = firstNonBlank(item.title) ?? t('media.unknownTitle');
    const artist = firstNonBlank(item.artist);

    if (!active) {
        // 无限流里远处页会越堆越多：只有相邻页铺封面占位，其余页留空壳（底色由外层 Screen 的 coverVeil 兜住）
        if (!neighbor) {
            return <View style={styles.pageRoot} />;
        }
        return (
            <View style={styles.pageRoot}>
                <Backdrop artwork={item.artwork} />
                <HeroArtwork artwork={item.artwork} />
            </View>
        );
    }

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

    return (
        <View style={styles.pageRoot}>
            <Backdrop artwork={item.artwork} />
            {mode === 'cover' ? <HeroArtwork artwork={item.artwork} /> : null}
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
        </View>
    );
});

const styles = StyleSheet.create({
    pageRoot: {
        flex: 1,
    },
    hero: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        opacity: 1,
    },
    content: {
        flex: 1,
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
