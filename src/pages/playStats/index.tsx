import { useCallback, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppBar } from '@/components/layout/AppBar';
import { PaperPane } from '@/components/layout/PaperPane';
import { Screen } from '@/components/layout/Screen';
import { ContentUnavailable } from '@/components/ui/ContentUnavailable';
import { ListItem } from '@/components/ui/ListItem';
import { MediaCover } from '@/components/ui/MediaCover';
import { Tabs } from '@/components/ui/Tabs';
import { Text } from '@/components/ui/Text';
import { player, useHasCurrentMusic } from '@/core/player';
import {
    buildReport,
    playStats,
    usePlayStats,
    type ArtistSummary,
    type PlayReport,
    type ReportRange,
    type TrackSummary,
} from '@/core/playStats';
import { borderWidth, layout, radius, space, useColors } from '@/design';
import { useBackAction } from '@/hooks/useBackAction';
import { useContentColumn } from '@/hooks/useContentColumn';
import { useT } from '@/i18n';
import { MusicBar } from '@/widgets/MusicBar';
import { showActionSheetPanel } from '@/widgets/overlays/ActionSheetPanel';
import { showConfirmDialog } from '@/widgets/overlays/ConfirmDialog';

import { ListeningChart } from './components/ListeningChart';
import { OverviewCard } from './components/OverviewCard';
import { formatListeningTime, shortDayLabel } from './lib/format';

import type { MusicItem } from '@/types';

/** 排行榜行号：前三名用主色强调，其余保持中性 */
const isTopRank = (rank: number): boolean => rank <= 3;

/** 把统计目录里的曲目元信息还原成可播放的最小 MusicItem（时长未知记 0） */
function trackToMusicItem(track: TrackSummary): MusicItem {
    return {
        platform: track.platform,
        id: track.id,
        title: track.title,
        artist: track.artist,
        album: track.album,
        artwork: track.artwork,
        duration: 0,
    };
}

interface TrackRowProps {
    track: TrackSummary;
    rank: number;
    onPress: () => void;
}

/** 最常听的歌：名次 + 封面 + 歌名 / 歌手 + 播放次数与时长；点按从榜单起播 */
function TrackRow({ track, rank, onPress }: TrackRowProps) {
    const t = useT();
    const playsText = t('playStats.playsCount', { count: track.plays });
    return (
        <ListItem
            leading={
                <View style={styles.trackLead}>
                    <Text
                        size="sm"
                        weight="medium"
                        color={isTopRank(rank) ? 'primary' : 'textSecondary'}
                        style={styles.rank}
                    >
                        {String(rank)}
                    </Text>
                    <MediaCover
                        source={track.artwork || undefined}
                        fallbackIcon="audio-lines"
                        size={40}
                        radius={radius.sm}
                    />
                </View>
            }
            title={
                <Text size="md" numberOfLines={1}>
                    {track.title}
                </Text>
            }
            subtitle={
                <Text size="sm" color="textSecondary" numberOfLines={1}>
                    {track.artist || t('playStats.unknownArtist')}
                </Text>
            }
            trailingInline
            trailing={
                <View style={styles.trackStat}>
                    <Text size="sm" weight="medium" style={styles.statValue}>
                        {playsText}
                    </Text>
                    <Text size="xs" color="textSecondary">
                        {formatListeningTime(track.seconds)}
                    </Text>
                </View>
            }
            onPress={onPress}
            accessibilityLabel={`${track.title} ${track.artist} ${playsText}`}
        />
    );
}

/** 最常听的歌手：名次 + 歌手名 + 播放次数与时长（纯展示，不可点） */
function ArtistRow({ artist, rank }: { artist: ArtistSummary; rank: number }) {
    const t = useT();
    return (
        <ListItem
            leading={
                <Text
                    size="sm"
                    weight="medium"
                    color={isTopRank(rank) ? 'primary' : 'textSecondary'}
                    style={styles.rank}
                >
                    {String(rank)}
                </Text>
            }
            title={
                <Text size="md" numberOfLines={1}>
                    {artist.name || t('playStats.unknownArtist')}
                </Text>
            }
            trailingInline
            trailing={
                <View style={styles.trackStat}>
                    <Text size="sm" weight="medium" style={styles.statValue}>
                        {t('playStats.playsCount', { count: artist.plays })}
                    </Text>
                    <Text size="xs" color="textSecondary">
                        {formatListeningTime(artist.seconds)}
                    </Text>
                </View>
            }
        />
    );
}

/**
 * 听歌报告页：本周 / 本月 / 全部 三档范围，展示播放次数、收听时长、连续听歌、
 * 每日收听柱状图、最常听的歌（可点按起播）与最常听的歌手；数据来自 core/playStats
 * 页头溢出菜单可清空统计（带危险确认，不影响播放历史）
 */
