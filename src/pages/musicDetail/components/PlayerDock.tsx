/**
 * 播放页底部信息区：歌名/歌手/音质 → 功能图标行 → 细进度条 → 底部三键（音乐库 / 播放暂停 / 歌词）
 * 动作判据沿用 useNowPlayingSongTools 与既有面板（评论 / 下载 / 队列 / 更多），不复制业务逻辑
 */
import { useNavigation } from '@react-navigation/native';
import { memo, useCallback } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { Spinner } from '@/components/ui/Spinner';
import { Tag } from '@/components/ui/Tag';
import { Text } from '@/components/ui/Text';
import { PlaybackState, player, usePlaybackState } from '@/core/player';
import { layout, space, useColors } from '@/design';
import { useT } from '@/i18n';
import { stash } from '@/infra/stash';
import { colord } from '@/utils/color';
import { showPlayQueuePanel } from '@/widgets/overlays/PlayQueuePanel';
import { Progress } from '@/widgets/player/Progress';

import { useNowPlayingSongTools } from '../hooks/useNowPlayingSongTools';
import { type NowPlayingMode } from '../lib/mode';

import { NowPlayingMoreButton } from './NowPlayingToolsMenu';

import type { QualityKey } from '@/types';
import type { ActionSheetItem } from '@/widgets/overlays/ActionSheetPanel';

/** 音质缩写：截图里歌名下方的小标签（HQ / SQ / SD / LQ） */
const QUALITY_CODE: Record<QualityKey, string> = {
    low: 'LQ',
    standard: 'SD',
    high: 'HQ',
    super: 'SQ',
};

interface PlayerDockProps {
    title: string;
    artist?: string;
    /** 「猜你喜欢」推荐理由：仅推荐流曲目有，淡色小字 */
    reasonText?: string;
    mode: NowPlayingMode;
    onToggleMode: () => void;
    extraItems?: readonly ActionSheetItem[];
}

/** 底部信息与按键区 */
export const PlayerDock = memo(function PlayerDockBase({
    title,
    artist,
    reasonText,
    mode,
    onToggleMode,
    extraItems,
}: PlayerDockProps) {
    const t = useT();
    const colors = useColors();
    const navigation = useNavigation();
    const state = usePlaybackState();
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

    const inPlayback =
        state === PlaybackState.Playing ||
        state === PlaybackState.Buffering ||
        state === PlaybackState.Loading;
    const busy =
        state === PlaybackState.Buffering || state === PlaybackState.Loading;

    const openComments = useCallback(() => {
        const live = player.getCurrentMusic();
        if (!live) {
            return;
        }
        navigation.navigate('MusicComments', { ticket: stash(live) });
    }, [navigation]);

    const openLibrary = useCallback(() => {
        navigation.navigate('Library');
    }, [navigation]);

    const togglePlay = useCallback(() => {
        if (inPlayback) {
            player.pause().catch(() => {});
        } else {
            player.play().catch(() => {});
        }
    }, [inPlayback]);

    const circleBg = colord(colors.coverText).alpha(0.14).toRgbString();
    const circleActiveBg = colord(colors.coverText).alpha(0.24).toRgbString();
    const pillBg = colord(colors.coverText).alpha(0.18).toRgbString();

    return (
        <View style={styles.dock}>
            {/* 歌名 / 歌手 + 音质 */}
            <View style={styles.meta}>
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
                    size="2xl"
                    weight="bold"
                    color="coverText"
                    lineHeight="tight"
                    numberOfLines={1}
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

            {/* 功能图标行：收藏 / 不喜欢 / 评论 / 下载 —— 队列 / 更多 */}
            <View style={styles.actions}>
                <View style={styles.actionGroup}>
                    <IconButton
                        icon={isFavorited ? 'heart-filled' : 'heart'}
                        size="lg"
                        tone={isFavorited ? 'coverAccent' : 'coverText'}
                        checked={isFavorited}
                        accessibilityLabel={t('musicDetail.tools.favorite')}
                        onPress={toggleFavorite}
                    />
                    <IconButton
                        icon="heart-off"
                        size="lg"
                        tone={isDisliked ? 'coverAccent' : 'coverText'}
                        checked={isDisliked}
                        accessibilityLabel={t('musicDetail.tools.dislike')}
                        onPress={toggleDislike}
                    />
                    <IconButton
                        icon="message-circle"
                        size="lg"
                        tone="coverText"
                        disabled={!supportsComment || currentMusic == null}
                        accessibilityLabel={t('musicDetail.tools.comment')}
                        onPress={openComments}
                    />
                    <IconButton
                        icon={downloaded ? 'circle-check' : 'cloud-download'}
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
                <View style={styles.actionGroup}>
                    <IconButton
                        icon="list-music"
                        size="lg"
                        tone="coverText"
                        accessibilityLabel={t('musicDetail.a11y.queue')}
                        onPress={() => showPlayQueuePanel()}
                    />
                    <NowPlayingMoreButton extraItems={extraItems} size="lg" />
                </View>
            </View>

            {/* 细进度条：无时间标签，可点按拖动 seek */}
            <View style={styles.progress}>
                <Progress minimal />
            </View>

            {/* 底部三键：音乐库 · 播放/暂停胶囊 · 歌词切换 */}
            <View style={styles.controls}>
                <Pressable
                    onPress={openLibrary}
                    accessibilityRole="button"
                    accessibilityLabel={t('discover.library')}
                    style={[styles.circle, { backgroundColor: circleBg }]}
                >
                    <Icon name="house" size="lg" color="coverText" />
                </Pressable>
                <View style={styles.pillSlot}>
                    <Pressable
                        onPress={togglePlay}
                        accessibilityRole="button"
                        accessibilityLabel={
                            inPlayback
                                ? t('musicDetail.a11y.pause')
                                : t('musicDetail.a11y.play')
                        }
                        accessibilityState={{ busy }}
                        style={[styles.pill, { backgroundColor: pillBg }]}
                    >
                        {busy ? (
                            <Spinner size="lg" color="coverText" />
                        ) : (
                            <Icon
                                name={inPlayback ? 'pause' : 'play'}
                                size="xl"
                                color="coverText"
                            />
                        )}
                    </Pressable>
                </View>
                <Pressable
                    onPress={onToggleMode}
                    accessibilityRole="button"
                    accessibilityLabel={
                        mode === 'cover'
                            ? t('musicDetail.lyric')
                            : t('musicDetail.cover')
                    }
                    accessibilityState={{ selected: mode === 'lyric' }}
                    style={[
                        styles.circle,
                        {
                            backgroundColor:
                                mode === 'lyric' ? circleActiveBg : circleBg,
                        },
                    ]}
                >
                    <Text size="md" weight="medium" color="coverText">
                        {t('musicDetail.lyricShort')}
                    </Text>
                </Pressable>
            </View>
        </View>
    );
});

const styles = StyleSheet.create({
    dock: {
        paddingHorizontal: layout.screenGutter,
    },
    meta: {
        gap: space.xs,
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
        marginTop: space.sm,
        // 图标键壳自带 44 命中区，负边距让图标视觉左缘对齐内容线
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
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: space.xs,
    },
    circle: {
        width: 54,
        height: 54,
        borderRadius: 27,
        alignItems: 'center',
        justifyContent: 'center',
    },
    pillSlot: {
        flex: 1,
        alignItems: 'center',
        paddingHorizontal: space.md,
    },
    pill: {
        width: '100%',
        maxWidth: 190,
        height: 62,
        borderRadius: 31,
        alignItems: 'center',
        justifyContent: 'center',
    },
});
