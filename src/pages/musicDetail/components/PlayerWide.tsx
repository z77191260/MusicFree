/**
 * 正在播放页 · 横屏宽屏（平板横屏 / 车机横屏）
 *
 * 参考主流音乐 App 的大屏排版（Apple Music 平板横屏、QQ 音乐 HD / 网易云 HD 车机版）：
 * - 左栏：大封面 + 歌名/歌手/音质 + 收藏不喜欢评论下载更多 + 进度条时间 + 完整走带控件（循环/上一首/播放/下一首/队列）
 * - 右栏：一整张半透明玻璃歌词卡，歌词常驻、无需竖起翻页切换；工具行与翻译音译开关保持原入口
 * - 竖屏仍走 PlayerPage 的翻页版，本组件只由 PlayerPage 在宽屏分支渲染
 */
import { useNavigation } from '@react-navigation/native';
import { memo, useCallback, useState } from 'react';
import {
    StyleSheet,
    useWindowDimensions,
    View,
    type LayoutChangeEvent,
} from 'react-native';

import { IconButton } from '@/components/ui/IconButton';
import { Tag } from '@/components/ui/Tag';
import { Text } from '@/components/ui/Text';
import { player } from '@/core/player';
import { layout, radius, space, useColors } from '@/design';
import { useT } from '@/i18n';
import { stash } from '@/infra/stash';
import { colord } from '@/utils/color';
import { PlayControls } from '@/widgets/player/PlayControls';
import { PlayerCoverArt } from '@/widgets/player/PlayerCoverArt';
import { Progress } from '@/widgets/player/Progress';

import { useNowPlayingSongTools } from '../hooks/useNowPlayingSongTools';
import { playerWideMetricsFor } from '../lib/wideLayout';

import { LyricToggles } from './LyricToggles';
import { LyricTools } from './LyricTools';
import { LyricView } from './LyricView';
import { NowPlayingMoreButton } from './NowPlayingToolsMenu';

import type { QualityKey } from '@/types';
import type { ActionSheetItem } from '@/widgets/overlays/ActionSheetPanel';

/** 音质缩写：与 PlayerDock 同表（HQ / SQ / SD / LQ） */
const QUALITY_CODE: Record<QualityKey, string> = {
    low: 'LQ',
    standard: 'SD',
    high: 'HQ',
    super: 'SQ',
};

interface PlayerWideProps {
    artwork?: string;
    title: string;
    artist?: string;
    reasonText?: string;
    topInset: number;
    bottomInset: number;
    extraItems?: readonly ActionSheetItem[];
}

/**
 * 横屏宽屏播放页内容层（不含背景，背景由 PlayerPage 的 Backdrop 统一铺）
 * 只有活动页挂载本组件，滚动歌词订阅的当前曲恒等于本页曲目
 */