export default function PlayStatsScreen() {
    const t = useT();
    const colors = useColors();
    const back = useBackAction();
    const insets = useSafeAreaInsets();
    const hasCurrent = useHasCurrentMusic();
    const [range, setRange] = useState<ReportRange>('week');
    const data = usePlayStats();
    const column = useContentColumn('reading', { gutter: 'self' });
    const hasAny = data.totals.plays > 0;

    const report: PlayReport = useMemo(
        () => buildReport(data, range, Date.now()),
        [data, range],
    );

    const tabs = useMemo(
        () => [
            { key: 'week' as const, label: t('playStats.tabs.week') },
            { key: 'month' as const, label: t('playStats.tabs.month') },
            { key: 'all' as const, label: t('playStats.tabs.all') },
        ],
        [t],
    );

    const chartCaption =
        range === 'all'
            ? t('playStats.chart.recent', { count: report.daily.length })
            : t('playStats.chart.dateRange', {
                  from: shortDayLabel(report.from),
                  to: shortDayLabel(report.to),
              });

    const confirmClear = useCallback(() => {
        showConfirmDialog({
            title: t('playStats.clearConfirm.title'),
            message: t('playStats.clearConfirm.message'),
            confirmText: t('playStats.clear'),
            danger: true,
        })
            .then(ok => {
                if (ok) {
                    playStats.clear();
                }
            })
            .catch(() => {});
    }, [t]);

    const openOverflow = useCallback(() => {
        showActionSheetPanel({
            items: [
                {
                    icon: 'trash-2',
                    label: t('playStats.clear'),
                    danger: true,
                    onPress: confirmClear,
                },
            ],
        });
    }, [t, confirmClear]);

    const playFrom = useCallback(
        (track: TrackSummary) => {
            const list = report.topTracks.map(trackToMusicItem);
            const target =
                list.find(
                    item =>
                        item.platform === track.platform &&
                        item.id === track.id,
                ) ?? trackToMusicItem(track);
            player.replaceQueueAndPlay(target, list).catch(() => {});
        },
        [report.topTracks],
    );

    const contentStyle = useMemo(
        () => [
            styles.content,
            {
                paddingBottom: (hasCurrent ? 0 : insets.bottom) + space['3xl'],
            },
            column,
        ],
        [column, hasCurrent, insets.bottom],
    );

    return (
        <Screen edges={[]}>
            <AppBar
                title={t('playStats.title')}
                leading={back}
                contentWidth="reading"
                overflow={hasAny ? { onPress: openOverflow } : undefined}
            />
            <PaperPane width="reading">
                {hasAny ? (
                    <ScrollView
                        contentContainerStyle={contentStyle}
                        showsVerticalScrollIndicator={false}
                    >
                        <Tabs items={tabs} value={range} onChange={setRange} />
                        {report.totalPlays === 0 ? (
                            <Text
                                size="md"
                                color="textSecondary"
                                style={styles.rangeEmpty}
                            >
                                {t('playStats.rangeEmpty')}
                            </Text>
                        ) : (
                            <>
                                <OverviewCard report={report} />
                                <ListeningChart
                                    daily={report.daily}
                                    caption={chartCaption}
                                />
                                <View style={styles.section}>
                                    <Text size="md" weight="medium">
                                        {t('playStats.topTracks')}
                                    </Text>
                                    <View
                                        style={[
                                            styles.rowsCard,
                                            {
                                                backgroundColor: colors.surface,
                                                borderColor: colors.border,
                                            },
                                        ]}
                                    >
                                        {report.topTracks.map(
                                            (track, index) => (
                                                <TrackRow
                                                    key={track.key}
                                                    track={track}
                                                    rank={index + 1}
                                                    onPress={() =>
                                                        playFrom(track)
                                                    }
                                                />
                                            ),
                                        )}
                                    </View>
                                </View>
                                <View style={styles.section}>
                                    <Text size="md" weight="medium">
                                        {t('playStats.topArtists')}
                                    </Text>
                                    <View
                                        style={[
                                            styles.rowsCard,
                                            {
                                                backgroundColor: colors.surface,
                                                borderColor: colors.border,
                                            },
                                        ]}
                                    >
                                        {report.topArtists.map(
                                            (artist, index) => (
                                                <ArtistRow
                                                    key={artist.name}
                                                    artist={artist}
                                                    rank={index + 1}
                                                />
                                            ),
                                        )}
                                    </View>
                                </View>
                            </>
                        )}
                    </ScrollView>
                ) : (
                    <ContentUnavailable
                        icon="chart-column"
                        title={t('playStats.empty.title')}
                        description={t('playStats.empty.description')}
                        style={styles.empty}
                    />
                )}
            </PaperPane>
            <MusicBar />
        </Screen>
    );
}

const styles = StyleSheet.create({
    content: {
        gap: space.lg,
        paddingTop: space.sm,
        paddingHorizontal: layout.screenGutter,
    },
    rangeEmpty: {
        paddingVertical: space['3xl'],
        textAlign: 'center',
    },
    empty: {
        flex: 1,
    },
    section: {
        gap: space.sm,
    },
    rowsCard: {
        borderRadius: radius.md,
        borderWidth: borderWidth.hairline,
        overflow: 'hidden',
    },
    trackLead: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.sm,
    },
    rank: {
        minWidth: 18,
        textAlign: 'center',
    },
    trackStat: {
        alignItems: 'flex-end',
        gap: 2,
        minWidth: 72,
    },
    statValue: {
        fontVariant: ['tabular-nums'],
    },
});
