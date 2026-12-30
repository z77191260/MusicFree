/**
 * 音频信息页：展示当前曲目的格式、时长、码率、采样率、声道、内嵌封面以及实际输出通路
 * 本地 / 已下载文件读 TagLib 快照；在线曲目展示曲目信息与音效链输出统计
 */
import { useRoute, type RouteProp } from '@react-navigation/native';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { AppBar } from '@/components/layout/AppBar';
import { PaperPane } from '@/components/layout/PaperPane';
import { Screen } from '@/components/layout/Screen';
import { ContentUnavailable } from '@/components/ui/ContentUnavailable';
import { Loading } from '@/components/ui/Loading';
import { Text } from '@/components/ui/Text';
import { mediaMeta } from '@/core/mediaMeta';
import { usePreferredQuality } from '@/core/player';
import { borderWidth, space, useColors } from '@/design';
import { useBackAction } from '@/hooks/useBackAction';
import { useContentColumn } from '@/hooks/useContentColumn';
import { useT } from '@/i18n';
import { readTags } from '@/infra/audioTags';
import { claim } from '@/infra/stash';
import { audioEngine, type FxStats } from '@/native/audioEngine';
import { isLocalPlatform, uriToLocalPath } from '@/utils/media';
import { formatDuration } from '@/utils/time';

import type { AudioTagSnapshot } from '@/infra/audioTags';
import type { MusicItem } from '@/types';

/** 音频信息页路由参数：仅 stash 取件号 */
export interface AudioInfoParams {
    ticket: string;
}

function locationOf(item: MusicItem): string | null {
    if (isLocalPlatform(item.platform) && item.url) {
        return item.url;
    }
    const local = mediaMeta.getLocalFiles({
        platform: item.platform,
        id: item.id,
    })[0];
    return local?.path ?? null;
}

function extensionOf(location: string): string {
    const path = uriToLocalPath(location);
    const slash = path.lastIndexOf('/');
    const dot = path.lastIndexOf('.');
    return dot > slash ? path.slice(dot + 1).toUpperCase() : '';
}

export default function AudioInfoScreen() {
    const t = useT();
    const colors = useColors();
    const back = useBackAction();
    const column = useContentColumn('reading');
    const preferredQuality = usePreferredQuality();
    const { ticket } =
        useRoute<RouteProp<{ AudioInfo: AudioInfoParams }, 'AudioInfo'>>()
            .params;

    const [item, setItem] = useState<MusicItem | null | undefined>(undefined);
    useEffect(() => {
        const claimed = claim<MusicItem>(ticket);
        setItem(claimed ?? null);
    }, [ticket]);

    const [snapshot, setSnapshot] = useState<AudioTagSnapshot | null>(null);
    const [fx, setFx] = useState<FxStats | null>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        if (item === undefined) {
            return;
        }
        let alive = true;
        setLoading(true);
        (async () => {
            const location = item ? locationOf(item) : null;
            if (location) {
                try {
                    const result = await readTags(location);
                    if (alive) {
                        setSnapshot(result);
                    }
                } catch {
                    if (alive) {
                        setSnapshot(null);
                    }
                }
            }
            try {
                const stats = await audioEngine.fxGetStats();
                if (alive) {
                    setFx(stats);
                }
            } catch {
                if (alive) {
                    setFx(null);
                }
            }
            if (alive) {
                setLoading(false);
            }
        })();
        return () => {
            alive = false;
        };
    }, [item]);

    const header = (
        <AppBar
            title={t('audioInfo.title')}
            leading={back}
            contentWidth="reading"
        />
    );

    if (item === undefined || loading) {
        return (
            <Screen edges={['bottom']}>
                {header}
                <Loading variant="fullscreen" />
            </Screen>
        );
    }
    if (item === null) {
        return (
            <Screen edges={['bottom']}>
                {header}
                <PaperPane width="reading">
                    <ContentUnavailable
                        icon="info"
                        title={t('tagEditor.noFile')}
                        style={styles.empty}
                    />
                </PaperPane>
            </Screen>
        );
    }

    const location = locationOf(item);
    const unknown = t('audioInfo.unknown');
    const rows: { label: string; value: string }[] = [];
    rows.push({
        label: t('audioInfo.format'),
        value: (location ? extensionOf(location) : '') || unknown,
    });
    rows.push({
        label: t('audioInfo.duration'),
        value: formatDuration(
            snapshot && snapshot.durationMs > 0
                ? snapshot.durationMs / 1000
                : item.duration,
        ),
    });
    rows.push({
        label: t('audioInfo.bitrate'),
        value:
            snapshot && snapshot.bitrateKbps > 0
                ? `${snapshot.bitrateKbps} kbps`
                : unknown,
    });
    rows.push({
        label: t('audioInfo.sampleRate'),
        value:
            snapshot && snapshot.sampleRateHz > 0
                ? `${snapshot.sampleRateHz} Hz`
                : unknown,
    });
    rows.push({
        label: t('audioInfo.channels'),
        value:
            snapshot && snapshot.channels > 0
                ? `${snapshot.channels}`
                : unknown,
    });
    rows.push({
        label: t('audioInfo.cover'),
        value: snapshot
            ? snapshot.hasCoverArt
                ? t('audioInfo.yes')
                : t('audioInfo.no')
            : unknown,
    });
    rows.push({
        label: t('audioInfo.quality'),
        value: t(`media.quality.${preferredQuality}`),
    });
    rows.push({
        label: t('audioInfo.platform'),
        value: location ? t('audioInfo.localFile') : item.platform,
    });
    if (location) {
        rows.push({
            label: t('audioInfo.path'),
            value: uriToLocalPath(location),
        });
    }
    if (fx) {
        rows.push({
            label: t('audioInfo.output'),
            value: fx.sampleRate > 0 ? `${fx.sampleRate} Hz` : unknown,
        });
        rows.push({
            label: t('audioInfo.outputChannels'),
            value: fx.channels > 0 ? `${fx.channels}` : unknown,
        });
        rows.push({
            label: t('audioInfo.effects'),
            value: fx.active
                ? t('audioInfo.active')
                : t('audioInfo.inactive'),
        });
    }

    return (
        <Screen edges={['bottom']}>
            {header}
            <PaperPane width="reading">
                <ScrollView
                    contentContainerStyle={
                        column ? [styles.content, column] : styles.content
                    }
                >
                    <View style={styles.heading}>
                        <Text
                            size="lg"
                            weight="bold"
                            numberOfLines={2}
                        >
                            {item.title}
                        </Text>
                        {item.artist ? (
                            <Text size="sm" color="textSecondary">
                                {item.artist}
                            </Text>
                        ) : null}
                    </View>
                    {rows.map(row => (
                        <View
                            key={row.label}
                            style={[
                                styles.row,
                                { borderBottomColor: colors.border },
                            ]}
                        >
                            <Text size="sm" color="textSecondary">
                                {row.label}
                            </Text>
                            <Text
                                size="sm"
                                weight="medium"
                                style={styles.value}
                                selectable
                            >
                                {row.value}
                            </Text>
                        </View>
                    ))}
                </ScrollView>
            </PaperPane>
        </Screen>
    );
}

const styles = StyleSheet.create({
    content: {
        padding: space.lg,
    },
    heading: {
        gap: space.xs,
        marginBottom: space.md,
    },
    row: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        gap: space.lg,
        paddingVertical: space.md,
        borderBottomWidth: borderWidth.hairline,
    },
    value: {
        flexShrink: 1,
        textAlign: 'right',
    },
    empty: {
        flex: 1,
    },
});
