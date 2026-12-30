/**
 * 「均衡预设」面板的曲线网格：3 列等宽块、单行标签、左上角收藏星标
 * 抽成独立文件，避免面板主体超过单文件行数上限；行高固定值也在这里定义，供虚拟列表按行定位
 */
import { Pressable, StyleSheet, View, type LayoutChangeEvent } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import {
    borderWidth,
    fontSize,
    lineHeightMultiplier,
    opacity,
    radius,
    space,
    useColors,
} from '@/design';
import { useT } from '@/i18n';
import { EqMiniCurve } from '@/widgets/audioEffect/EqMiniCurve';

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
/** 行与行 / 列表头与首行之间的间距，与面板 styles.content 的 gap 保持一致 */
const ROW_GAP = space.sm;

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

/** 把 AutoEq 短 id 列表解析成当前库里仍存在的曲线块（失效 id 跳过） */
function optionsFromIds(
    ids: readonly string[],
    library: readonly { id: string; name: string }[],
): CurveOption[] {
    const out: CurveOption[] = [];
    for (const id of ids) {
        const preset = library.find(item => item.id === id);
        if (preset) {
            out.push({
                presetId: AUTOEQ_PREFIX + preset.id,
                label: preset.name,
            });
        }
    }
    return out;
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
    favorite,
    onPress,
    onToggleFavorite,
}: {
    option: CurveOption;
    selected: boolean;
    favorite: boolean;
    onPress: () => void;
    /** 仅 AutoEq 曲线传入：左上角星标切换收藏 */
    onToggleFavorite?: () => void;
}) {
    const t = useT();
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
            {onToggleFavorite ? (
                <Pressable
                    onPress={onToggleFavorite}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityState={{ selected: favorite }}
                    accessibilityLabel={
                        favorite
                            ? t('autoEqPanel.a11y.favoriteRemove', {
                                  name: option.label,
                              })
                            : t('autoEqPanel.a11y.favoriteAdd', {
                                  name: option.label,
                              })
                    }
                    style={styles.star}
                >
                    <Icon
                        name="star"
                        size="xs"
                        color={favorite ? 'primary' : 'textSecondary'}
                    />
                </Pressable>
            ) : null}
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
    favoriteIds,
    onSelect,
    onToggleFavorite,
    onLayout,
}: {
    rows: readonly (CurveOption | null)[][];
    presetId: string | null;
    favoriteIds: ReadonlySet<string>;
    onSelect: (presetId: string) => void;
    onToggleFavorite?: (presetId: string) => void;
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
                                favorite={favoriteIds.has(option.presetId)}
                                onPress={() => onSelect(option.presetId)}
                                onToggleFavorite={
                                    onToggleFavorite &&
                                    option.presetId.startsWith(AUTOEQ_PREFIX)
                                        ? () =>
                                              onToggleFavorite(option.presetId)
                                        : undefined
                                }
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

const styles = StyleSheet.create({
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
    check: {
        position: 'absolute',
        top: space.xs,
        right: space.xs,
    },
    star: {
        position: 'absolute',
        top: space.xs,
        left: space.xs,
    },
    pressed: {
        opacity: opacity.pressed,
    },
});

export {
    AUTOEQ_PREFIX,
    chunkRows,
    optionsFromIds,
    ROW_GAP,
    ROW_HEIGHT,
    TileRows,
};
export type { CurveOption };
