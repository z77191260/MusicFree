import { Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import { borderWidth, opacity, radius, space, useColors } from '@/design';

import type { IconName } from '@/components/ui/icons.generated';

/** 一张入口卡：稳定 key + 已翻译文案 + 图标 + 导航动作 */
export interface EntryCardItem {
    key: string;
    label: string;
    icon: IconName;
    a11yLabel: string;
    onPress: () => void;
}

/** 卡高（dp）：≥ 44 触达；图标底 40 上下各留 8 */
export const ENTRY_TILE_HEIGHT = 56;
/** 图标底边长（dp）：与列表行 44 缩略图同一视觉列，比它略小以示「入口」而非「内容」 */
const ICON_WELL = 40;

interface EntryTileProps {
    item: EntryCardItem;
    /** 卡宽（dp）：由调用方按网格 / 分栏算好，末行孤卡保持与同伴等宽 */
    width: number;
    /** 长按回调（自定义首页进编辑态用）；缺省不拦截长按 */
    onLongPress?: () => void;
}

/**
 * 首页类型入口卡：图标 + 标签，等宽受控
 * 竖屏网格（EntryCards）与横屏左栏（HomeWide）共用；列数 / 卡宽算法留在各自调用方
 */
export function EntryTile({ item, width, onLongPress }: EntryTileProps) {
    const colors = useColors();
    return (
        <Pressable
            onPress={item.onPress}
            onLongPress={onLongPress}
            accessibilityRole="button"
            accessibilityLabel={item.a11yLabel}
            style={({ pressed }) => [
                styles.card,
                {
                    width,
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    opacity: pressed ? opacity.pressed : 1,
                },
            ]}
        >
            <View
                style={[styles.iconWell, { backgroundColor: colors.primarySoft }]}
            >
                <Icon name={item.icon} size="md" color="onPrimarySoft" />
            </View>
            <Text
                size="md"
                weight="medium"
                numberOfLines={1}
                style={styles.label}
            >
                {item.label}
            </Text>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    card: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        height: ENTRY_TILE_HEIGHT,
        paddingHorizontal: space.sm,
        borderRadius: radius.md,
        borderWidth: borderWidth.hairline,
    },
    iconWell: {
        width: ICON_WELL,
        height: ICON_WELL,
        borderRadius: radius.md,
        alignItems: 'center',
        justifyContent: 'center',
    },
    label: {
        flex: 1,
    },
});
