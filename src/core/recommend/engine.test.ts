import { generateRankings, rankCandidates } from './engine';
import { buildCoplayGraph } from './graph';
import { buildProfile, resolveSkipState, splitSessions } from './profile';
import {
    buildIdf,
    contentSimilarity,
    itemTokens,
    tfidfVector,
    tokenize,
} from './text';

import type { Candidate, FeedbackEvent } from './types';
import type { MusicItem } from '@/types';

const now = 1_800_000_000_000;

function track(
    id: string,
    title: string,
    artist: string,
    album = 'Album',
    platform = 'test',
): MusicItem {
    return { platform, id, title, artist, album, artwork: '', duration: 200 };
}

function candidate(item: MusicItem, extra: Partial<Candidate> = {}): Candidate {
    return { item, origin: 'topList', occurrences: 1, ...extra };
}

describe('recommend/text', () => {
    test('中文 bigram 与英文词切分', () => {
        const tokens = tokenize('七里香 - 周杰伦 Jay Chou (Live)');
        expect(tokens).toContain('七里');
        expect(tokens).toContain('里香');
        expect(tokens).toContain('周杰');
        expect(tokens).toContain('jay');
        expect(tokens).toContain('chou');
        expect(tokens).not.toContain('live');
    });

    test('同歌手同曲风内容相似度高，陌生曲低', () => {
        const a = track('1', '晴天', '周杰伦', '叶惠美');
        const b = track('2', '七里香', '周杰伦', '七里香');
        const c = track(
            '3',
            'Bohemian Rhapsody',
            'Queen',
            'A Night at the Opera',
        );
        const idf = buildIdf([itemTokens(a), itemTokens(b), itemTokens(c)]);
        const simAB = contentSimilarity(
            tfidfVector(itemTokens(a), idf),
            tfidfVector(itemTokens(b), idf),
            a,
            b,
        );
        const simAC = contentSimilarity(
            tfidfVector(itemTokens(a), idf),
            tfidfVector(itemTokens(c), idf),
            a,
            c,
        );
        expect(simAB).toBeGreaterThan(simAC);
        expect(simAB).toBeGreaterThan(0.3);
    });
});

describe('recommend/profile', () => {
    test('按时间间隙切分听歌会话', () => {
        const history = [
            { ...track('1', 'A', 'X'), playedAt: now - 6 * 60_000 },
            { ...track('2', 'B', 'X'), playedAt: now - 5 * 60_000 },
            { ...track('3', 'C', 'Y'), playedAt: now - 3 * 3600_000 },
        ];
        const sessions = splitSessions(history, now);
        expect(sessions).toHaveLength(2);
        expect(sessions[0]?.length ?? 0).toBe(2);
    });

    test('跳过事件在后续完整播放后撤销', () => {
        const a = track('1', 'A', 'X');
        const events: FeedbackEvent[] = [
            { key: '["test","1"]', kind: 'skip', at: now - 60_000, seconds: 4 },
            {
                key: '["test","1"]',
                kind: 'play',
                at: now - 10_000,
                seconds: 180,
            },
        ];
        expect(resolveSkipState(events, now).skipCounts.size).toBe(0);
        const profile = buildProfile({
            history: [a],
            favorite: [],
            feedback: events,
            now,
        });
        expect(profile.skipCounts.size).toBe(0);
    });

    test('近期跳过同一首歌记为负反馈', () => {
        const events: FeedbackEvent[] = [
            { key: '["test","1"]', kind: 'skip', at: now - 60_000, seconds: 5 },
        ];
        expect(
            resolveSkipState(events, now).skipCounts.get('["test","1"]'),
        ).toBe(1);
    });
});

describe('recommend/graph', () => {
    test('同会话连续播放建立共现，且相似度不超过 1', () => {
        const a = track('1', 'A', 'X');
        const b = track('2', 'B', 'X');
        const c = track('3', 'C', 'Y');
        const graph = buildCoplayGraph({
            sessions: [[a, b, c]],
            playlists: [],
            now,
        });
        const ka = '["test","1"]';
        const kb = '["test","2"]';
        expect(graph.similarity(ka, kb)).toBeGreaterThan(0);
        expect(graph.similarity(ka, '["test","9"]')).toBe(0);
        expect(graph.neighbors(ka).length).toBeGreaterThan(0);
    });
});

