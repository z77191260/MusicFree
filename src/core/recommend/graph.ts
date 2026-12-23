import { mediaKey } from '@/utils/media';

import { decay } from './profile';

import type { MusicItem } from '@/types';

/** 会话内共现的最大窗口距离（相邻 6 首以内） */
const SESSION_WINDOW = 6;
/** 单个歌单参与共现建模的最大曲目数（防止 O(n²) 爆炸） */
const MAX_PLAYLIST_ITEMS = 40;
/** 一首歌最多保留多少个强邻居 */
const MAX_NEIGHBORS = 60;

/** 基于本机听歌会话与歌单的 ItemCF 共现图 */
export interface CoplayGraph {
    /** 归一化共现相似度 [0,1] */
    similarity(aKey: string, bKey: string): number;
    /** 某曲的强邻居（按相似度降序） */
    neighbors(key: string): readonly (readonly [string, number])[];
    /** 参与建模的曲目数 */
    readonly size: number;
}

/**
 * 构建 ItemCF 共现图
 *
 * 会话共现权重高（用户连续听 = 明确关联），歌单共现权重低（同一歌单可能是编辑拼盘）；
 * 距离越近衰减越少；最终用余弦归一化消除「热门曲和谁都共现」的偏差
 */
export function buildCoplayGraph(input: {
    sessions: readonly (readonly MusicItem[])[];
    playlists: readonly (readonly MusicItem[])[];
    now: number;
}): CoplayGraph {
    const co = new Map<string, Map<string, number>>();
    const deg = new Map<string, number>();

    const addEdge = (a: string, b: string, w: number) => {
        if (a === b || w <= 0) {
            return;
        }
        let rowA = co.get(a);
        if (!rowA) {
            rowA = new Map();
            co.set(a, rowA);
        }
        rowA.set(b, (rowA.get(b) ?? 0) + w);
        let rowB = co.get(b);
        if (!rowB) {
            rowB = new Map();
            co.set(b, rowB);
        }
        rowB.set(a, (rowB.get(a) ?? 0) + w);
        deg.set(a, (deg.get(a) ?? 0) + w);
        deg.set(b, (deg.get(b) ?? 0) + w);
    };

    // 会话共现：带时间衰减与距离衰减
    for (const session of input.sessions) {
        const list = session.slice(0, MAX_PLAYLIST_ITEMS);
        const lastAt = typeof list[0]?.playedAt === 'number'
            ? list[0].playedAt
            : input.now;
        const timeW = decay(input.now - lastAt, 21);
        for (let i = 0; i < list.length; i++) {
            const aItem = list[i];
            if (!aItem) {
                continue;
            }
            const a = mediaKey(aItem);
            const end = Math.min(list.length, i + 1 + SESSION_WINDOW);
            for (let j = i + 1; j < end; j++) {
                const bItem = list[j];
                if (!bItem) {
                    continue;
                }
                const b = mediaKey(bItem);
                const distanceW = 1 / (1 + (j - i - 1) * 0.5);
                addEdge(a, b, timeW * distanceW);
            }
        }
    }

    // 歌单共现：本地歌单 / 收藏歌单 / 榜单曲目列表
    for (const playlist of input.playlists) {
        const list = playlist.slice(0, MAX_PLAYLIST_ITEMS);
        if (list.length < 2) {
            continue;
        }
        const w = 0.45 / Math.sqrt(list.length);
        for (let i = 0; i < list.length; i++) {
            const aItem = list[i];
            if (!aItem) {
                continue;
            }
            const a = mediaKey(aItem);
            for (let j = i + 1; j < list.length; j++) {
                const bItem = list[j];
                if (bItem) {
                    addEdge(a, mediaKey(bItem), w);
                }
            }
        }
    }

    const neighborCache = new Map<string, readonly (readonly [string, number])[]>();

    return {
        get size() {
            return co.size;
        },
        similarity(aKey: string, bKey: string): number {
            const w = co.get(aKey)?.get(bKey);
            if (!w) {
                return 0;
            }
            const da = deg.get(aKey) ?? 0;
            const db = deg.get(bKey) ?? 0;
            if (da <= 0 || db <= 0) {
                return 0;
            }
            return Math.min(1, w / Math.sqrt(da * db));
        },
        neighbors(key: string): readonly (readonly [string, number])[] {
            const cached = neighborCache.get(key);
            if (cached) {
                return cached;
            }
            const row = co.get(key);
            if (!row) {
                return [];
            }
            const da = deg.get(key) ?? 0;
            const out: [string, number][] = [];
            for (const [other, w] of row) {
                const db = deg.get(other) ?? 0;
                if (da > 0 && db > 0) {
                    out.push([other, Math.min(1, w / Math.sqrt(da * db))]);
                }
            }
            out.sort((a, b) => b[1] - a[1]);
            const result = out.slice(0, MAX_NEIGHBORS);
            neighborCache.set(key, result);
            return result;
        },
    };
}
