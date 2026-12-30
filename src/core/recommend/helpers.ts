import type { StoredCandidate } from './candidates';
import type { FeedbackEvent } from './types';
import type { MusicItem } from '@/types';

/** 每个来源歌单进共现图的最多曲目数 */
const MAX_SOURCE_PLAYLIST_ITEMS = 40;
/** 进共现图的来源歌单数量上限（控制图规模） */
const MAX_SOURCE_PLAYLISTS = 30;

/** 从候选池按来源分组，供共现图低权重使用（只影响候选相似度，不进用户画像） */
export function groupSourcePlaylists(
    candidates: readonly StoredCandidate[],
): MusicItem[][] {
    const map = new Map<string, MusicItem[]>();
    for (const candidate of candidates) {
        const ids =
            candidate.sourceIds ??
            (candidate.sourceId ? [candidate.sourceId] : []);
        for (const id of ids) {
            let list = map.get(id);
            if (!list) {
                list = [];
                map.set(id, list);
            }
            if (list.length < MAX_SOURCE_PLAYLIST_ITEMS) {
                list.push(candidate.item);
            }
        }
    }
    return [...map.values()]
        .filter(list => list.length >= 3)
        .slice(0, MAX_SOURCE_PLAYLISTS);
}

/** 每个 key 最近一次反馈事件 */
export function latestEvents(
    feedback: readonly FeedbackEvent[],
): Map<string, FeedbackEvent> {
    const latest = new Map<string, FeedbackEvent>();
    for (const event of feedback) {
        const prev = latest.get(event.key);
        if (!prev || event.at >= prev.at) {
            latest.set(event.key, event);
        }
    }
    return latest;
}
