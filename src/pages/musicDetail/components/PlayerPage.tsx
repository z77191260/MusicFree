/**
 * 单个歌曲页：活动页承载横向翻页（封面 / 歌词）与底部进度、播放控件；
 * 非活动页只做轻量占位（相邻页保留封面），几十页同时挂载也不拖慢
 */
import { memo, type RefObject } from 'react';
import { StyleSheet, View } from 'react-native';
import PagerView, {
    type PagerViewOnPageScrollEvent,
    type PagerViewOnPageSelectedEvent,
} from 'react-native-pager-view';

import { Icon } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import { layout, space, useColors } from '@/design';
import { useT } from '@/i18n';
import { mediaKey } from '@/utils/media';
import { firstNonBlank } from '@/utils/text';
import { Backdrop } from '@/widgets/player/Backdrop';
import { PlayControls } from '@/widgets/player/PlayControls';
import { PlayerCoverArt } from '@/widgets/player/PlayerCoverArt';
import { Progress } from '@/widgets/player/Progress';

import { type NowPlayingMode } from '../lib/mode';

import { CoverStage } from './CoverStage';
import { LyricToggles } from './LyricToggles';
import { LyricView } from './LyricView';

import type { Recommendation } from '@/core/recommend';
import type { PlainKey } from '@/i18n';
import type { MusicItem } from '@/types';

const modeToIndex = (m: NowPlayingMode) => (m === 'cover' ? 0 : 1);

const REASON_KEYS: Record<Recommendation['reason'], PlainKey> = {
    coplay: 'recommendForYou.reason.coplay',
    similar: 'recommendForYou.reason.similar',
    artist: 'recommendForYou.reason.artist',
    session: 'recommendForYou.reason.session',
    favorite: 'recommendForYou.reason.favorite',
    hot: 'recommendForYou.reason.hot',
};

interface PlayerPageProps {
    item: MusicItem;
    rec: Recommendation | undefined;
    active: boolean;
    /** 相邻页：渲染封面占位，拖动进场时不空白；远处页只铺氛围底省内存 */
    neighbor: boolean;
    mode: NowPlayingMode;
    coverSize: number;
    compact: boolean;
    topInset: number;
    bottomInset: number;
    navHeight: number;
    positionText: string;
    innerRef: RefObject<PagerView | null>;
    onInnerPageScroll: (e: PagerViewOnPageScrollEvent) => void;
    onInnerPageSelected: (e: PagerViewOnPageSelectedEvent) => void;
}

/**
 * 单曲页：活动页承载横向翻页（封面 / 歌词）+ 底部进度与控件；非活动页只做轻量占位
 * 只有活动页订阅歌词与进度，几十页同时挂载也不会拖慢
 */
export const PlayerPage = memo(function PlayerPageBase({
    item,
    rec,
    active,
    neighbor,
    mode,
    coverSize,
    compact,
    topInset,
    bottomInset,
    navHeight,
    positionText,
    innerRef,
    onInnerPageScroll,
    onInnerPageSelected,
}: PlayerPageProps) {
    const t = useT();
    const colors = useColors();
    const key = mediaKey(item);
    const title = firstNonBlank(item.title) ?? t('media.unknownTitle');
    const artist = firstNonBlank(item.artist);

    if (!active) {
        return (
            <View style={styles.pageRoot}>
                <Backdrop artwork={item.artwork} />
                {neighbor ? (
                    <View
                        style={[
                            styles.placeholder,
                            { paddingTop: topInset + navHeight },
                        ]}
                    >
                        <PlayerCoverArt
                            artwork={item.artwork}
                            size={coverSize}
                        />
                    </View>
                ) : null}
            </View>
        );
    }

    const reason = rec ? rec : undefined;
    const anchor = reason ? firstNonBlank(reason.anchor) : undefined;
    const reasonText = reason
        ? anchor && reason.reason !== 'hot' && reason.reason !== 'artist'
            ? t('recommendForYou.reason.anchor', { title: anchor })
            : t(REASON_KEYS[reason.reason])
        : '';

    return (
        <View style={styles.pageRoot}>
            <Backdrop artwork={item.artwork} />
            <View
                style={[
                    styles.content,
                    { paddingTop: topInset, paddingBottom: bottomInset },
                ]}
            >
                <View style={{ height: navHeight }} />
                <PagerView
                    ref={innerRef}
                    style={styles.hPager}
                    initialPage={modeToIndex(mode)}
                    overScrollMode="never"
                    onPageScroll={onInnerPageScroll}
                    onPageSelected={onInnerPageSelected}
                >
                    <View style={styles.hPage}>
                        {reason ? (
                            <View style={styles.chipRow}>
                                <View
                                    style={[
                                        styles.chip,
                                        { backgroundColor: colors.coverBorder },
                                    ]}
                                >
                                    <Icon
                                        name="audio-lines"
                                        size="xs"
                                        color="coverText"
                                    />
                                    <Text
                                        size="xs"
                                        color="coverText"
                                        numberOfLines={1}
                                        style={styles.chipText}
                                    >
                                        {reasonText}
                                    </Text>
                                </View>
                            </View>
                        ) : null}
                        <CoverStage
                            artwork={item.artwork}
                            title={title}
                            artist={artist}
                            platform={item.platform}
                        />
                    </View>
                    <View style={styles.hPage}>
                        {/* 与歌词画布等大的一层：给右下角的翻译 / 音译开关一个定位基准 */}
                        <View style={styles.lyricCanvas}>
                            <LyricView key={key} visible={mode === 'lyric'} />
                            <LyricToggles />
                        </View>
                    </View>
                </PagerView>
                <View style={compact ? styles.bottomCompact : styles.bottom}>
                    <Progress key={key} />
                    <PlayControls scale={compact ? 'compact' : 'regular'} />
                    <Text
                        size="xs"
                        color="coverTextSecondary"
                        numberOfLines={1}
                        style={styles.hint}
                    >
                        {positionText} ·{' '}
                        {t(
                            mode === 'cover'
                                ? 'musicDetail.gestureHint'
                                : 'musicDetail.gestureHintLyric',
                        )}
                    </Text>
                </View>
            </View>
        </View>
    );
});

const styles = StyleSheet.create({
    pageRoot: {
        flex: 1,
    },
    placeholder: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: layout.screenGutter,
    },
    content: {
        flex: 1,
    },
    hPager: {
        flex: 1,
    },
    hPage: {
        flex: 1,
        paddingHorizontal: layout.screenGutter,
        gap: space.md,
    },
    lyricCanvas: {
        flex: 1,
    },
    bottom: {
        paddingHorizontal: layout.screenGutter,
        paddingBottom: space.xl,
        gap: space.lg,
    },
    bottomCompact: {
        paddingHorizontal: layout.screenGutter,
        paddingBottom: space.lg,
        gap: space.md,
    },
    hint: {
        textAlign: 'center',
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
});
