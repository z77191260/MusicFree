import { mediaKey } from '@/utils/media';

import { decay } from './profile';
import { normField } from './text';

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
    /** 二跳传递相似度：两首歌有共同邻居时打折计入 [0,1] */
    secondHop(aKey: string, bKey: string): number;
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
        const lastAt =
            typeof list[0]?.playedAt === 'number'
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

    const neighborCache = new Map<
        string,
        readonly (readonly [string, number])[]
    >();
    const neighborMapCache = new Map<string, Map<string, number>>();
    const neighborMap = (key: string): Map<string, number> => {
        const cached = neighborMapCache.get(key);
        if (cached) {
            return cached;
        }
        const map = new Map<string, number>();
        for (const [other, sim] of neighborsOf(key)) {
            map.set(other, sim);
        }
        neighborMapCache.set(key, map);
        return map;
    };

    function neighborsOf(key: string): readonly (readonly [string, number])[] {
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
    }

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
        secondHop(aKey: string, bKey: string): number {
            if (aKey === bKey) {
                return 0;
            }
            const na = neighborsOf(aKey);
            const nb = neighborsOf(bKey);
            if (na.length === 0 || nb.length === 0) {
                return 0;
            }
            const [small, largeMap] =
                na.length <= nb.length
                    ? [na, neighborMap(bKey)]
                    : [nb, neighborMap(aKey)];
            let best = 0;
            for (const [mid, s1] of small) {
                const s2 = largeMap.get(mid);
                if (s2 !== undefined) {
                    best = Math.max(best, Math.min(s1, s2));
                }
            }
            // 二跳打折：间接关联只有直接共现一半的权重
            return Math.min(1, best * 0.5);
        },
        neighbors: neighborsOf,
    };
}

/** 歌手共现图：哪些歌手常一起被你喜欢（收藏 / 歌单 / 会话） */
export interface ArtistGraph {
    /** 归一化共现相似度 [0,1] */
    similarity(a: string, b: string): number;
    readonly size: number;
}

/**
 * 构建歌手级共现图
 *
 * 解决「不同歌手但同风格」的召回：曲目级共现很稀疏，歌手级粒度更粗更稳，
 * 常被一起收藏 / 放进同一歌单的歌手，其新歌也更容易被推出来
 */
export function buildArtistGraph(input: {
    sessions: readonly (readonly MusicItem[])[];
    playlists: readonly (readonly MusicItem[])[];
    now: number;
}): ArtistGraph {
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
    const addUnit = (items: readonly MusicItem[], weight: number) => {
        const artists: string[] = [];
        for (const item of items) {
            const artist = normField(item.artist);
            if (artist && !artists.includes(artist)) {
                artists.push(artist);
            }
            if (artists.length >= 12) {
                break;
            }
        }
        for (let i = 0; i < artists.length; i++) {
            for (let j = i + 1; j < artists.length; j++) {
                addEdge(artists[i]!, artists[j]!, weight);
            }
        }
    };

    for (const session of input.sessions) {
        addUnit(session.slice(0, 40), 1.0);
    }
    for (const playlist of input.playlists) {
        const list = playlist.slice(0, 40);
        if (list.length < 2) {
            continue;
        }
        addUnit(list, 0.45 / Math.sqrt(list.length));
    }

    return {
        get size() {
            return co.size;
        },
        similarity(a: string, b: string): number {
            if (!a || !b || a === b) {
                return 0;
            }
            const w = co.get(a)?.get(b);
            if (!w) {
                return 0;
            }
            const da = deg.get(a) ?? 0;
            const db = deg.get(b) ?? 0;
            if (da <= 0 || db <= 0) {
                return 0;
            }
            return Math.min(1, w / Math.sqrt(da * db));
        },
    };
}
