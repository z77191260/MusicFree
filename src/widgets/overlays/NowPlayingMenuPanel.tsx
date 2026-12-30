/**
 * 播放页「更多」面板：一张表装下播放 / 歌词 / 投放 / 歌曲四类动作
 *
 * 原来这里摊开两张面板：动作表（音质 / 音效 / 下载 / 评论 / 歌词 …）+ 末尾「更多」再弹单曲面板；
 * 现在合并成一张，单曲面板里与封面按键重复的收藏、评论、下载、搜索/编辑歌词、投放都不再重复出现，
 * 与播放封面底部按键同一口径（封面已有收藏 / 不喜欢 / 评论 / 下载 / 队列 / 更多，底部已有音乐库）
 *
 * 顶部是歌曲头（封面 + 标题 + 歌手 · 专辑）与五格快捷键（添加到歌单 / 分享 / 评分 / 定时关闭 / 倍速），
 * 下面按「播放 / 歌词 / 设备 / 歌曲」分段列出动作行。勾选型偏好（翻译 / 音译 / 悬浮歌词）点按后不收面板，
 * 其余动作先收本面板再开目标面板（顺序要紧：close 会级联关掉上层子面板，必须在目标入栈前先关）
 */
import { ScrollView, StyleSheet, View } from 'react-native';

import { definePanel, showToast } from '@/components/overlay';
import { MediaCover } from '@/components/ui/MediaCover';
import { PanelRow } from '@/components/ui/PanelRow';
import { QuickAction, QuickActionRow } from '@/components/ui/QuickAction';
import { Text } from '@/components/ui/Text';
import { useAudioEffectAvailable } from '@/core/audioEffect';
import { cast, useCastState } from '@/core/cast';
import { config, useConfig } from '@/core/config';
import { useLyric } from '@/core/lyric';
import { useHasLocalFile } from '@/core/mediaMeta';
import { player, useCurrentMusic, usePreferredQuality } from '@/core/player';
import { useRating } from '@/core/ratings';
import { layout, space } from '@/design';
import { useT } from '@/i18n';
import { copyText } from '@/infra/clipboard';
import { os } from '@/infra/device';
import { navigationRef } from '@/infra/navigation';
import { stash } from '@/infra/stash';
import { isLocalPlatform } from '@/utils/media';
import { firstNonBlank } from '@/utils/text';
import { useAudioEffectSummary } from '@/widgets/hooks/useAudioEffectSummary';
import { useFloatingLyricToggle } from '@/widgets/hooks/useFloatingLyricToggle';
import { useLyricMoreItems } from '@/widgets/hooks/useLyricMoreItems';
import { useOpenAudioEffect } from '@/widgets/hooks/useOpenAudioEffect';

import { showAddToPlaylistPanel } from './AddToPlaylistPanel';
import { showCastDevicePanel } from './CastDevicePanel';
import { deleteLocalFileWithConfirm } from './deleteLocalFile';
import { showLyricColorPanel } from './LyricColorPanel';
import { showLyricFontSizePanel } from './LyricFontSizePanel';
import { showLyricOffsetPanel } from './LyricOffsetPanel';
import { showLyricSearchPanel } from './LyricSearchPanel';
import {
    PlaybackRateQuickAction,
    SleepTimerQuickAction,
} from './MusicItemQuickActions';
import { showQualityPicker } from './qualityPicker';
import { showRatingPanel } from './RatingPanel';
import { showSharePosterPanel } from './SharePosterPanel';

import type { ActionSheetItem } from './ActionSheetPanel';
import type { OverlayProps } from '@/components/overlay';
import type { IconName } from '@/components/ui/icons.generated';
import type { MusicItem } from '@/types';

export interface NowPlayingMenuInput {
    /** 首页实例专属入口（换一批等）；不传则只列固定段 */
    extraItems?: readonly ActionSheetItem[];
}

/** currentMusic 为空时的占位 ref：查无 → false（hook 需无条件调用） */
const NO_REF = { platform: '', id: '' };

interface MenuRow {
    key: string;
    icon?: IconName;
    label: string;
    value?: string;
    trailingIcon?: IconName;
    accessibilityHint?: string;
    toggle?: boolean;
    selected?: boolean;
    disabled?: boolean;
    danger?: boolean;
    onPress?: () => void;
}

