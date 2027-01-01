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
import { readFxStats, type FxStats } from '@/core/audioEffect';
import { useConfig } from '@/core/config';
import { mediaMeta } from '@/core/mediaMeta';
import {
    computeGainDb,
    hasMeasure,
    replayGainFromFields,
    replayGainFromSource,
    usePreferredQuality,
} from '@/core/player';
import { borderWidth, space, useColors } from '@/design';
import { useBackAction } from '@/hooks/useBackAction';
import { useContentColumn } from '@/hooks/useContentColumn';
import { useT } from '@/i18n';
import { readTags } from '@/infra/audioTags';
import { claim } from '@/infra/stash';
import { isLocalPlatform, uriToLocalPath } from '@/utils/media';
import { formatDuration } from '@/utils/time';

import { SpectrumBars } from './components/SpectrumBars';

import type { ReplayGainPair } from '@/core/player';
import type { AudioTagSnapshot } from '@/infra/audioTags';
import type { MusicItem } from '@/types';

/** 线性幅值 → dBFS 文本（0 / 负数按静音 −∞） */
function formatDbFs(value: number): string {
    if (!(value > 1e-6) || !Number.isFinite(value)) {
        return '−∞ dB';
    }
    const db = 20 * Math.log10(value);
    return `${db >= 0 ? '+' : '−'}${Math.abs(db).toFixed(1)} dB`;
}

/** 有符号 dB 文本（+1.2 / −3 / 0） */
function formatSignedDb(db: number): string {
    const rounded = Math.round(db * 10) / 10;
    if (rounded > 0) {
        return `+${rounded}`;
    }
    if (rounded < 0) {
        return `−${-rounded}`;
    }
    return '0';
}

