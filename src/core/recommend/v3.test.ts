import { rankCandidates } from './engine';
import {
    expandTag,
    languageOf,
    titleTagsOf,
    versionFamily,
    versionOf,
} from './features';
import { buildArtistGraph, buildCoplayGraph } from './graph';
import { buildProfile, completionScore, resolveSkipState } from './profile';
import { buildTagIndex, tagSimilarity } from './similarity';

import type { Candidate, CandidateSource } from './types';
import type { MusicItem } from '@/types';

const now = 1_800_000_000_000;
const KEY = (id: string) => `["test","${id}"]`;

function track(
    id: string,
    title: string,
    artist: string,
    album = '专辑-' + id,
    platform = 'test',
): MusicItem {
    return { platform, id, title, artist, album, artwork: '', duration: 200 };
}

function candidate(item: MusicItem, extra: Partial<Candidate> = {}): Candidate {
    return { item, origin: 'topList', occurrences: 1, ...extra };
}

describe('recommend/feedback 完成度打分', () => {
    test('按停留比例分档：10% 切歌强负，完整听完满分', () => {
        const base = { seconds: 30 };
        expect(
            completionScore({
                ...base,
                kind: 'skip',
                ratio: 0.05,
                seconds: 12,
            }),
        ).toBe(-1);
        expect(
            completionScore({ ...base, kind: 'skip', ratio: 0.2, seconds: 40 }),
        ).toBe(-0.6);
        expect(
            completionScore({
                ...base,
                kind: 'skip',
                ratio: 0.45,
                seconds: 90,
            }),
        ).toBe(-0.2);
        expect(
            completionScore({
                ...base,
                kind: 'play',
                ratio: 0.7,
                seconds: 140,
            }),
        ).toBe(0.4);
        expect(
            completionScore({
                ...base,
                kind: 'play',
                ratio: 0.95,
                seconds: 190,
            }),
        ).toBe(1);
        expect(
            completionScore({
                ...base,
                kind: 'play',
                ratio: 0.6,
                completed: true,
            }),
        ).toBe(1);
    });

    test('不足 8 秒按误触忽略；旧事件无 ratio 时走原二元规则', () => {
        expect(completionScore({ kind: 'skip', seconds: 4, ratio: 0.02 })).toBe(
            0,
        );
        expect(completionScore({ kind: 'skip', seconds: 5 })).toBe(-0.9);
        expect(completionScore({ kind: 'play', seconds: 120 })).toBe(0.7);
    });

    test('首听只算一次，两次低比例跳过才进入排除名单', () => {
        const a = track('a', 'A', 'X');
        const once = buildProfile({
            history: [a],
            favorite: [],
            feedback: [
                {
                    key: KEY('a'),
                    kind: 'skip',
                    at: now - 60_000,
                    seconds: 10,
                    ratio: 0.05,
                },
            ],
            now,
        });
        // 单次切歌：记 1 次（引擎排除阈值是 2），扣分但不判死
        expect(once.skipCounts.get(KEY('a'))).toBe(1);
        expect(once.dislikedKeys.has(KEY('a'))).toBe(true);

        const twice = buildProfile({
            history: [a],
            favorite: [],
            feedback: [
                {
                    key: KEY('a'),
                    kind: 'skip',
                    at: now - 120_000,
                    seconds: 10,
                    ratio: 0.05,
                },
                {
                    key: KEY('a'),
                    kind: 'skip',
                    at: now - 60_000,
                    seconds: 12,
                    ratio: 0.06,
                },
            ],
            now,
        });
        expect(twice.skipCounts.get(KEY('a'))).toBe(2);
        expect(
            resolveSkipState(
                [
                    {
                        key: KEY('a'),
                        kind: 'skip',
                        at: now - 60_000,
                        seconds: 10,
                        ratio: 0.05,
                    },
                ],
                now,
            ).skipCounts.get(KEY('a')),
        ).toBe(1);
    });

    test('完整听完给正反馈加权（首听打折后的值）', () => {
        const a = track('a', 'A', 'X');
        const profile = buildProfile({
            history: [{ ...a, playedAt: now - 60_000 }],
            favorite: [],
            feedback: [
                {
                    key: KEY('a'),
                    kind: 'play',
                    at: now - 10_000,
                    seconds: 200,
                    ratio: 0.99,
                    completed: true,
                },
            ],
            now,
        });
        // 历史 1.0 + 完成度 1.0 × 首听折扣 0.6
        expect(profile.positive.get(KEY('a'))?.weight).toBeCloseTo(1.6, 1);
    });

    test('单次跳过不升级到歌手惩罚，两首以上才降歌手', () => {
        const a = track('a', 'A', 'X');
        const b = track('b', 'B', 'X');
        const one = buildProfile({
            history: [a, b],
            favorite: [],
            feedback: [
                { key: KEY('a'), kind: 'skip', at: now - 60_000, seconds: 10 },
            ],
            now,
        });
        expect(one.skippedArtists.get('x') ?? 0).toBe(0);
        const two = buildProfile({
            history: [a, b],
            favorite: [],
            feedback: [
                { key: KEY('a'), kind: 'skip', at: now - 60_000, seconds: 10 },
                { key: KEY('b'), kind: 'skip', at: now - 50_000, seconds: 10 },
            ],
            now,
        });
        expect(two.skippedArtists.get('x')).toBeGreaterThan(0);
    });
});