/** 一段内的动作行：首行不带顶部分隔线，其余行与上一行之间补一条发丝线 */
function MenuRows({ rows }: { rows: readonly MenuRow[] }) {
    return (
        <>
            {rows.map((row, index) => (
                <PanelRow
                    key={row.key}
                    icon={row.icon}
                    label={row.label}
                    value={row.value}
                    trailingIcon={row.trailingIcon}
                    accessibilityHint={row.accessibilityHint}
                    toggle={row.toggle}
                    selected={row.selected}
                    disabled={row.disabled}
                    danger={row.danger}
                    separatorBefore={index > 0}
                    onPress={row.onPress}
                />
            ))}
        </>
    );
}

/** 小标题：把动作分为播放 / 歌词 / 设备 / 歌曲几段，比一长串平铺更好扫 */
function SectionTitle({
    label,
    first = false,
}: {
    label: string;
    first?: boolean;
}) {
    return (
        <Text
            size="xs"
            weight="medium"
            color="textSecondary"
            accessibilityRole="header"
            style={[styles.sectionTitle, first ? styles.sectionTitleFirst : null]}
        >
            {label}
        </Text>
    );
}

/** 快捷键里的评分格：已评分时直接显示星星并强调，点开评分面板 */
function RatingQuickAction({
    item,
    close,
}: {
    item: MusicItem;
    close: () => void;
}) {
    const t = useT();
    const rating = useRating(item);
    const title = t('musicItemOptionsPanel.actions.rating.label');
    const stars = rating > 0 ? '★'.repeat(rating) : undefined;
    return (
        <QuickAction
            icon="star"
            label={stars ?? title}
            accent={rating > 0}
            accessibilityLabel={title}
            accessibilityValue={rating > 0 ? String(rating) : undefined}
            onPress={() => {
                close();
                showRatingPanel({ item });
            }}
        />
    );
}