/** 尾限幅器上限（-1 dBFS 的线性幅值）：输出峰值到这里即认为限幅器介入 */
const LIMITER_CEILING = Math.pow(10, -1 / 20);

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
    const rgEnabled = useConfig('playback.replayGain') ?? false;
    const rgMode = useConfig('playback.replayGainMode') ?? 'track';
    const rgPreamp = useConfig('playback.replayGainPreamp') ?? 0;
    const rgPreventClip = useConfig('playback.replayGainPreventClip') ?? true;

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
            if (alive) {
                setLoading(false);
            }
        })();
        return () => {
            alive = false;
        };
    }, [item]);

    // 实时输出统计（原生每次读取即清零）：播放时每秒刷新，页面离开即停
    useEffect(() => {
        if (item === undefined) {
            return;
        }
        let alive = true;
        let timer: ReturnType<typeof setTimeout> | null = null;
        const poll = async () => {
            try {
                const stats = await readFxStats();
                if (alive) {
                    setFx(stats);
                }
            } catch {
                if (alive) {
                    setFx(null);
                }
            }
            if (alive) {
                timer = setTimeout(poll, 1000);
            }
        };
        poll();
        return () => {
            alive = false;
            if (timer) {
                clearTimeout(timer);
            }
        };
    }, [item]);

    // 内嵌 ReplayGain 标签优先，没有就用音源上报的响度 / 峰值
    const loudness: ReplayGainPair | null = (() => {
        if (!item) {
            return null;
        }
        if (snapshot) {
            const fromTags = replayGainFromFields(snapshot.fields);
            if (hasMeasure(fromTags.track) || hasMeasure(fromTags.album)) {
                return fromTags;
            }
        }
        if (item.source) {
            for (const source of Object.values(item.source)) {
                const fromSource = replayGainFromSource(source);
                if (hasMeasure(fromSource.track)) {
                    return fromSource;
                }
            }
        }
        return null;
    })();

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
    const rows: {
        label: string;
        value: string;
        color?: 'danger' | 'warning' | 'success';
    }[] = [];
    // 内嵌标签与曲目自带信息：有值才显示，流派优先取内嵌 GENRE / 曲目 tags
    const tagField = (key: string): string =>
        snapshot?.fields[key]?.[0]?.trim() ?? '';
    const firstTag = (...keys: string[]): string =>
        keys.map(tagField).find(Boolean) ?? '';
    const yearRaw = firstTag('YEAR', 'DATE', 'TYER', 'TDRC');
    const year = /^\d{4}/.exec(yearRaw)?.[0] ?? '';
    const tagRows: readonly [string, string][] = [
        [t('audioInfo.tagTitle'), firstTag('TITLE') || item.title],
        [t('audioInfo.tagArtist'), firstTag('ARTIST') || item.artist],
        [t('audioInfo.tagAlbum'), firstTag('ALBUM') || item.album],
        [t('audioInfo.tagAlbumArtist'), firstTag('ALBUMARTIST', 'TPE2')],
        [
            t('audioInfo.tagGenre'),
            firstTag('GENRE', 'TCON') || (item.tags?.join('; ') ?? ''),
        ],
        [t('audioInfo.tagComposer'), firstTag('COMPOSER', 'TCOM')],
        [t('audioInfo.tagYear'), year],
        [t('audioInfo.tagTrackNumber'), firstTag('TRACKNUMBER', 'TRCK')],
    ];
    for (const [label, value] of tagRows) {
        if (value) {
            rows.push({ label, value });
        }
    }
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
        // 实时分析：输入 / 输出峰值与 RMS（线性 → dBFS），到达尾限幅上限即判定正在限幅
        if (fx.active) {
            rows.push({
                label: t('audioInfo.inputPeak'),
                value: formatDbFs(fx.inputPeak),
            });
            rows.push({
                label: t('audioInfo.outputPeak'),
                value: formatDbFs(fx.outputPeak),
            });
            rows.push({
                label: t('audioInfo.inputRms'),
                value: formatDbFs(fx.inputRms),
            });
            rows.push({
                label: t('audioInfo.outputRms'),
                value: formatDbFs(fx.outputRms),
            });
            const limiting = fx.outputPeak >= LIMITER_CEILING * 0.995;
            rows.push({
                label: t('audioInfo.limiter'),
                value: limiting
                    ? t('audioInfo.limiterHit')
                    : t('audioInfo.limiterIdle'),
                color: limiting ? 'danger' : 'success',
            });
        } else {
            rows.push({
                label: t('audioInfo.limiter'),
                value: t('audioInfo.limiterOff'),
            });
        }
    }
    // 响度分析：标签值、实际应用增益（衰减 / 音效链提升）与增益后估算峰值
    const measure = loudness
        ? rgMode === 'album' && hasMeasure(loudness.album)
            ? loudness.album
            : loudness.track
        : null;
    if (loudness) {
        const track = loudness.track;
        const album = loudness.album;
        if (track.gainDb !== null) {
            rows.push({
                label: t('audioInfo.trackGain'),
                value: `${formatSignedDb(track.gainDb)} dB`,
            });
        }
        if (track.peakLinear !== null) {
            rows.push({
                label: `${t('audioInfo.trackGain')} ${t('audioInfo.peak')}`,
                value: `${track.peakLinear.toFixed(3)} (${formatDbFs(
                    track.peakLinear,
                )})`,
            });
        }
        if (album.gainDb !== null) {
            rows.push({
                label: t('audioInfo.albumGain'),
                value: `${formatSignedDb(album.gainDb)} dB`,
            });
        }
        if (measure) {
            const applied = rgEnabled
                ? computeGainDb(measure, rgPreamp, rgPreventClip)
                : 0;
            let gainText: string;
            if (!rgEnabled) {
                gainText = t('audioInfo.gainDisabled');
            } else if (applied < 0) {
                gainText = t('audioInfo.gainReduction', {
                    value: formatSignedDb(applied),
                });
            } else if (applied > 0) {
                gainText = t('audioInfo.gainBoost', {
                    value: formatSignedDb(applied),
                });
            } else {
                gainText = t('audioInfo.gainZero');
            }
            rows.push({
                label: t('audioInfo.appliedGain'),
                value: gainText,
                color: !rgEnabled
                    ? undefined
                    : applied > 0
                    ? 'warning'
                    : applied < 0
                    ? 'success'
                    : undefined,
            });
            if (rgEnabled && measure.peakLinear !== null) {
                const estimate =
                    measure.peakLinear * Math.pow(10, applied / 20);
                const overload = estimate > 1.001;
                rows.push({
                    label: t('audioInfo.peakAfterGain'),
                    value: `${formatDbFs(estimate)}${
                        overload ? ` · ${t('audioInfo.overload')}` : ''
                    }`,
                    color: overload ? 'danger' : undefined,
                });
            }
        }
        rows.push({
            label: t('audioInfo.preventClip'),
            value: rgPreventClip ? t('audioInfo.on') : t('audioInfo.off'),
        });
    } else if (location) {
        rows.push({
            label: t('audioInfo.loudness'),
            value: t('audioInfo.noLoudness'),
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
                    <View style={styles.spectrumBlock}>
                        <Text size="sm" color="textSecondary">
                            {t('audioInfo.spectrum')}
                        </Text>
                        <SpectrumBars />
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
                                color={row.color}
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
    spectrumBlock: {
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
