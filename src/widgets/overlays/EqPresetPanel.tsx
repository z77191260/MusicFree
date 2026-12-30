/**
 * 均衡预设面板（底部 Panel）：顶部搜索框 + 3 列网格浏览 / 搜索均衡曲线
 * - 未输入关键词：为当前设备推荐（有匹配时）+ 按品牌 / 型号排序的全部 AutoEq 耳机曲线（3900+ 条，虚拟化列表）
 * - 输入关键词：同时匹配内置风格预设、音效包预设与 AutoEq 耳机曲线（品牌 / 型号），点块即应用、面板不收
 * - 均衡器顶部预设条只放常用内置风格预设与自定义；耳机曲线统一在这里找，避免两处重复
 * 渲染在 OverlayHost 里（导航树之外）
 */
import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';

import { definePanel } from '@/components/overlay';
import { Icon } from '@/components/ui/Icon';
import { IconButton, iconButtonEdgeInset } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { Text } from '@/components/ui/Text';
import {
    audioEffect,
    browseAutoEq,
    recommendAutoEq,
    searchAutoEq,
    useAutoEqLibrary,
    useEqPresetId,
    useOutputDevice,
} from '@/core/audioEffect';
import {
    borderWidth,
    layout,
    opacity,
    radius,
    space,
    useColors,
} from '@/design';
import { useT } from '@/i18n';
import { EqMiniCurve } from '@/widgets/audioEffect/EqMiniCurve';
import {
    exportAutoEqPackToFile,
    importAutoEqPackFromFile,
} from '@/widgets/autoEqPackTransfer';
import { useEqPresetOptions } from '@/widgets/hooks/useEqPresetOptions';

import type { OverlayProps } from '@/components/overlay';

interface EqPresetPanelOptions {
    /** 旧调用（音效页传入）仍可传；面板行为一致 */
    mixerOnScreen?: boolean;
}

const AUTOEQ_PREFIX = 'builtin/autoeq-';
const COLUMNS = 3;
const SELECTED_BORDER = borderWidth.hairline * 2;

interface CurveOption {
    presetId: string;
    label: string;
}

function chunkRows(
    items: readonly CurveOption[],
): (CurveOption | null)[][] {
    const rows: (CurveOption | null)[][] = [];
    for (let i = 0; i < items.length; i += COLUMNS) {
        const row: (CurveOption | null)[] = items.slice(i, i + COLUMNS);
        while (row.length < COLUMNS) {
            row.push(null);
        }
        rows.push(row);
    }
    return rows;
}

/** 选中 / 未选中的底色与描边 */
function useTileColors(selected: boolean) {
    const colors = useColors();
    return selected
        ? { backgroundColor: colors.primarySoft, borderColor: colors.primary }
        : {
              backgroundColor: colors.surfaceVariant,
              borderColor: 'transparent',
          };
}

function PresetTile({
    option,
    selected,
    onPress,
}: {
    option: CurveOption;
    selected: boolean;
    onPress: () => void;
}) {
    const tileColors = useTileColors(selected);
    return (
        <Pressable
            onPress={onPress}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            accessibilityLabel={option.label}
            style={({ pressed }) => [
                styles.card,
                styles.tile,
                tileColors,
                pressed ? styles.pressed : null,
            ]}
        >
            <EqMiniCurve
                presetId={option.presetId}
                tone={selected ? 'primary' : 'textSecondary'}
            />
            {/* 单行省略：任何名称长度都不改变块的大小 */}
            <Text
                size="sm"
                color={selected ? 'primary' : 'text'}
                numberOfLines={1}
                style={styles.tileLabel}
            >
                {option.label}
            </Text>
            {selected ? (
                <View style={styles.check}>
                    <Icon name="check" size="xs" color="primary" />
                </View>
            ) : null}
        </Pressable>
    );
}

function TileRows({
    rows,
    presetId,
    onSelect,
}: {
    rows: readonly (CurveOption | null)[][];
    presetId: string | null;
    onSelect: (presetId: string) => void;
}) {
    return (
        <View style={styles.grid}>
            {rows.map((row, r) => (
                <View key={r} style={styles.row}>
                    {row.map((option, c) =>
                        option ? (
                            <PresetTile
                                key={option.presetId}
                                option={option}
                                selected={option.presetId === presetId}
                                onPress={() => onSelect(option.presetId)}
                            />
                        ) : (
                            // 末行补空位：与块同样的内距与描边宽，flex 等分时宽度才一致
                            <View
                                key={`pad-${c}`}
                                style={[styles.card, styles.tile, styles.filler]}
                            />
                        ),
                    )}
                </View>
            ))}
        </View>
    );
}

