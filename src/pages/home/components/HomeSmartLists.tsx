/**
 * 首页「自动分类」横向入口：最近添加 / 最常播放 / 最高评分 / 低评分 / 长曲目 / 最近播放 / 播放书签 / CUE 分轨
 * 以及用户自定义的规则智能歌单；每格只显示一张封面（分类内第一首有图的歌），空分类回退分类图标；
 * 点按进自动分类页并定位到对应分类
 */
import { useNavigation } from '@react-navigation/native';
import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { MediaCover } from '@/components/ui/MediaCover';
import { Text } from '@/components/ui/Text';
import {
    SMART_LIST_CATEGORIES,
    buildSmartListItems,
    customSelectionOf,
    type SmartListCategory,
    type SmartListSelection,
} from '@/core/smartLists';
import { borderWidth, opacity, radius, space, useColors } from '@/design';
import {
    useCustomSmartLists,
    useSmartListSettings,
    useSmartListSources,
} from '@/hooks/useSmartLists';
import { useT } from '@/i18n';
import { firstNonBlank } from '@/utils/text';

import type { IconName } from '@/components/ui/icons.generated';

const FALLBACK_ICONS: Record<SmartListCategory, IconName> = {
    recentAdded: 'plus',
    mostPlayed: 'flame',
    topRated: 'star',
    lowRated: 'heart-off',
    longTracks: 'timer',
    recentPlayed: 'history',
    bookmarks: 'bookmark',
    cue: 'disc-3',
};

const CUSTOM_ICON: IconName = 'list-checks';
const COVER_SIZE = 88;

interface HomeTile {
    key: SmartListSelection;
    label: string;
    icon: IconName;
    /** 单张封面：分类内第一首有图的歌；没有则由 MediaCover 回退分类图标 */
    cover?: string;
}

export function HomeSmartLists({
    onLongPress,
}: {
    onLongPress?: () => void;
} = {}) {
    const t = useT();
    const colors = useColors();
    const navigation = useNavigation();
    const settings = useSmartListSettings();
    const rules = useCustomSmartLists();
    const sources = useSmartListSources();

    const tiles = useMemo<HomeTile[]>(() => {
        const now = Date.now();
        const tileOf = (
            key: SmartListSelection,
            label: string,
            icon: IconName,
        ): HomeTile => {
            const items = buildSmartListItems(
                key,
                sources,
                rules,
                settings,
                now,
            );
            // 只取一张图：分类内第一首真有封面的歌（首条可能缺图，不能直接拿 items[0]）
            const cover = items.find(item => firstNonBlank(item.artwork))
                ?.artwork;
            return { key, label, icon, cover };
        };
        const result: HomeTile[] = SMART_LIST_CATEGORIES.map(category =>
            tileOf(
                category,
                t(`smartLists.${category}`),
                FALLBACK_ICONS[category],
            ),
        );
        for (const rule of rules) {
            result.push(
                tileOf(customSelectionOf(rule.id), rule.name, CUSTOM_ICON),
            );
        }
        return result;
    }, [sources, rules, settings, t]);

    return (
        <View style={styles.wrap}>
            <Text
                size="sm"
                weight="medium"
                color="textSecondary"
                style={styles.sectionTitle}
            >
                {t('smartLists.title')}
            </Text>
            <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.row}
            >
                {tiles.map(tile => (
                    <Pressable
                        key={tile.key}
                        onPress={() =>
                            navigation.navigate('SmartLists', {
                                category: tile.key,
                            })
                        }
                        onLongPress={onLongPress}
                        accessibilityRole="button"
                        accessibilityLabel={tile.label}
                        style={({ pressed }) => [
                            styles.tile,
                            {
                                backgroundColor: colors.surface,
                                borderColor: colors.border,
                                opacity: pressed ? opacity.pressed : 1,
                            },
                        ]}
                    >
                        <MediaCover
                            source={tile.cover}
                            fallbackIcon={tile.icon}
                            size={COVER_SIZE}
                            radius={radius.sm}
                        />
                        <Text size="sm" weight="medium" numberOfLines={1}>
                            {tile.label}
                        </Text>
                    </Pressable>
                ))}
            </ScrollView>
        </View>
    );
}

const styles = StyleSheet.create({
    wrap: {
        gap: space.xs,
    },
    sectionTitle: {
        marginLeft: space.xs,
    },
    row: {
        gap: space.sm,
        paddingHorizontal: space.xs,
        paddingVertical: space.xs,
    },
    tile: {
        borderRadius: radius.md,
        borderWidth: borderWidth.hairline,
        padding: space.sm,
        alignItems: 'center',
        gap: space.xs,
        width: COVER_SIZE + space.sm * 2,
    },
});