describe('recommend/features 语言与版本', () => {
    test('语言识别：中/英/日/韩', () => {
        expect(languageOf(track('1', '晴天', '周杰伦'))).toBe('zh');
        expect(languageOf(track('2', 'Bohemian Rhapsody', 'Queen'))).toBe('en');
        expect(languageOf(track('3', '残酷な天使のテーゼ', '高橋洋子'))).toBe(
            'ja',
        );
        expect(languageOf(track('4', '봄날', 'BTS'))).toBe('ko');
    });

    test('版本识别与版本族去重键', () => {
        expect(versionOf(track('1', '晴天 (Live)', '周杰伦'))).toBe('live');
        expect(versionOf(track('2', '晴天 伴奏', '周杰伦'))).toBe(
            'instrumental',
        );
        expect(versionOf(track('3', '晴天', '周杰伦'))).toBe('main');
        expect(versionFamily(track('1', '晴天 (Live)', '周杰伦'))).toBe(
            versionFamily(track('3', '晴天', '周杰伦')),
        );
    });

    test('歌单标题清洗与标签同义归一', () => {
        expect(titleTagsOf('华语流行｜治愈系｜2024 每日更新')).toEqual([
            '华语流行',
            '治愈系',
        ]);
        expect(expandTag('华语流行')).toEqual(['华语', '流行']);
        expect(expandTag('Rock')).toEqual(['摇滚']);
    });
});

describe('recommend/similarity 歌手标签传播与标题弱标签', () => {
    test('种子歌没有直接标签时，可通过同歌手其他歌借到标签', () => {
        const seedWithoutTag = track('seed', '稻香', '周杰伦');
        const candWithTag = track('c1', '晴天', '周杰伦', '叶惠美');
        const otherGenre = track('c2', 'Rock Anthem', 'Rock Band', 'Rock');
        const sources: CandidateSource[] = [
            {
                id: 's:pop',
                kind: 'recommend',
                platform: 'test',
                tags: ['华语流行'],
            },
            {
                id: 's:rock',
                kind: 'recommend',
                platform: 'test',
                tags: ['摇滚'],
            },
        ];
        const index = buildTagIndex(
            [
                candidate(candWithTag, {
                    origin: 'recommend',
                    sourceId: 's:pop',
                    sourceIds: ['s:pop'],
                }),
                candidate(otherGenre, {
                    origin: 'recommend',
                    sourceId: 's:rock',
                    sourceIds: ['s:rock'],
                }),
            ],
            sources,
        );
        expect(
            tagSimilarity(index, seedWithoutTag, candWithTag),
        ).toBeGreaterThan(0.5);
        expect(tagSimilarity(index, seedWithoutTag, otherGenre)).toBe(0);
    });

    test('歌单标题里的风格词算弱标签：同标题词有相似度，跨标题为 0', () => {
        const a = track('a', 'A', 'A1');
        const b = track('b', 'B', 'B1');
        const c = track('c', 'C', 'C1');
        const sources: CandidateSource[] = [
            {
                id: 'p:1',
                kind: 'recommend',
                platform: 'test',
                title: '治愈系｜轻音乐',
            },
            {
                id: 'p:2',
                kind: 'recommend',
                platform: 'test',
                title: '治愈系｜钢琴',
            },
            {
                id: 'p:3',
                kind: 'recommend',
                platform: 'test',
                title: '硬核说唱',
            },
        ];
        const index = buildTagIndex(
            [
                candidate(a, {
                    origin: 'recommend',
                    sourceId: 'p:1',
                    sourceIds: ['p:1'],
                }),
                candidate(b, {
                    origin: 'recommend',
                    sourceId: 'p:2',
                    sourceIds: ['p:2'],
                }),
                candidate(c, {
                    origin: 'recommend',
                    sourceId: 'p:3',
                    sourceIds: ['p:3'],
                }),
            ],
            sources,
        );
        expect(tagSimilarity(index, a, b)).toBeGreaterThan(0.2);
        expect(tagSimilarity(index, a, c)).toBe(0);
    });
});