function EqPresetPanelView({ close }: OverlayProps<EqPresetPanelOptions | void, void>) {
    const t = useT();
    const presetId = useEqPresetId();
    const device = useOutputDevice();
    const localOptions = useEqPresetOptions(false);
    const library = useAutoEqLibrary();
    const [query, setQuery] = useState('');
    const trimmed = query.trim();

    const recommendations = device.name ? recommendAutoEq(device.name, 5) : [];
    const recommendRows = chunkRows(
        recommendations.map(preset => ({
            presetId: AUTOEQ_PREFIX + preset.id,
            label: preset.name,
        })),
    );

    const items = useMemo<CurveOption[]>(() => {
        if (!trimmed) {
            return browseAutoEq(library.length).map(preset => ({
                presetId: AUTOEQ_PREFIX + preset.id,
                label: preset.name,
            }));
        }
        const q = trimmed.toLowerCase();
        const locals = localOptions
            .filter(
                option =>
                    option.presetId !== null &&
                    option.label.toLowerCase().includes(q),
            )
            .map(option => ({
                presetId: option.presetId as string,
                label: option.label,
            }));
        const localIds = new Set(locals.map(option => option.presetId));
        const autoEq = searchAutoEq(trimmed, library.length)
            .map(preset => ({
                presetId: AUTOEQ_PREFIX + preset.id,
                label: preset.name,
            }))
            .filter(option => !localIds.has(option.presetId));
        return [...locals, ...autoEq];
    }, [trimmed, localOptions, library]);
    const rows = useMemo(() => chunkRows(items), [items]);

    const apply = (id: string) => {
        audioEffect.selectEqPreset(id);
    };

    const header = (
        <View style={styles.headerBlock}>
            <Text size="xs" color="textSecondary">
                {trimmed
                    ? t('eqPresetPanel.resultCount', { count: items.length })
                    : t('autoEqPanel.browseHint', {
                          count: library.length,
                      })}
            </Text>
            {trimmed === '' && recommendRows.length > 0 ? (
                <View style={styles.section}>
                    <Text size="sm" weight="bold" color="primary">
                        {t('autoEqPanel.recommended')}
                    </Text>
                    {device.name ? (
                        <Text size="xs" color="textSecondary">
                            {t('autoEqPanel.device', { name: device.name })}
                        </Text>
                    ) : null}
                    <TileRows
                        rows={recommendRows}
                        presetId={presetId}
                        onSelect={apply}
                    />
                </View>
            ) : null}
        </View>
    );

    return (
        <View style={styles.root}>
            <View style={styles.header}>
                <Text
                    size="xl"
                    weight="bold"
                    numberOfLines={1}
                    accessibilityRole="header"
                    style={styles.title}
                >
                    {t('eqPresetPanel.title')}
                </Text>
                <IconButton
                    icon="import"
                    tone="textSecondary"
                    onPress={() => {
                        importAutoEqPackFromFile().catch(() => undefined);
                    }}
                    accessibilityLabel={t('eqPresetPanel.importPack')}
                />
                <IconButton
                    icon="share-2"
                    tone="textSecondary"
                    onPress={() => {
                        exportAutoEqPackToFile().catch(() => undefined);
                    }}
                    accessibilityLabel={t('eqPresetPanel.exportPack')}
                />
                <IconButton
                    icon="x"
                    tone="textSecondary"
                    onPress={() => close()}
                    accessibilityLabel={t('common.close')}
                />
            </View>
            <View style={styles.search}>
                <Input
                    value={query}
                    onChangeText={setQuery}
                    placeholder={t('eqPresetPanel.searchPlaceholder')}
                    leadingIcon="search"
                    clearable
                    size="md"
                />
            </View>
            <FlatList
                style={styles.body}
                contentContainerStyle={styles.content}
                data={rows}
                keyExtractor={(row, index) =>
                    `${row[0]?.presetId ?? 'pad'}-${index}`
                }
                renderItem={({ item }) => (
                    <TileRows rows={[item]} presetId={presetId} onSelect={apply} />
                )}
                extraData={presetId}
                ListHeaderComponent={header}
                ListEmptyComponent={
                    <Text size="sm" color="textSecondary">
                        {t('autoEqPanel.empty')}
                    </Text>
                }
                ListFooterComponent={
                    <Text size="xs" color="textSecondary" style={styles.footer}>
                        {t('eqPresetPanel.hint')}
                    </Text>
                }
                initialNumToRender={12}
                windowSize={7}
                keyboardShouldPersistTaps="handled"
            />
        </View>
    );
}

/** 打开「均衡预设」面板 */
const showEqPresetPanel = definePanel<EqPresetPanelOptions | void, void>(
    EqPresetPanelView,
);

const styles = StyleSheet.create({
    root: {
        flexGrow: 1,
        flexShrink: 1,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingLeft: layout.screenGutter,
        /** 右端是贴边关闭按钮，外推后图标本体落回内容线 */
        paddingRight: iconButtonEdgeInset(layout.screenGutter),
        marginBottom: space.sm,
    },
    title: {
        flex: 1,
        marginRight: space.sm,
    },
    search: {
        paddingHorizontal: layout.screenGutter,
        marginBottom: space.sm,
    },
    body: {
        flexGrow: 1,
        flexShrink: 1,
    },
    content: {
        paddingHorizontal: layout.screenGutter,
        paddingBottom: space.lg,
        gap: space.sm,
    },
    headerBlock: {
        gap: space.sm,
    },
    section: {
        gap: space.xs,
    },
    grid: {
        gap: space.sm,
    },
    row: {
        flexDirection: 'row',
        gap: space.sm,
    },
    // 网格块与推荐块共用的卡片：未选中时描边透明但宽度照留，选中不改变尺寸
    card: {
        alignItems: 'center',
        gap: space.xs,
        padding: space.sm,
        borderRadius: radius.lg,
        borderWidth: SELECTED_BORDER,
    },
    // flex 1 = 基准 0 等分整行：宽度与名称长短无关
    tile: {
        flex: 1,
    },
    tileLabel: {
        maxWidth: '100%',
    },
    filler: {
        borderColor: 'transparent',
    },
    footer: {
        marginTop: space.md,
    },
    check: {
        position: 'absolute',
        top: space.xs,
        right: space.xs,
    },
    pressed: {
        opacity: opacity.pressed,
    },
});

export { showEqPresetPanel };
export type { EqPresetPanelOptions };
