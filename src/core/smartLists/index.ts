/**
 * 自动分类：分类清单与把播放统计条目转回曲目的共享纯函数
 * 首页入口卡与自动分类页共用同一份分类顺序与键名，避免两处各排一套
 */
import type { TrackStat } from '@/core/playStats/types';
import type { MusicItem } from '@/types';

export type SmartListCategory =
    | 'recentAdded'
    | 'mostPlayed'
    | 'topRated'
    | 'recentPlayed'
    | 'bookmarks'
    | 'cue';

export const SMART_LIST_CATEGORIES: readonly SmartListCategory[] = [
    'recentAdded',
    'mostPlayed',
    'topRated',
    'recentPlayed',
    'bookmarks',
    'cue',
];

/** 播放统计条目 → 曲目（无封面 / 时长的兜底字段按空值） */
export function statToItem(stat: TrackStat): MusicItem {
    return {
        platform: stat.platform,
        id: stat.id,
        title: stat.title,
        artist: stat.artist,
        album: stat.album,
        artwork: stat.artwork,
        duration: 0,
    };
}

/** 按 mediaKey 去重（保持顺序） */
export function dedupeByKey(items: readonly MusicItem[]): MusicItem[] {
    const seen = new Set<string>();
    const result: MusicItem[] = [];
    for (const item of items) {
        const key = JSON.stringify([item.platform, item.id]);
        if (seen.has(key)) {
            continue;
        }
        seen.add(key);
        result.push(item);
    }
    return result;
}
