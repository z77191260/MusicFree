/**
 * 自动分类 / 智能歌单的数据装配 hooks：从各数据源收集快照 + 读取自动分类设置与自定义规则
 * 纯计算在 core/smartLists；本文件只负责订阅与合并，供自动分类页与首页入口共用
 */
import { useMemo } from 'react';

import { useConfig } from '@/core/config';
import { useHistory } from '@/core/history';
import {
    useCueLibrary,
    useLocalCollections,
    useLocalLibraryEntries,
} from '@/core/localMusic';
import { useBookmarks } from '@/core/player';
import { usePlayStats } from '@/core/playStats';
import { useRatings } from '@/core/ratings';
import {
    buildCandidates,
    DEFAULT_SMART_LIST_SETTINGS,
} from '@/core/smartLists';

import type {
    SmartListRule,
    SmartListSettings,
    SmartListSources,
} from '@/core/smartLists';

const NO_RULES: readonly SmartListRule[] = [];
const NO_ITEMS: readonly never[] = [];

/** 自动分类相关设置（低评分阈值 / 长曲目阈值 / 每类上限；未设回默认） */
export function useSmartListSettings(): SmartListSettings {
    const low = useConfig('smartLists.lowRatingThreshold');
    const long = useConfig('smartLists.longTrackSeconds');
    const cap = useConfig('smartLists.maxItems');
    return useMemo(
        () => ({
            lowRatingThreshold:
                low ?? DEFAULT_SMART_LIST_SETTINGS.lowRatingThreshold,
            longTrackSeconds:
                long ?? DEFAULT_SMART_LIST_SETTINGS.longTrackSeconds,
            maxItems: cap ?? DEFAULT_SMART_LIST_SETTINGS.maxItems,
        }),
        [low, long, cap],
    );
}

/** 已保存的自定义智能歌单（顺序即展示顺序） */
export function useCustomSmartLists(): readonly SmartListRule[] {
    const raw = useConfig('smartLists.custom');
    return raw ?? NO_RULES;
}

/** 收集全部智能歌单数据源：候选池（本地库 + 评分 + 统计）、统计、评分、历史、书签、CUE */
export function useSmartListSources(): SmartListSources {
    const entries = useLocalLibraryEntries();
    const stats = usePlayStats();
    const ratings = useRatings();
    const history = useHistory();
    const bookmarkEntries = useBookmarks();
    const folderCollections = useLocalCollections('folders');
    const folderPaths = useMemo(
        () =>
            folderCollections.flatMap(collection =>
                collection.kind === 'folder' ? [collection.path] : [],
            ),
        [folderCollections],
    );
    const { tracks: cueTracks, loading: cueLoading } = useCueLibrary(folderPaths);
    const bookmarks = useMemo(
        () => bookmarkEntries.map(entry => entry.item),
        [bookmarkEntries],
    );
    return useMemo<SmartListSources>(
        () => ({
            candidates: buildCandidates(entries, ratings, stats.tracks),
            stats: stats.tracks,
            ratings,
            history: history ?? NO_ITEMS,
            bookmarks,
            cueTracks: cueTracks ?? NO_ITEMS,
            cueLoading,
        }),
        [
            entries,
            ratings,
            stats.tracks,
            history,
            bookmarks,
            cueTracks,
            cueLoading,
        ],
    );
}