describe('recommend/graph 二跳与歌手共现', () => {
    test('二跳传递：两首没直接共现的歌通过共同邻居获得相似度', () => {
        const a = track('a', 'A', 'X');
        const mid = track('m', 'M', 'Y');
        const b = track('b', 'B', 'Z');
        const graph = buildCoplayGraph({
            sessions: [
                [a, mid],
                [mid, b],
            ],
            playlists: [],
            now,
        });
        expect(graph.similarity(KEY('a'), KEY('b'))).toBe(0);
        expect(graph.secondHop(KEY('a'), KEY('b'))).toBeGreaterThan(0);
    });

    test('常一起被收藏的歌手有共现相似度', () => {
        const a = track('a', 'A', 'ArtistA');
        const b = track('b', 'B', 'ArtistB');
        const graph = buildArtistGraph({
            sessions: [],
            playlists: [[a, b]],
            now,
        });
        expect(graph.similarity('artista', 'artistb')).toBeGreaterThan(0);
        expect(graph.similarity('artista', 'artistc')).toBe(0);
    });
});

describe('recommend/explore 探索位', () => {
    test('每 10 首插 1 首榜单新资源，标注「发现新歌」且过滤已听', () => {
        const seed = track('seed', '七里香', '周杰伦');
        const profile = buildProfile({
            history: [{ ...seed, playedAt: now - 60_000 }],
            favorite: [],
            feedback: [],
            now,
        });
        const sources: CandidateSource[] = [
            {
                id: 's:pop',
                kind: 'recommend',
                platform: 'test',
                tags: ['华语流行'],
            },
            {
                id: 's:top',
                kind: 'topList',
                platform: 'test',
            },
        ];
        const seedCand = candidate(seed, {
            origin: 'recommend',
            sourceId: 's:pop',
            sourceIds: ['s:pop'],
            rank: 20,
        });
        const soft: Candidate[] = [];
        for (let i = 0; i < 45; i++) {
            const item = track(`s${i}`, `情歌${i}`, `歌手${i}`);
            soft.push(
                candidate(item, {
                    origin: 'recommend',
                    sourceId: 's:pop',
                    sourceIds: ['s:pop'],
                    rank: 20,
                }),
            );
        }
        const exploreCands: Candidate[] = [];
        for (let i = 0; i < 12; i++) {
            const item = track(`ex${i}`, `热歌${i}`, `热度歌手${i}`);
            exploreCands.push(
                candidate(item, {
                    origin: 'topList',
                    sourceId: 's:top',
                    sourceIds: ['s:top'],
                    rank: i,
                    occurrences: 3,
                }),
            );
        }
        const ranked = rankCandidates({
            profile,
            graph: buildCoplayGraph({
                sessions: profile.sessions,
                playlists: [],
                now,
            }),
            candidates: [seedCand, ...soft, ...exploreCands],
            sources,
            now,
            limit: 40,
            explore: { rate: 0.1, excludeKeys: new Set([KEY('ex0')]) },
        });
        // console.log('DBG', ranked.length, ranked.slice(0,6).map(r=>r.item.id+':'+r.reason), 'ex', ranked.filter(r=>r.item.id.startsWith('ex')).map(r=>r.item.id+':'+r.reason));console.log('BD', JSON.stringify(ranked.find(r=>r.item.id==='ex1')?.breakdown), 'seedW', Array.from(profile.positive.values()).map(e=>e.weight));
        expect(ranked).toHaveLength(40);
        const exploreIdx = ranked
            .map((rec, idx) => (rec.reason === 'explore' ? idx : -1))
            .filter(idx => idx >= 0);
        expect(exploreIdx).toEqual([3, 13, 23, 33]);
        const exploredIds = ranked
            .filter(rec => rec.reason === 'explore')
            .map(rec => rec.item.id);
        expect(exploredIds).not.toContain('ex0');
        // 探索歌不重复
        expect(new Set(exploredIds).size).toBe(exploredIds.length);
    });

    test('降频到 5% 时每 20 首插 1 首', () => {
        const seed = track('seed', '七里香', '周杰伦');
        const profile = buildProfile({
            history: [{ ...seed, playedAt: now - 60_000 }],
            favorite: [],
            feedback: [],
            now,
        });
        const sources: CandidateSource[] = [
            {
                id: 's:pop',
                kind: 'recommend',
                platform: 'test',
                tags: ['华语流行'],
            },
            { id: 's:top', kind: 'topList', platform: 'test' },
        ];
        const seedCand = candidate(seed, {
            origin: 'recommend',
            sourceId: 's:pop',
            sourceIds: ['s:pop'],
            rank: 20,
        });
        const soft: Candidate[] = [];
        for (let i = 0; i < 45; i++) {
            soft.push(
                candidate(track(`s${i}`, `情歌${i}`, `歌手${i}`), {
                    origin: 'recommend',
                    sourceId: 's:pop',
                    sourceIds: ['s:pop'],
                    rank: 20,
                }),
            );
        }
        const exploreCands: Candidate[] = [];
        for (let i = 0; i < 6; i++) {
            exploreCands.push(
                candidate(track(`ex${i}`, `热歌${i}`, `热度歌手${i}`), {
                    origin: 'topList',
                    sourceId: 's:top',
                    sourceIds: ['s:top'],
                    rank: i,
                    occurrences: 3,
                }),
            );
        }
        const ranked = rankCandidates({
            profile,
            graph: buildCoplayGraph({
                sessions: profile.sessions,
                playlists: [],
                now,
            }),
            candidates: [seedCand, ...soft, ...exploreCands],
            sources,
            now,
            limit: 40,
            explore: { rate: 0.05 },
        });
        const exploreIdx = ranked
            .map((rec, idx) => (rec.reason === 'explore' ? idx : -1))
            .filter(idx => idx >= 0);
        expect(exploreIdx).toEqual([3, 23]);
    });

    test('已跳过的歌不会被当作探索新歌插进来', () => {
        const seed = track('seed', '七里香', '周杰伦');
        const profile = buildProfile({
            history: [{ ...seed, playedAt: now - 60_000 }],
            favorite: [],
            feedback: [
                {
                    key: KEY('ex1'),
                    kind: 'skip',
                    at: now - 60_000,
                    seconds: 10,
                    ratio: 0.05,
                },
            ],
            now,
        });
        const sources: CandidateSource[] = [
            { id: 's:top', kind: 'topList', platform: 'test' },
        ];
        const exploreCands: Candidate[] = [];
        for (let i = 0; i < 12; i++) {
            exploreCands.push(
                candidate(track(`ex${i}`, `Hot ${i}`, `Hot Artist ${i}`), {
                    origin: 'topList',
                    sourceId: 's:top',
                    sourceIds: ['s:top'],
                    rank: i,
                    occurrences: 3,
                }),
            );
        }
        const ranked = rankCandidates({
            profile,
            graph: buildCoplayGraph({
                sessions: profile.sessions,
                playlists: [],
                now,
            }),
            candidates: exploreCands,
            sources,
            now,
            limit: 10,
            explore: { rate: 0.1 },
        });
        const explored = ranked.filter(rec => rec.reason === 'explore');
        expect(explored.length).toBeGreaterThan(0);
        expect(explored.map(rec => rec.item.id)).not.toContain('ex1');
    });
});
