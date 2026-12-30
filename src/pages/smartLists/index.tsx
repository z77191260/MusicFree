/**
 * 自动分类页：按本地库 / 播放统计 / 评分 / 历史 / 书签 / CUE 分轨自动聚合曲目
 * 顶部切换分类，点曲目以当前列表为队列播放；进入条目「更多」沿用单曲操作面板
 */
import { useRoute, type RouteProp } from '@react-navigation/native';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet } from 'react-native';

import { AppBar } from '@/components/layout/AppBar';
import { PaperPane } from '@/components/layout/PaperPane';
import { Screen } from '@/components/layout/Screen';
import { ContentUnavailable } from '@/components/ui/ContentUnavailable';
import { Text } from '@/components/ui/Text';
import { useHistory } from '@/core/history';
import {
    useRecentlyAddedMusic,
} from '@/core/localMusic';
import { useCueLibrary } from '@/core/localMusic/cueLibrary';
import { player, useHasCurrentMusic } from '@/core/player';
import { useBookmarks } from '@/core/player/bookmarks';
import { usePlayStats } from '@/core/playStats';
import { useRatings } from '@/core/ratings';
import {
    SMART_LIST_CATEGORIES,
    dedupeByKey,
    statToItem,
    type SmartListCategory,
} from '@/core/smartLists';
import { borderWidth, radius, space, useColors } from '@/design';
import { useBackAction } from '@/hooks/useBackAction';
import { useContentColumn } from '@/hooks/useContentColumn';
import { useT } from '@/i18n';
import { mediaKey } from '@/utils/media';
import { MusicBar } from '@/widgets/MusicBar';
import { MusicRow } from '@/widgets/MusicRow';
import { showMusicItemOptionsPanel } from '@/widgets/overlays/MusicItemOptionsPanel';

import type { MusicItem } from '@/types';

type Category = SmartListCategory;

const CATEGORIES = SMART_LIST_CATEGORIES;

export default function SmartListsScreen() {
    const t = useT();
    const colors = useColors();
    const back = useBackAction();
    const hasCurrent = useHasCurrentMusic();
    const column = useContentColumn('list');
    const recentAdded = useRecentlyAddedMusic(100);
    const stats = usePlayStats();
    const ratings = useRatings();
    const historyItems = useHistory();
    const bookmarkEntries = useBookmarks();
    const { tracks: cueTracks, loading: cueLoading } = useCueLibrary();
    const params = useRoute<RouteProp<{ SmartLists?: { category?: Category } }, 'SmartLists'>>()
        .params;
    const [category, setCategory] = useState<Category>(
        params?.category ?? 'recentAdded',
    );
    useEffect(() => {
        if (params?.category) {
            setCategory(params.category);
        }
    }, [params?.category]);

    const items = useMemo<readonly MusicItem[]>(() => {
        switch (category) {
            case 'recentAdded':
                return recentAdded;
            case 'mostPlayed':
                return dedupeByKey(
                    Object.values(stats.tracks)
                        .sort(
                            (a, b) =>
                                b.plays - a.plays || b.seconds - a.seconds,
                        )
                        .slice(0, 100)
                        .map(statToItem),
                );
            case 'topRated':
                return Object.values(ratings)
                    .sort((a, b) => b.rating - a.rating || b.at - a.at)
                    .map(entry => entry.item);
            case 'recentPlayed':
                return historyItems;
            case 'bookmarks':
                return bookmarkEntries.map(entry => entry.item);
            case 'cue':
                return cueTracks;
            default:
                return [];
        }
    }, [
        category,
        recentAdded,
        stats.tracks,
        ratings,
        historyItems,
        bookmarkEntries,
        cueTracks,
    ]);

    const openItemMenu = useCallback((item: MusicItem) => {
        showMusicItemOptionsPanel({ item, source: { kind: 'generic' } });
    }, []);

    const playItem = useCallback(
        (item: MusicItem) => {
            player.replaceQueueAndPlay(item, items).catch(() => {});
        },
        [items],
    );

    const renderItem = useCallback(
        ({ item }: { item: MusicItem }) => (
            <MusicRow item={item} onPress={playItem} onMore={openItemMenu} />
        ),
        [playItem, openItemMenu],
    );

    const contentContainerStyle = column
        ? [styles.listContent, column]
        : styles.listContent;

    const empty =
        category === 'cue' && cueLoading
            ? t('common.loading')
            : t('smartLists.empty');

    return (
        <Screen edges={[]}>
            <AppBar
                title={t('smartLists.title')}
                leading={back}
                contentWidth="list"
            />
            <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.chipBar}
                contentContainerStyle={styles.chipRow}
            >
                {CATEGORIES.map(key => {
                    const active = key === category;
                    return (
                        <Pressable
                            key={key}
                            accessibilityRole="button"
                            accessibilityState={{ selected: active }}
                            onPress={() => setCategory(key)}
                            style={[
                                styles.chip,
                                {
                                    backgroundColor: active
                                        ? colors.primarySoft
                                        : colors.surfaceVariant,
                                    borderColor: active
                                        ? colors.primary
                                        : 'transparent',
                                },
                            ]}
                        >
                            <Text
                                size="sm"
                                color={active ? 'primary' : 'textSecondary'}
                                weight={active ? 'medium' : 'regular'}
                            >
                                {t(`smartLists.${key}`)}
                            </Text>
                        </Pressable>
                    );
                })}
            </ScrollView>
            <PaperPane width="list">
                <FlatList
                    data={items}
                    keyExtractor={mediaKey}
                    renderItem={renderItem}
                    style={styles.list}
                    contentContainerStyle={contentContainerStyle}
                    ListEmptyComponent={
                        <ContentUnavailable
                            icon="list-music"
                            title={empty}
                            style={styles.empty}
                        />
                    }
                />
            </PaperPane>
            {hasCurrent ? <MusicBar /> : null}
        </Screen>
    );
}

const styles = StyleSheet.create({
    chipBar: {
        flexGrow: 0,
    },
    chipRow: {
        paddingHorizontal: space.lg,
        paddingVertical: space.sm,
        gap: space.sm,
    },
    chip: {
        paddingHorizontal: space.md,
        paddingVertical: space.xs,
        borderRadius: radius.full,
        borderWidth: borderWidth.hairline,
    },
    list: {
        flex: 1,
    },
    listContent: {
        paddingBottom: space.lg,
    },
    empty: {
        flex: 1,
    },
});