export const PlayerWide = memo(function PlayerWideBase({
    artwork,
    title,
    artist,
    reasonText,
    topInset,
    bottomInset,
    extraItems,
}: PlayerWideProps) {
    const t = useT();
    const colors = useColors();
    const navigation = useNavigation();
    const { width, height } = useWindowDimensions();
    const metrics = playerWideMetricsFor(width, height);
    const {
        currentMusic,
        isFavorited,
        toggleFavorite,
        isDisliked,
        toggleDislike,
        quality,
        supportsComment,
        downloaded,
        canDownload,
        requestDownload,
    } = useNowPlayingSongTools();

    // 封面取左栏剩余空间里的最大正方形：artArea 是 flex:1，随窗口高度自适应
    const [artBox, setArtBox] = useState({ w: 0, h: 0 });
    const onArtLayout = useCallback((e: LayoutChangeEvent) => {
        const { width: w, height: h } = e.nativeEvent.layout;
        setArtBox(prev => (prev.w === w && prev.h === h ? prev : { w, h }));
    }, []);
    const coverSize =
        artBox.w > 0 && artBox.h > 0
            ? Math.max(
                  0,
                  Math.floor(Math.min(artBox.w, artBox.h - space.sm)),
              )
            : 0;

    const openComments = useCallback(() => {
        const live = player.getCurrentMusic();
        if (!live) {
            return;
        }
        navigation.navigate('MusicComments', { ticket: stash(live) });
    }, [navigation]);

    const cardBg = colord(colors.coverText).alpha(0.06).toRgbString();

    return (
        <View
            style={[
                styles.root,
                { paddingTop: topInset, paddingBottom: bottomInset },
            ]}
        >
            <View
                style={[
                    styles.columns,
                    {
                        paddingHorizontal: metrics.outerGutter,
                        gap: metrics.columnGap,
                    },
                ]}
            >
                {/* 左栏：封面 / 身份 / 动作 / 进度 / 走带控件，与竖屏封面页同一套信息顺序 */}
                <View style={[styles.lead, { width: metrics.leadWidth }]}>
                    <View style={styles.artArea} onLayout={onArtLayout}>
                        <PlayerCoverArt artwork={artwork} size={coverSize} />
                    </View>

                    <View
                        style={[
                            styles.meta,
                            metrics.dense ? styles.metaDense : null,
                        ]}
                    >
                        {reasonText ? (
                            <Text
                                size="xs"
                                color="coverTextSecondary"
                                numberOfLines={1}
                            >
                                {reasonText}
                            </Text>
                        ) : null}
                        <Text
                            size={metrics.dense ? 'xl' : '2xl'}
                            weight="bold"
                            color="coverText"
                            lineHeight="tight"
                            numberOfLines={metrics.dense ? 1 : 2}
                        >
                            {title}
                        </Text>
                        <View style={styles.subline}>
                            {artist ? (
                                <Text
                                    size="md"
                                    color="coverTextSecondary"
                                    numberOfLines={1}
                                    style={styles.artist}
                                >
                                    {artist}
                                </Text>
                            ) : null}
                            <Tag label={QUALITY_CODE[quality]} tone="cover" />
                        </View>
                    </View>

                    <View style={styles.actions}>
                        <View style={styles.actionGroup}>
                            <IconButton
                                icon={isFavorited ? 'heart-filled' : 'heart'}
                                size="lg"
                                tone={isFavorited ? 'coverAccent' : 'coverText'}
                                checked={isFavorited}
                                accessibilityLabel={t(
                                    'musicDetail.tools.favorite',
                                )}
                                onPress={toggleFavorite}
                            />
                            <IconButton
                                icon="heart-off"
                                size="lg"
                                tone={
                                    isDisliked ? 'coverAccent' : 'coverText'
                                }
                                checked={isDisliked}
                                accessibilityLabel={t(
                                    'musicDetail.tools.dislike',
                                )}
                                onPress={toggleDislike}
                            />
                            <IconButton
                                icon="message-circle"
                                size="lg"
                                tone="coverText"
                                disabled={!supportsComment || currentMusic == null}
                                accessibilityLabel={t(
                                    'musicDetail.tools.comment',
                                )}
                                onPress={openComments}
                            />
                            <IconButton
                                icon={
                                    downloaded
                                        ? 'circle-check'
                                        : 'cloud-download'
                                }
                                size="lg"
                                tone="coverText"
                                disabled={!canDownload}
                                accessibilityLabel={
                                    downloaded
                                        ? t('musicDetail.tools.downloaded')
                                        : t('common.download')
                                }
                                onPress={() => {
                                    if (currentMusic) {
                                        requestDownload(currentMusic);
                                    }
                                }}
                            />
                        </View>
                        <NowPlayingMoreButton
                            extraItems={extraItems}
                            size="lg"
                        />
                    </View>

                    <View style={styles.progress}>
                        <Progress />
                    </View>

                    <View style={styles.controls}>
                        <PlayControls
                            scale={metrics.dense ? 'compact' : 'regular'}
                        />
                    </View>
                </View>

                {/* 右栏：常驻歌词卡（玻璃底 + 细描边），歌词画布与工具行沿用竖屏歌词页 */}
                <View style={styles.trailing}>
                    <View
                        style={[
                            styles.lyricCard,
                            {
                                backgroundColor: cardBg,
                                borderColor: colors.coverBorder,
                            },
                        ]}
                    >
                        <View style={styles.lyricCanvas}>
                            <LyricView visible />
                            <LyricToggles />
                        </View>
                        <LyricTools />
                    </View>
                </View>
            </View>
        </View>
    );
});

const styles = StyleSheet.create({
    root: {
        flex: 1,
    },
    columns: {
        flex: 1,
        flexDirection: 'row',
    },
    lead: {
        minWidth: 0,
    },
    artArea: {
        flex: 1,
        minHeight: 0,
        alignItems: 'center',
        justifyContent: 'center',
    },
    meta: {
        marginTop: space.lg,
        gap: space.xs,
    },
    metaDense: {
        marginTop: space.sm,
    },
    subline: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.xs,
    },
    artist: {
        flexShrink: 1,
    },
    actions: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginTop: space.xs,
        // 图标键壳自带 44 命中区，负边距让图标视觉左缘对齐内容线（同 PlayerDock）
        marginHorizontal: -space.sm,
    },
    actionGroup: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    progress: {
        marginTop: -space.xs,
        marginHorizontal: -space.xs,
    },
    controls: {
        marginTop: space.xs,
    },
    trailing: {
        flex: 1,
        minWidth: 0,
    },
    lyricCard: {
        flex: 1,
        borderRadius: radius['2xl'],
        borderWidth: StyleSheet.hairlineWidth,
        paddingTop: space.xs,
        // 与歌词画布内距一致：LyricTools 的 -screenGutter 负外距正好抵到卡片左右缘
        paddingHorizontal: layout.screenGutter,
        overflow: 'hidden',
    },
    lyricCanvas: {
        flex: 1,
        minHeight: 0,
    },
});
