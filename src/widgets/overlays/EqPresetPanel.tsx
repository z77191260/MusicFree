/**
 * 均衡预设面板（底部 Panel）：顶部搜索框 + 3 列网格浏览 / 搜索均衡曲线
 * - 未输入关键词：收藏 + 最近使用 + 为当前设备推荐（有匹配时）+ 按品牌 / 型号排序的全部 AutoEq 耳机曲线（3900+ 条，虚拟化列表）
 * - 每块曲线左上角星标切换收藏；点块即应用并记入最近使用
 * - 输入关键词：同时匹配内置风格预设、音效包预设与 AutoEq 耳机曲线（品牌 / 型号），点块即应用、面板不收
 * - 均衡器顶部预设条只放常用内置风格预设与自定义；耳机曲线统一在这里找，避免两处重复
 * - 打开时定位当前在用的预设：AutoEq 曲线库里的曲线自动滚到所在行并高亮；风格 / 音效包预设不在浏览列表里，
 *   直接把预设名填进搜索框让它出现在结果里
 * 渲染在 OverlayHost 里（导航树之外）
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, StyleSheet, View, type LayoutChangeEvent } from 'react-native';

import { definePanel } from '@/components/overlay';
import { IconButton, iconButtonEdgeInset } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { Text } from '@/components/ui/Text';
import {
    audioEffect,
    browseAutoEq,
    recommendAutoEq,
    recordAutoEqRecent,
    searchAutoEq,
    toggleAutoEqFavorite,
    useAutoEqFavorites,
    useAutoEqLibrary,
    useAutoEqRecents,
    useEqPresetId,
    useEqPresetSummary,
    useOutputDevice,
} from '@/core/audioEffect';
import { layout, space } from '@/design';
import { useT } from '@/i18n';
import {
    exportAutoEqPackToFile,
    importAutoEqPackFromFile,
} from '@/widgets/autoEqPackTransfer';
import { useEqPresetOptions } from '@/widgets/hooks/useEqPresetOptions';
import { usePresetLabel } from '@/widgets/hooks/usePresetLabel';

import {
    AUTOEQ_PREFIX,
    chunkRows,
    optionsFromIds,
    ROW_GAP,
    ROW_HEIGHT,
    TileRows,
} from './EqPresetTiles';

import type { CurveOption } from './EqPresetTiles';
import type { OverlayProps } from '@/components/overlay';

interface EqPresetPanelOptions {
    /** 旧调用（音效页传入）仍可传；面板行为一致 */
    mixerOnScreen?: boolean;
}

/** 顶部「最近使用 / 收藏」区块最多展示几块（更多内容仍可用搜索找到） */
const MAX_SHORTCUT_TILES = 12;
/** 定位当前曲线时目标行停在可视区约 1/3 高度处，上方留几行上下文 */
const SCROLL_TARGET_POSITION = 0.3;

function EqPresetPanelView({ close }: OverlayProps<EqPresetPanelOptions | void, void>) {
    const t = useT();
    const presetLabel = usePresetLabel();
    const presetId = useEqPresetId();
    const currentSummary = useEqPresetSummary(presetId);
    const currentLabel = currentSummary ? presetLabel(currentSummary) : '';
    const device = useOutputDevice();
    // 面板搜索包含参数版音效包预设（几千条）；预设条不列它们
    const localOptions = useEqPresetOptions(false, true);
    const library = useAutoEqLibrary();
    const recentIds = useAutoEqRecents();
    const favoriteIds = useAutoEqFavorites();
    const favoriteSet = useMemo(
        () => new Set(favoriteIds.map(id => AUTOEQ_PREFIX + id)),
        [favoriteIds],
    );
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
    const recentRows = useMemo(
        () =>
            chunkRows(
                optionsFromIds(
                    recentIds.slice(0, MAX_SHORTCUT_TILES),
                    library,
                ),
            ),
        [library, recentIds],
    );
    const favoriteRows = useMemo(
        () =>
            chunkRows(
                optionsFromIds(
                    favoriteIds.slice(0, MAX_SHORTCUT_TILES),
                    library,
                ),
            ),
        [favoriteIds, library],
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
        if (id.startsWith(AUTOEQ_PREFIX)) {
            recordAutoEqRecent(id.slice(AUTOEQ_PREFIX.length));
        }
    };

    const toggleFavorite = (id: string) => {
        if (id.startsWith(AUTOEQ_PREFIX)) {
            toggleAutoEqFavorite(id.slice(AUTOEQ_PREFIX.length));
        }
    };

    const shortcutSections = [
        { key: 'favorites', title: t('autoEqPanel.favorites'), rows: favoriteRows },
        { key: 'recent', title: t('autoEqPanel.recent'), rows: recentRows },
    ].filter(section => section.rows.length > 0);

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
            {trimmed === ''
                ? shortcutSections.map(section => (
                      <View key={section.key} style={styles.section}>
                          <Text size="sm" weight="bold" color="primary">
                              {section.title}
                          </Text>
                          <TileRows
                              rows={section.rows}
                              presetId={presetId}
                              favoriteIds={favoriteSet}
                              onSelect={apply}
                              onToggleFavorite={toggleFavorite}
                          />
                      </View>
                  ))
                : null}
            {trimmed === '' && device.name ? (
                <View style={styles.section}>
                    <Text size="sm" weight="bold" color="primary">
                        {t('autoEqPanel.recommended')}
                    </Text>
                    <Text size="xs" color="textSecondary">
                        {t('autoEqPanel.device', { name: device.name })}
                    </Text>
                    {recommendRows.length > 0 ? (
                        <TileRows
                            rows={recommendRows}
                            presetId={presetId}
                            favoriteIds={favoriteSet}
                            onSelect={apply}
                            onToggleFavorite={toggleFavorite}
                        />
                    ) : (
                        <Text size="xs" color="textSecondary">
                            {t('autoEqPanel.notMatched', {
                                name: device.name,
                            })}
                        </Text>
                    )}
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
                        favoriteIds={favoriteSet}
                        onSelect={apply}
                        onToggleFavorite={toggleFavorite}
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
    footer: {
        marginTop: space.md,
    },
});

export { showEqPresetPanel };
export type { EqPresetPanelOptions };
