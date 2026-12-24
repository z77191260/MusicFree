/**
 * 歌词字体：字体商店式列表（系统默认 + 开源字体按需下载 + 本地文件导入）
 * 点未安装字体 → 下载并启用；点已安装 → 切换；长按已安装字体 → 删除
 */
import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { usePressAnimation } from '@/components/hooks/usePressAnimation';
import { AppBar } from '@/components/layout/AppBar';
import { Screen } from '@/components/layout/Screen';
import { showToast } from '@/components/overlay';
import { Icon } from '@/components/ui/Icon';
import { Spinner } from '@/components/ui/Spinner';
import { Text } from '@/components/ui/Text';
import {
    DEFAULT_LYRIC_FONT_SAMPLE,
    LYRIC_FONT_CATALOG,
    SYSTEM_FONT_ID,
    lyricFont,
    useLyricFontState,
} from '@/core/lyricFont';
import { layout, pressScale, radius, space, useColors } from '@/design';
import { useBackAction } from '@/hooks/useBackAction';
import { useContentColumn } from '@/hooks/useContentColumn';
import { useT } from '@/i18n';
import { pickFile } from '@/infra/documentPicker';
import { showConfirmDialog } from '@/widgets/overlays/ConfirmDialog';

import { LyricFontCard } from './components/LyricFontCard';

import type { LyricFontDef } from '@/core/lyricFont';

const FONT_EXTENSIONS = ['.ttf', '.otf'];

interface ImportFontEntryProps {
    title: string;
    subtitle: string;
    busy: boolean;
    importing: boolean;
    onPress: () => void;
}

/** 字体列表顶部的「导入本地字体」入口卡片：自备字体包，选中即安装并启用 */
function ImportFontEntry({
    title,
    subtitle,
    busy,
    importing,
    onPress,
}: ImportFontEntryProps) {
    const colors = useColors();
    const { animatedStyle, onPressIn, onPressOut } = usePressAnimation(
        pressScale.subtle,
        busy,
    );
    return (
        <Pressable
            onPress={busy ? undefined : onPress}
            onPressIn={busy ? undefined : onPressIn}
            onPressOut={busy ? undefined : onPressOut}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={title}
            accessibilityHint={subtitle}
            accessibilityState={{ busy: importing, disabled: busy }}
        >
            <Animated.View
                style={[
                    styles.importCard,
                    {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                    },
                    animatedStyle,
                ]}
            >
                <View
                    style={[
                        styles.importIcon,
                        { backgroundColor: colors.primarySoft },
                    ]}
                >
                    <Icon name="import" size="md" color="primary" />
                </View>
                <View style={styles.importText}>
                    <Text size="lg" weight="bold" numberOfLines={1}>
                        {title}
                    </Text>
                    <Text
                        size="sm"
                        color="textSecondary"
                        numberOfLines={2}
                        lineHeight="normal"
                    >
                        {subtitle}
                    </Text>
                </View>
                {importing ? (
                    <Spinner size="sm" color="primary" />
                ) : (
                    <Icon
                        name="chevron-right"
                        size="sm"
                        color="textSecondary"
                    />
                )}
            </Animated.View>
        </Pressable>
    );
}

