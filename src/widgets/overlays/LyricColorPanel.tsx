/**
 * 歌词文字颜色面板：普通歌词与当前高亮两句各一行，点按打开取色器实时应用
 * 写入 lyric.textColor / lyric.activeColor（空串 = 跟随主题）；播放页歌词卡与歌词页共读同一组配置，
 * 在任何一处改完两边同时生效，无需确认，关闭沿用通用面板交互
 */
import { Pressable, StyleSheet, View } from 'react-native';

import { definePanel } from '@/components/overlay';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import { config, useConfig } from '@/core/config';
import { layout, opacity, radius, space, useColors } from '@/design';
import { useT } from '@/i18n';
import { colord } from '@/utils/color';
import { showColorPickerPanel } from '@/widgets/overlays/ColorPickerPanel';

import type { ConfigKey } from '@/core/config';

interface ColorRowProps {
    label: string;
    value: string;
    isDefault: boolean;
    onPress: () => void;
}

function ColorRow({ label, value, isDefault, onPress }: ColorRowProps) {
    const t = useT();
    const colors = useColors();
    return (
        <Pressable
            onPress={onPress}
            accessibilityRole="button"
            accessibilityLabel={label}
            style={({ pressed }) => [
                styles.row,
                { backgroundColor: colors.surfaceVariant },
                pressed && { opacity: opacity.pressed },
            ]}
        >
            <View
                style={[
                    styles.swatch,
                    {
                        backgroundColor: value,
                        borderColor: colors.border,
                    },
                ]}
            />
            <View style={styles.rowText}>
                <Text size="md" weight="medium">
                    {label}
                </Text>
                <Text size="xs" color="textSecondary" numberOfLines={1}>
                    {isDefault
                        ? t('lyricColorPanel.followTheme')
                        : value.toUpperCase()}
                </Text>
            </View>
            <Icon name="chevron-right" size="sm" color="textSecondary" />
        </Pressable>
    );
}

function LyricColorPanelView() {
    const t = useT();
    const colors = useColors();
    const customText = useConfig('lyric.textColor') ?? '';
    const customActive = useConfig('lyric.activeColor') ?? '';
    const effectiveText = customText || colors.coverTextSecondary;
    const effectiveActive = customActive || colors.coverAccent;

    const openPicker = (
        key: ConfigKey,
        title: string,
        custom: string,
        effective: string,
    ) => {
        showColorPickerPanel({
            title,
            value: custom || colord(effective).toHex(),
            // 自定义颜色允许带透明度（8 位 hex），与悬浮歌词颜色同一规则
            showOpacity: true,
            onChange: hex => config.set(key, hex),
        });
    };

    const reset = () => {
        // undefined = 删除该键，读回默认空串（跟随主题）
        config.set('lyric.textColor', undefined);
        config.set('lyric.activeColor', undefined);
    };

    return (
        <View style={styles.root}>
            <Text size="xl" weight="bold" lineHeight="tight">
                {t('lyricColorPanel.title')}
            </Text>
            <View style={styles.rows}>
                <ColorRow
                    label={t('lyricColorPanel.normal')}
                    value={effectiveText}
                    isDefault={customText === ''}
                    onPress={() =>
                        openPicker(
                            'lyric.textColor',
                            t('lyricColorPanel.pickerNormal'),
                            customText,
                            effectiveText,
                        )
                    }
                />
                <ColorRow
                    label={t('lyricColorPanel.active')}
                    value={effectiveActive}
                    isDefault={customActive === ''}
                    onPress={() =>
                        openPicker(
                            'lyric.activeColor',
                            t('lyricColorPanel.pickerActive'),
                            customActive,
                            effectiveActive,
                        )
                    }
                />
            </View>
            {customText !== '' || customActive !== '' ? (
                <Button
                    variant="filled"
                    tone="neutral"
                    onPress={reset}
                >
                    {t('lyricColorPanel.restoreDefault')}
                </Button>
            ) : null}
        </View>
    );
}

/** 打开歌词颜色面板；点选即时生效，播放页与歌词页共用 */
export const showLyricColorPanel = definePanel<void, void>(LyricColorPanelView);

const styles = StyleSheet.create({
    root: {
        paddingHorizontal: space.lg,
        gap: space.lg,
    },
    rows: {
        gap: space.sm,
    },
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        minHeight: layout.hitTarget,
        borderRadius: radius.md,
        paddingHorizontal: space.md,
        paddingVertical: space.sm,
    },
    swatch: {
        width: 28,
        height: 28,
        borderRadius: 14,
        borderWidth: StyleSheet.hairlineWidth,
    },
    rowText: {
        flex: 1,
        gap: 2,
    },
});
