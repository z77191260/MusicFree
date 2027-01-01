/**
 * 首页「自动分类」横向入口：最近添加 / 最常播放 / 最高评分 / 低评分 / 长曲目 / 最近播放 / 播放书签 / CUE 分轨
 * 以及用户自定义的规则智能歌单；每格用该分类前 4 首的封面拼 2×2 封面图，空分类显示分类图标；
 * 点按进自动分类页并定位到对应分类
 */
import { useNavigation } from '@react-navigation/native';
import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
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

import type { IconName } from '@/components/ui/icons.generated';
import type { MusicItem } from '@/types';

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
const COLLAGE_SIZE = 88;
const COVER_SIZE = 42;
const COVER_COUNT = 4;

interface HomeTile {
    key: SmartListSelection;
    label: string;
    icon: IconName;
    items: readonly MusicItem[];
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
        const result: HomeTile[] = SMART_LIST_CATEGORIES.map(category => ({
            key: category,
            label: t(`smartLists.${category}`),
            icon: FALLBACK_ICONS[category],
            items: buildSmartListItems(
                category,
                sources,
                rules,
                settings,
                now,
            ).slice(0, COVER_COUNT),
        }));
        for (const rule of rules) {
            const key = customSelectionOf(rule.id);
            result.push({
                key,
                label: rule.name,
                icon: CUSTOM_ICON,
                items: buildSmartListItems(
                    key,
                    sources,
                    rules,
                    settings,
                    now,
                ).slice(0, COVER_COUNT),
            });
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
                        <View
                            style={[
                                styles.collage,
                                {
                                    backgroundColor: colors.surfaceVariant,
                                },
                            ]}
                        >
                            {tile.items.length > 0 ? (
                                tile.items.map((item, index) => (
                                    <MediaCover
                                        key={`${item.platform}:${item.id}:${index}`}
                                        source={item.artwork}
                                        fallbackIcon={tile.icon}
                                        size={COVER_SIZE}
                                        radius={radius.sm}
                                    />
                                ))
                            ) : (
                                <Icon
                                    name={tile.icon}
                                    size="lg"
                                    color="textSecondary"
                                />
                            )}
                        </View>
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
        width: COLLAGE_SIZE + space.sm * 2,
    },
    collage: {
        width: COLLAGE_SIZE,
        height: COLLAGE_SIZE,
        borderRadius: radius.sm,
        overflow: 'hidden',
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 2,
    },
});
