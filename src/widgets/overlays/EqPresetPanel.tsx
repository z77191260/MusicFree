/**
 * 均衡预设面板（底部 Panel）：顶部搜索框 + 3 列网格浏览 / 搜索均衡曲线
 * - 未输入关键词：为当前设备推荐（有匹配时）+ 按品牌 / 型号排序的全部 AutoEq 耳机曲线（3900+ 条，虚拟化列表）
 * - 输入关键词：同时匹配内置风格预设、音效包预设与 AutoEq 耳机曲线（品牌 / 型号），点块即应用、面板不收
 * - 均衡器顶部预设条只放常用内置风格预设与自定义；耳机曲线统一在这里找，避免两处重复
 * - 打开时定位当前在用的预设：AutoEq 曲线库里的曲线自动滚到所在行并高亮；风格 / 音效包预设不在浏览列表里，
 *   直接把预设名填进搜索框让它出现在结果里
 * 渲染在 OverlayHost 里（导航树之外）
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    FlatList,
    Pressable,
    StyleSheet,
    View,
    type LayoutChangeEvent,
} from 'react-native';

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
    useEqPresetSummary,
    useOutputDevice,
} from '@/core/audioEffect';
import {
    borderWidth,
    fontSize,
    layout,
    lineHeightMultiplier,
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
import { usePresetLabel } from '@/widgets/hooks/usePresetLabel';

import type { OverlayProps } from '@/components/overlay';

interface EqPresetPanelOptions {
    /** 旧调用（音效页传入）仍可传；面板行为一致 */
    mixerOnScreen?: boolean;
}

const AUTOEQ_PREFIX = 'builtin/autoeq-';
const COLUMNS = 3;
const SELECTED_BORDER = borderWidth.hairline * 2;
/** 网格行高：卡片上下边框 + 内距 + 迷你曲线 + 间距 + 单行标签行高（固定值，供列表按行定位） */
const ROW_HEIGHT =
    SELECTED_BORDER * 2 +
    space.sm * 2 +
    space.xl +
    space.xs +
    fontSize.sm * lineHeightMultiplier.normal;
/** 行与行 / 列表头与首行之间的间距，与 styles.content 的 gap 保持一致 */
const ROW_GAP = space.sm;
/** 定位当前曲线时目标行停在可视区约 1/3 高度处，上方留几行上下文 */
const SCROLL_TARGET_POSITION = 0.3;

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
            {/* 单行省略：固定行高，任何名称长度都不改变块的大小（列表按行定位依赖固定行高） */}
            <Text
                size="sm"
                lineHeight="normal"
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
    onLayout,
}: {
    rows: readonly (CurveOption | null)[][];
    presetId: string | null;
    onSelect: (presetId: string) => void;
    /** 仅数据行传入：用于上报固定行高（列表头里的推荐块不传） */
    onLayout?: (e: LayoutChangeEvent) => void;
}) {
    return (
        <View style={styles.grid} onLayout={onLayout}>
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
    const presetLabel = usePresetLabel();
    const presetId = useEqPresetId();
    const currentSummary = useEqPresetSummary(presetId);
    const currentLabel = currentSummary ? presetLabel(currentSummary) : '';
    const device = useOutputDevice();
    const localOptions = useEqPresetOptions(false);
    const library = useAutoEqLibrary();
    const isLibraryCurve = useMemo(
        () =>
            presetId !== null &&
            presetId.startsWith(AUTOEQ_PREFIX) &&
            library.some(preset => AUTOEQ_PREFIX + preset.id === presetId),
        [library, presetId],
    );
    // 当前是 AutoEq 曲线库里的曲线：默认全量浏览，开面板后滚到它所在行；
    // 其余预设（内置风格 / 音效包）不在浏览列表里，直接用预设名搜索让它出现在结果里
    const [query, setQuery] = useState(() =>
        presetId && !isLibraryCurve && currentLabel ? currentLabel : '',
    );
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

    // 当前曲线在浏览网格中的行号（仅全量浏览时定位；-1 = 不需要滚动）
    const targetRow = useMemo(() => {
        if (!presetId || !isLibraryCurve || trimmed !== '') {
            return -1;
        }
        return rows.findIndex(row =>
            row.some(option => option?.presetId === presetId),
        );
    }, [isLibraryCurve, presetId, rows, trimmed]);

    const listRef = useRef<FlatList<(CurveOption | null)[]>>(null);
    const scrolledToTarget = useRef(false);
    // 列表头高度与首行实际高度：都按 onLayout 实测，行定位才不受字体 / 像素取整影响
    const [headerHeight, setHeaderHeight] = useState(0);
    const [rowHeight, setRowHeight] = useState<number | null>(null);

    const getItemLayout = useCallback(
        (_data: unknown, index: number) => {
            const length = rowHeight ?? ROW_HEIGHT;
            return {
                length,
                offset: headerHeight + ROW_GAP + index * (length + ROW_GAP),
                index,
            };
        },
        [headerHeight, rowHeight],
    );

    useEffect(() => {
        if (scrolledToTarget.current) {
            return;
        }
        if (targetRow <= 0) {
            scrolledToTarget.current = true;
            return;
        }
        if (headerHeight <= 0 || rowHeight === null) {
            return;
        }
        scrolledToTarget.current = true;
        listRef.current?.scrollToIndex({
            index: targetRow,
            viewPosition: SCROLL_TARGET_POSITION,
            animated: false,
        });
    }, [headerHeight, rowHeight, targetRow]);

    const onItemRowLayout = useCallback((e: LayoutChangeEvent) => {
        const height = e.nativeEvent.layout.height;
        if (height > 0) {
            setRowHeight(prev => (prev === null ? height : prev));
        }
    }, []);

    const apply = (id: string) => {
        audioEffect.selectEqPreset(id);
    };

    const header = (
        <View
            style={styles.headerBlock}
            onLayout={(e: LayoutChangeEvent) => {
                const height = e.nativeEvent.layout.height;
                setHeaderHeight(prev =>
                    Math.abs(prev - height) > 0.5 ? height : prev,
                );
            }}
        >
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
                ref={listRef}
                style={styles.body}
                contentContainerStyle={styles.content}
                data={rows}
                keyExtractor={(row, index) =>
                    `${row[0]?.presetId ?? 'pad'}-${index}`
                }
                getItemLayout={getItemLayout}
                renderItem={({ item }) => (
                    <TileRows
                        rows={[item]}
                        presetId={presetId}
                        onSelect={apply}
                        onLayout={onItemRowLayout}
                    />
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
