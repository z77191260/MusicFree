/**
 * 首页「自动分类」横向入口：最近添加 / 最常播放 / 最高评分 / 最近播放 / 播放书签 / CUE 分轨
 * 每格用该分类前 4 首的封面拼 2×2 封面图，空分类显示分类图标；点按进自动分类页并定位到对应分类
 */
import { useNavigation } from '@react-navigation/native';
import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { MediaCover } from '@/components/ui/MediaCover';
import { Text } from '@/components/ui/Text';
import { useHistory } from '@/core/history';
import { useRecentlyAddedMusic } from '@/core/localMusic';
import { useCueLibrary } from '@/core/localMusic/cueLibrary';
import { useBookmarks } from '@/core/player/bookmarks';
import { usePlayStats } from '@/core/playStats';
import { useRatings } from '@/core/ratings';
import {
    SMART_LIST_CATEGORIES,
    dedupeByKey,
    statToItem,
    type SmartListCategory,
} from '@/core/smartLists';
import { borderWidth, opacity, radius, space, useColors } from '@/design';
import { useT } from '@/i18n';

import type { IconName } from '@/components/ui/icons.generated';
import type { MusicItem } from '@/types';

const FALLBACK_ICONS: Record<SmartListCategory, IconName> = {
    recentAdded: 'plus',
    mostPlayed: 'flame',
    topRated: 'star',
    recentPlayed: 'history',
    bookmarks: 'bookmark',
    cue: 'disc-3',
};

const COLLAGE_SIZE = 88;
const COVER_SIZE = 42;

export function HomeSmartLists() {
    const t = useT();
    const colors = useColors();
    const navigation = useNavigation();
    const recentAdded = useRecentlyAddedMusic(4);
    const stats = usePlayStats();
    const ratings = useRatings();
    const historyItems = useHistory();
    const bookmarkEntries = useBookmarks();
    const { tracks: cueTracks } = useCueLibrary();

    const covers = useMemo<Record<SmartListCategory, readonly MusicItem[]>>(
        () => ({
            recentAdded: recentAdded.slice(0, 4),
            mostPlayed: dedupeByKey(
                Object.values(stats.tracks)
                    .sort((a, b) => b.plays - a.plays || b.seconds - a.seconds)
                    .slice(0, 4)
                    .map(statToItem),
            ),
            topRated: Object.values(ratings)
                .sort((a, b) => b.rating - a.rating || b.at - a.at)
                .slice(0, 4)
                .map(entry => entry.item),
            recentPlayed: historyItems.slice(0, 4),
            bookmarks: bookmarkEntries.slice(0, 4).map(entry => entry.item),
            cue: cueTracks.slice(0, 4),
        }),
        [
            recentAdded,
            stats.tracks,
            ratings,
            historyItems,
            bookmarkEntries,
            cueTracks,
        ],
    );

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
                {SMART_LIST_CATEGORIES.map(category => {
                    const list = covers[category];
                    return (
                        <Pressable
                            key={category}
                            onPress={() =>
                                navigation.navigate('SmartLists', {
                                    category,
                                })
                            }
                            accessibilityRole="button"
                            accessibilityLabel={t(
                                `smartLists.${category}`,
                            )}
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
                                        backgroundColor:
                                            colors.surfaceVariant,
                                    },
                                ]}
                            >
                                {list.length > 0 ? (
                                    list.slice(0, 4).map((item, index) => (
                                        <MediaCover
                                            key={`${item.platform}:${item.id}:${index}`}
                                            source={item.artwork}
                                            fallbackIcon={FALLBACK_ICONS[category]}
                                            size={COVER_SIZE}
                                            radius={radius.sm}
                                        />
                                    ))
                                ) : (
                                    <Icon
                                        name={FALLBACK_ICONS[category]}
                                        size="lg"
                                        color="textSecondary"
                                    />
                                )}
                            </View>
                            <Text
                                size="sm"
                                weight="medium"
                                numberOfLines={1}
                            >
                                {t(`smartLists.${category}`)}
                            </Text>
                        </Pressable>
                    );
                })}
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
