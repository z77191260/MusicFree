/**
 * 全屏播放页顶栏：菜单 / 返回 · 页面标题 · 搜索
 * 透明底浮在沉浸封面上，文字用恒浅的 cover 令牌
 */
import { memo } from 'react';
import { StyleSheet, View } from 'react-native';

import { IconButton, iconButtonEdgeInset } from '@/components/ui/IconButton';
import { Text } from '@/components/ui/Text';
import { layout, space } from '@/design';
import { useT } from '@/i18n';

import { PLAYER_COMPACT_NAV_HEIGHT, PLAYER_NAV_HEIGHT } from '../lib/layout';

import type { IconName } from '@/components/ui/icons.generated';

interface PlayerTopBarProps {
    title: string;
    leadingIcon: IconName;
    leadingLabel: string;
    onLeadingPress: () => void;
    onSearch: () => void;
    compact?: boolean;
}

/** 顶栏：首键（菜单/返回）+ 标题 + 尾键（搜索） */
export const PlayerTopBar = memo(function PlayerTopBarBase({
    title,
    leadingIcon,
    leadingLabel,
    onLeadingPress,
    onSearch,
    compact = false,
}: PlayerTopBarProps) {
    const t = useT();
    return (
        <View style={[styles.bar, compact ? styles.barCompact : null]}>
            <View style={styles.leadingWrap}>
                <IconButton
                    icon={leadingIcon}
                    size="lg"
                    tone="coverText"
                    accessibilityLabel={leadingLabel}
                    onPress={onLeadingPress}
                />
                <Text
                    size="lg"
                    weight="medium"
                    color="coverText"
                    numberOfLines={1}
                    style={styles.title}
                >
                    {title}
                </Text>
            </View>
            <IconButton
                icon="search"
                size="lg"
                tone="coverText"
                accessibilityLabel={t('common.search')}
                onPress={onSearch}
            />
        </View>
    );
});

const styles = StyleSheet.create({
    bar: {
        height: PLAYER_NAV_HEIGHT,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: iconButtonEdgeInset(layout.screenGutter),
    },
    leadingWrap: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        marginEnd: space.sm,
    },
    barCompact: {
        height: PLAYER_COMPACT_NAV_HEIGHT,
    },
    title: {
        marginStart: -space.xs,
    },
});