describe('recommend/engine', () => {
    test('冷启动时按来源热度推荐，不抛错', () => {
        const a = track('1', 'A', 'X');
        const b = track('2', 'B', 'Y');
        const profile = buildProfile({
            history: [],
            favorite: [],
            feedback: [],
            now,
        });
        const ranked = generateRankings({
            profile,
            candidates: [
                candidate(a, { origin: 'topList', occurrences: 3 }),
                candidate(b, { origin: 'recommend', occurrences: 1 }),
            ],
            playlists: [],
            now,
        });
        expect(ranked).toHaveLength(2);
        expect(ranked[0]?.reason).toBe('hot');
        expect(ranked[0]?.item.id).toBe('1');
    });

    test('ItemCF 共现把「一起听过」的歌排在陌生歌之前', () => {
        const seed = track('s', '七里香', '周杰伦');
        const coplay = track('c', '晴天', '周杰伦');
        const stranger = track('x', 'Bohemian Rhapsody', 'Queen');
        const profile = buildProfile({
            history: [{ ...seed, playedAt: now - 60_000 }],
            favorite: [],
            feedback: [],
            now,
        });
        const ranked = generateRankings({
            profile,
            candidates: [
                candidate(coplay, { origin: 'topList', occurrences: 1 }),
                candidate(stranger, { origin: 'topList', occurrences: 4 }),
            ],
            playlists: [[seed, coplay]],
            now,
        });
        expect(ranked[0]?.item.id).toBe('c');
    });

    test('跳过过的曲目被降权或排除', () => {
        const seed = track('s', 'A', 'X');
        const skipped = track('k', 'B', 'X');
        const clean = track('c', 'C', 'X');
        const profile = buildProfile({
            history: [{ ...seed, playedAt: now - 60_000 }],
            favorite: [],
            feedback: [
                {
                    key: '["test","k"]',
                    kind: 'skip',
                    at: now - 30_000,
                    seconds: 3,
                },
            ],
            now,
        });
        const ranked = rankCandidates({
            profile,
            graph: buildCoplayGraph({
                sessions: [[seed, clean]],
                playlists: [],
                now,
            }),
            candidates: [candidate(skipped), candidate(clean)],
            now,
        });
        const cleanScore = ranked.find(r => r.item.id === 'c')?.score ?? -1;
        const skipScore = ranked.find(r => r.item.id === 'k')?.score ?? -1;
        expect(cleanScore).toBeGreaterThan(skipScore);
    });

    test('收藏权重最高、自建歌单纳入画像、歌单曲目不再重复推', () => {
        const fav = track('f', '晴天', '周杰伦');
        const pl = track('p', '稻香', '周杰伦');
        const fresh = track('n', '夜曲', '周杰伦');
        const profile = buildProfile({
            history: [],
            favorite: [fav],
            playlists: [[pl]],
            feedback: [],
            now,
        });
        expect(profile.positive.get('["test","f"]')?.weight).toBe(5);
        expect(profile.positive.get('["test","p"]')?.weight).toBe(1.5);
        const ranked = generateRankings({
            profile,
            candidates: [candidate(fav), candidate(pl), candidate(fresh)],
            playlists: [[pl]],
            now,
            limit: 1,
        });
        // 收藏与自建歌单里的歌视为「已拥有」，不重复推荐给自己
        expect(ranked.map(r => r.item.id)).toEqual(['n']);
    });

    test('无个人信号命中的候选标为热度补位而非伪造共现理由', () => {
        const seed = track('s', '七里香', '周杰伦', '七里香');
        const stranger = track('x', 'Bohemian Rhapsody', 'Queen', 'A Night at the Opera');
        const profile = buildProfile({
            history: [{ ...seed, playedAt: now - 60_000 }],
            favorite: [],
            feedback: [],
            now,
        });
        const ranked = generateRankings({
            profile,
            candidates: [candidate(stranger, { occurrences: 2 })],
            playlists: [],
            now,
        });
        expect(ranked[0]?.reason).toBe('hot');
    });

    test('同歌手结果不超过 2 首（MMR 多样性）', () => {
        const seed = track('s', 'A', 'Seed');
        const profile = buildProfile({
            history: [{ ...seed, playedAt: now - 60_000 }],
            favorite: [],
            feedback: [],
            now,
        });
        const sameArtist = Array.from({ length: 6 }, (_, i) =>
            track(`same${i}`, `Song ${i}`, 'SameArtist'),
        );
        const ranked = generateRankings({
            profile,
            candidates: sameArtist.map(item => candidate(item)),
            playlists: [],
            now,
            limit: 6,
        });
        expect(
            ranked.filter(r => r.item.artist === 'SameArtist').length,
        ).toBeLessThanOrEqual(2);
    });
});