export default function LyricFontScreen() {
    const t = useT();
    const back = useBackAction();
    const column = useContentColumn('reading');
    const state = useLyricFontState();
    const [busyId, setBusyId] = useState<string | null>(null);
    const [importing, setImporting] = useState(false);
    const [refreshing, setRefreshing] = useState(false);

    // 目录字体在前，本地导入字体追加在后（样句用中文默认）
    const fonts = useMemo<readonly LyricFontDef[]>(() => {
        const localDefs: LyricFontDef[] = state.local
            .filter(
                item =>
                    !LYRIC_FONT_CATALOG.some(font => font.id === item.id),
            )
            .map(item => ({
                id: item.id,
                name: item.name,
                sample: DEFAULT_LYRIC_FONT_SAMPLE,
            }));
        return [...LYRIC_FONT_CATALOG, ...localDefs];
    }, [state.local]);

    const busy = busyId !== null || importing;

    const handlePress = useCallback(
        async (font: LyricFontDef) => {
            if (busy) {
                return;
            }
            const installed =
                font.id === SYSTEM_FONT_ID || state.installed.includes(font.id);
            if (installed) {
                lyricFont.activate(font.id);
                return;
            }
            if (!font.urls || font.urls.length === 0) {
                return;
            }
            setBusyId(font.id);
            try {
                await lyricFont.install(font.id);
                lyricFont.activate(font.id);
                showToast(
                    t('lyricFont.installedToast', { name: font.name }),
                    { type: 'success' },
                );
            } catch {
                showToast(t('lyricFont.installFailed'), {
                    type: 'error',
                    duration: 3200,
                });
            } finally {
                setBusyId(null);
            }
        },
        [busy, state.installed, t],
    );

    const handleLongPress = useCallback(
        async (font: LyricFontDef) => {
            if (
                font.id === SYSTEM_FONT_ID ||
                !state.installed.includes(font.id) ||
                busy
            ) {
                return;
            }
            const ok = await showConfirmDialog({
                title: t('lyricFont.removeTitle'),
                message: t('lyricFont.removeMessage', { name: font.name }),
                confirmText: t('common.delete'),
                danger: true,
            });
            if (!ok) {
                return;
            }
            setBusyId(font.id);
            try {
                await lyricFont.remove(font.id);
                showToast(t('lyricFont.removedToast', { name: font.name }));
            } catch {
                showToast(t('feedback.operationFailed'), { type: 'error' });
            } finally {
                setBusyId(null);
            }
        },
        [busy, state.installed, t],
    );

    const handleRefresh = useCallback(async () => {
        if (refreshing || busy) {
            return;
        }
        setRefreshing(true);
        try {
            await lyricFont.refresh();
            showToast(t('lyricFont.refreshed'));
        } catch {
            showToast(t('feedback.operationFailed'), { type: 'error' });
        } finally {
            setRefreshing(false);
        }
    }, [busy, refreshing, t]);

    const handleImport = useCallback(async () => {
        if (busy) {
            return;
        }
        try {
            const picked = await pickFile({ types: ['*/*'] });
            if (!picked) {
                return;
            }
            const lower = picked.name.toLowerCase();
            if (!FONT_EXTENSIONS.some(ext => lower.endsWith(ext))) {
                showToast(t('lyricFont.importInvalid'), {
                    type: 'error',
                    duration: 3200,
                });
                return;
            }
            const displayName =
                picked.name.replace(/\.[^.]+$/, '').trim().slice(0, 32) ||
                t('lyricFont.localName');
            setImporting(true);
            const entry = await lyricFont.importLocal(
                picked.uri,
                displayName,
            );
            showToast(t('lyricFont.importedToast', { name: entry.name }), {
                type: 'success',
            });
        } catch {
            showToast(t('lyricFont.importFailed'), {
                type: 'error',
                duration: 3200,
            });
        } finally {
            setImporting(false);
        }
    }, [busy, t]);

    return (
        <Screen edges={['bottom']}>
            <AppBar
                title={t('lyricFont.title')}
                leading={back}
                contentWidth="reading"
                actions={[
                    {
                        icon: 'refresh-cw',
                        label: t('lyricFont.refresh'),
                        onPress: handleRefresh,
                        disabled: refreshing || busy,
                    },
                    {
                        icon: 'plus',
                        label: t('lyricFont.import'),
                        onPress: handleImport,
                        disabled: busy,
                    },
                ]}
            />
            <ScrollView
                contentContainerStyle={
                    column ? [styles.content, column] : styles.content
                }
            >
                <ImportFontEntry
                    title={t('lyricFont.importEntryTitle')}
                    subtitle={t('lyricFont.importEntrySubtitle')}
                    busy={busy}
                    importing={importing}
                    onPress={() => {
                        handleImport().catch(() => undefined);
                    }}
                />
                {fonts.map(font => {
                    const installed =
                        font.id === SYSTEM_FONT_ID ||
                        state.installed.includes(font.id);
                    const active = state.activeId === font.id;
                    const itemBusy = busyId === font.id;
                    const statusText = active
                        ? t('lyricFont.inUse')
                        : itemBusy
                        ? t('lyricFont.installing')
                        : installed
                        ? t('lyricFont.installed')
                        : t('lyricFont.notInstalled');
                    const displayName =
                        font.id === SYSTEM_FONT_ID
                            ? t('lyricFont.systemDefault')
                            : font.name;
                    return (
                        <LyricFontCard
                            key={font.id}
                            font={font}
                            installed={installed}
                            active={active}
                            busy={itemBusy}
                            statusText={statusText}
                            accessibilityLabel={`${displayName} ${statusText}`}
                            accessibilityHint={
                                installed
                                    ? undefined
                                    : t('lyricFont.installHint')
                            }
                            longPressHint={
                                installed && font.id !== SYSTEM_FONT_ID
                                    ? t('lyricFont.removeTitle')
                                    : undefined
                            }
                            onPress={() => {
                                handlePress(font).catch(() => undefined);
                            }}
                            onLongPress={() => {
                                handleLongPress(font).catch(() => undefined);
                            }}
                        />
                    );
                })}
                <Text
                    size="sm"
                    color="textSecondary"
                    lineHeight="normal"
                    style={styles.footer}
                >
                    {t('lyricFont.footer')}
                </Text>
            </ScrollView>
        </Screen>
    );
}

const styles = StyleSheet.create({
    content: {
        width: '100%',
        maxWidth: layout.listContentMaxWidth,
        alignSelf: 'center',
        paddingHorizontal: layout.screenGutter,
        paddingTop: space.md,
        paddingBottom: space.xl,
        gap: space.sm,
    },
    footer: {
        marginTop: space.md,
        textAlign: 'center',
        paddingHorizontal: space.md,
    },
    importCard: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        padding: space.md,
        borderRadius: radius.lg,
        borderWidth: StyleSheet.hairlineWidth,
    },
    importIcon: {
        width: 44,
        height: 44,
        borderRadius: radius.md,
        alignItems: 'center',
        justifyContent: 'center',
    },
    importText: {
        flex: 1,
        minWidth: 0,
        gap: space.xs,
    },
});