function NowPlayingMenuPanelView({
    payload,
    close,
}: OverlayProps<NowPlayingMenuInput, void>) {
    const t = useT();
    const currentMusic = useCurrentMusic();
    const quality = usePreferredQuality();
    const eqAvailable = useAudioEffectAvailable();
    const openAudioEffect = useOpenAudioEffect();
    const audioEffectSummary = useAudioEffectSummary();
    const { timed, hasTranslation, hasRomanization } = useLyric();
    const showTranslation = useConfig('lyric.showTranslation') ?? false;
    const showRomanization = useConfig('lyric.showRomanization') ?? false;
    const { enabled: floatingLyricEnabled, toggle: toggleFloatingLyric } =
        useFloatingLyricToggle();
    // 复制 / 编辑 / 恢复默认 / 悬浮歌词设置：与竖屏歌词溢出菜单共用一份（见 useLyricMoreItems）
    const lyricMoreItems = useLyricMoreItems();
    const { phase: castPhase, target: castTarget } = useCastState();
    const castingTo = castPhase !== 'idle' ? castTarget?.name : undefined;
    const isLocal = isLocalPlatform(currentMusic?.platform);
    const hasLocalFile = useHasLocalFile(currentMusic ?? NO_REF);
    const extraItems = payload.extraItems ?? [];

    const title = firstNonBlank(currentMusic?.title) ?? t('media.unknownTitle');
    const artist = currentMusic ? firstNonBlank(currentMusic.artist) : undefined;
    const album = currentMusic ? firstNonBlank(currentMusic.album) : undefined;
    const subtitle = [artist, album].filter(Boolean).join(' · ');

    // 先收本面板再开目标面板：close 会级联关掉上层子面板，必须在目标入栈前先关
    const afterClose = (run: () => void) => {
        close();
        run();
    };
    const copy = async (text: string) => {
        try {
            await copyText(text);
            showToast(t('feedback.copied'), { type: 'success' });
        } catch {
            showToast(t('feedback.operationFailed'), { type: 'error' });
        }
    };

    const extraRows: MenuRow[] = extraItems.map((item, index) => ({
        key: `extra-${index}`,
        icon: item.icon,
        label: item.label,
        value: item.value,
        disabled: item.disabled,
        onPress: () => afterClose(item.onPress),
    }));

    const playRows: MenuRow[] = [
        {
            key: 'quality',
            icon: 'audio-lines',
            label: t('musicDetail.quality'),
            value: t(`media.quality.${quality}`),
            disabled: isLocal || currentMusic == null,
            onPress: () => afterClose(() => showQualityPicker(quality)),
        },
    ];
    if (eqAvailable) {
        playRows.push({
            key: 'effect',
            icon: 'sliders-vertical',
            label: t('media.audioEffect.title'),
            value: audioEffectSummary,
            onPress: () => afterClose(openAudioEffect),
        });
    }

    const lyricRows: MenuRow[] = [
        {
            key: 'offset',
            icon: 'clock',
            label: t('musicDetail.lyricTools.offset'),
            disabled: !timed,
            onPress: () => afterClose(() => showLyricOffsetPanel()),
        },
        {
            key: 'fontSize',
            icon: 'a-large-small',
            label: t('musicDetail.lyricTools.fontSize'),
            onPress: () => afterClose(() => showLyricFontSizePanel()),
        },
        {
            key: 'color',
            icon: 'palette',
            label: t('musicDetail.lyricTools.color'),
            onPress: () => afterClose(() => showLyricColorPanel()),
        },
        {
            key: 'search',
            icon: 'search',
            label: t('musicDetail.searchLyric'),
            disabled: currentMusic == null,
            onPress: () => {
                const live = player.getCurrentMusic();
                if (live) {
                    afterClose(() => showLyricSearchPanel({ item: live }));
                }
            },
        },
    ];
    // 翻译、音译与竖屏歌词画布右下角那两个开关同口径：当前歌曲有对应内容才出现，没有就不列（不置灰）
    if (hasTranslation) {
        lyricRows.push({
            key: 'translate',
            icon: 'languages',
            label: t('musicDetail.lyricTools.translate'),
            toggle: true,
            selected: showTranslation,
            // 按下那刻现读：面板开着时别处改了这项，翻转不该写回过期值
            onPress: () =>
                config.set(
                    'lyric.showTranslation',
                    !(config.get('lyric.showTranslation') ?? false),
                ),
        });
    }
    if (hasRomanization) {
        lyricRows.push({
            key: 'romanization',
            icon: 'romanization',
            label: t('musicDetail.lyricTools.romanization'),
            toggle: true,
            selected: showRomanization,
            onPress: () =>
                config.set(
                    'lyric.showRomanization',
                    !(config.get('lyric.showRomanization') ?? false),
                ),
        });
    }
    if (os === 'android') {
        lyricRows.push({
            key: 'floatingLyric',
            icon: 'captions',
            label: t('musicDetail.lyricTools.floatingLyric'),
            toggle: true,
            selected: floatingLyricEnabled,
            onPress: toggleFloatingLyric,
        });
    }
    // 复制 / 编辑 / 恢复默认 / 悬浮歌词设置：旧动作表末尾与单曲子面板重复的编辑歌词只留这一份
    for (const [index, item] of lyricMoreItems.entries()) {
        lyricRows.push({
            key: `lyricMore-${index}`,
            icon: item.icon,
            label: item.label,
            disabled: item.disabled,
            onPress: () => afterClose(item.onPress),
        });
    }

    const deviceRows: MenuRow[] = cast.available
        ? [
              {
                  key: 'cast',
                  icon: 'cast',
                  label: t('cast.entry'),
                  value: castingTo,
                  onPress: () => afterClose(() => showCastDevicePanel()),
              },
          ]
        : [];

    const songRows: MenuRow[] = [];
    if (currentMusic) {
        const copyHint = t('musicItemOptionsPanel.a11y.copyHint');
        if (isLocal || hasLocalFile) {
            songRows.push({
                key: 'tags',
                icon: 'tags',
                label: t('musicItemOptionsPanel.actions.editTags.label'),
                onPress: () => {
                    const live = player.getCurrentMusic();
                    if (live) {
                        afterClose(() =>
                            navigationRef.navigate('TagEditor', {
                                ticket: stash(live),
                            }),
                        );
                    }
                },
            });
        }
        songRows.push({
            key: 'audioInfo',
            icon: 'info',
            label: t('musicItemOptionsPanel.actions.audioInfo.label'),
            onPress: () => {
                const live = player.getCurrentMusic();
                if (live) {
                    afterClose(() =>
                        navigationRef.navigate('AudioInfo', {
                            ticket: stash(live),
                        }),
                    );
                }
            },
        });
        if (artist) {
            songRows.push({
                key: 'artist',
                icon: 'user-round',
                label: t('musicItemOptionsPanel.info.artist', {
                    value: artist,
                }),
                trailingIcon: 'copy',
                accessibilityHint: copyHint,
                onPress: () => {
                    copy(artist).catch(() => undefined);
                },
            });
        }
        if (album) {
            songRows.push({
                key: 'album',
                icon: 'disc-3',
                label: t('musicItemOptionsPanel.info.album', { value: album }),
                trailingIcon: 'copy',
                accessibilityHint: copyHint,
                onPress: () => {
                    copy(album).catch(() => undefined);
                },
            });
        }
        songRows.push({
            key: 'source',
            icon: 'puzzle',
            label: t('musicItemOptionsPanel.info.source', {
                value: currentMusic.platform,
            }),
            trailingIcon: 'copy',
            accessibilityHint: copyHint,
            onPress: () => {
                copy(currentMusic.platform).catch(() => undefined);
            },
        });
        songRows.push({
            key: 'id',
            icon: 'id-card',
            label: t('musicItemOptionsPanel.info.id', {
                value: currentMusic.id,
            }),
            trailingIcon: 'copy',
            accessibilityHint: copyHint,
            onPress: () => {
                copy(currentMusic.id).catch(() => undefined);
            },
        });
        if (hasLocalFile) {
            songRows.push({
                key: 'deleteFile',
                icon: 'trash-2',
                label: t('musicItemOptionsPanel.actions.deleteFile'),
                danger: true,
                onPress: () => {
                    const live = player.getCurrentMusic();
                    if (live) {
                        afterClose(() => {
                            deleteLocalFileWithConfirm({
                                item: live,
                                title,
                                isLocal,
                                t,
                            }).catch(() => undefined);
                        });
                    }
                },
            });
        }
    }

    // 为空时的段标题也不能孤零零挂着：extra 段为空时「播放」补占首段位置
    const hasExtra = extraRows.length > 0;

    return (
        <View style={styles.root}>
            <View style={styles.header}>
                <MediaCover
                    source={currentMusic?.artwork}
                    fallbackIcon="disc-3"
                    size={layout.mediaThumbnail}
                />
                <View style={styles.headerText}>
                    <Text
                        size="lg"
                        weight="bold"
                        lineHeight="tight"
                        numberOfLines={2}
                        accessibilityRole="header"
                    >
                        {title}
                    </Text>
                    {subtitle ? (
                        <Text
                            size="sm"
                            color="textSecondary"
                            numberOfLines={1}
                            style={styles.headerSub}
                        >
                            {subtitle}
                        </Text>
                    ) : null}
                </View>
            </View>

            <ScrollView
                style={styles.body}
                contentContainerStyle={styles.bodyContent}
            >
                {currentMusic ? (
                    <QuickActionRow>
                        <QuickAction
                            icon="folder-plus"
                            label={t(
                                'musicItemOptionsPanel.actions.addToPlaylist',
                            )}
                            onPress={() =>
                                afterClose(() =>
                                    showAddToPlaylistPanel({
                                        items: [currentMusic],
                                        markAdded: true,
                                    }),
                                )
                            }
                        />
                        <QuickAction
                            icon="share-2"
                            label={t('common.share')}
                            onPress={() =>
                                showSharePosterPanel(
                                    {
                                        title,
                                        artist,
                                        artwork: currentMusic.artwork,
                                    },
                                    { behavior: 'exclusive' },
                                )
                            }
                        />
                        <RatingQuickAction item={currentMusic} close={close} />
                        <SleepTimerQuickAction close={close} />
                        <PlaybackRateQuickAction close={close} />
                    </QuickActionRow>
                ) : null}

                {hasExtra ? (
                    <>
                        <SectionTitle
                            label={t('nowPlayingMenu.sections.recommend')}
                            first
                        />
                        <MenuRows rows={extraRows} />
                    </>
                ) : null}

                <SectionTitle
                    label={t('nowPlayingMenu.sections.play')}
                    first={!hasExtra}
                />
                <MenuRows rows={playRows} />

                <SectionTitle label={t('nowPlayingMenu.sections.lyric')} />
                <MenuRows rows={lyricRows} />

                {deviceRows.length > 0 ? (
                    <>
                        <SectionTitle
                            label={t('nowPlayingMenu.sections.device')}
                        />
                        <MenuRows rows={deviceRows} />
                    </>
                ) : null}

                {songRows.length > 0 ? (
                    <>
                        <SectionTitle label={t('nowPlayingMenu.sections.song')} />
                        <MenuRows rows={songRows} />
                    </>
                ) : null}
            </ScrollView>
        </View>
    );
}

/** 打开合并后的播放页「更多」面板 */
export const showNowPlayingMenuPanel = definePanel<NowPlayingMenuInput, void>(
    NowPlayingMenuPanelView,
);

const styles = StyleSheet.create({
    root: {
        flexGrow: 1,
        flexShrink: 1,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        paddingHorizontal: layout.screenGutter,
        paddingBottom: space.sm,
    },
    headerText: {
        flex: 1,
    },
    headerSub: {
        marginTop: space.xs,
    },
    body: {
        flexGrow: 1,
        flexShrink: 1,
    },
    bodyContent: {
        paddingBottom: space.sm,
    },
    sectionTitle: {
        paddingHorizontal: layout.screenGutter,
        paddingTop: space.lg,
        paddingBottom: space.xs,
    },
    sectionTitleFirst: {
        paddingTop: 0,
    },
});
