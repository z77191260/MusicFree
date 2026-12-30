/**
 * 自动分类 / 智能歌单纯函数单测：规则校验与规整、匹配条件、候选池拼装、各分类与自定义规则出列表
 */
import { mediaKey } from '@/utils/media';

import {
    buildCandidates,
    buildSmartListItems,
    customSelectionOf,
    DEFAULT_SMART_LIST_SETTINGS,
    filterCandidatesByRule,
    isSmartListRule,
    matchesRule,
    normalizeSmartListRule,
    SMART_LIST_CATEGORIES,
    statToItem,
} from '.';

import type { SmartListCandidate, SmartListRule, SmartListSources } from '.';
import type { LocalLibraryEntry } from '@/core/localMusic';
import type { TrackStat } from '@/core/playStats';
import type { RatingMap } from '@/core/ratings';
import type { MusicItem } from '@/types';

function item(overrides: Partial<MusicItem> & { id: string }): MusicItem {
    return {
        platform: '本地',
        title: overrides.id,
        artist: '',
        album: '',
        artwork: '',
        duration: 180,
        ...overrides,
    };
}

function stat(itemValue: MusicItem, plays: number, seconds = 0): TrackStat {
    return {
        key: mediaKey(itemValue),
        platform: itemValue.platform,
        id: itemValue.id,
        title: itemValue.title,
        artist: itemValue.artist,
        album: itemValue.album,
        artwork: itemValue.artwork,
        plays,
        seconds,
        lastAt: 1000,
    };
}

function candidate(
    overrides: Partial<SmartListCandidate> & { item: MusicItem },
): SmartListCandidate {
    return {
        rating: 0,
        plays: 0,
        genre: '',
        year: 0,
        addedAt: 0,
        ...overrides,
    };
}

const NOW = 1_700_000_000_000;
const DAY = 86_400_000;

describe('isSmartListRule / normalizeSmartListRule', () => {
    it('合法规则通过校验，非法字段值域外则拒绝', () => {
        expect(isSmartListRule({ id: 'a', name: '摇滚' })).toBe(true);
        expect(
            isSmartListRule({
                id: 'a',
                name: '摇滚',
                ratingMin: 2,
                ratingMax: 5,
                playsMin: 3,
                yearMin: 1990,
                yearMax: 2020,
                genre: 'Rock',
                keyword: 'live',
                minDuration: 60,
                maxDuration: 3600,
                addedWithinDays: 30,
                limit: 50,
            }),
        ).toBe(true);
        expect(isSmartListRule({ id: '', name: 'x' })).toBe(false);
        expect(isSmartListRule({ id: 'a', name: '  ' })).toBe(false);
        expect(isSmartListRule({ id: 'a', name: 'x', ratingMin: 6 })).toBe(false);
        expect(isSmartListRule({ id: 'a', name: 'x', limit: 0 })).toBe(false);
        expect(
            isSmartListRule({ id: 'a', name: 'x', addedWithinDays: 0 }),
        ).toBe(false);
        expect(isSmartListRule(null)).toBe(false);
    });

    it('规整：夹值域、去空白、丢弃空筛选，无名称返回 null', () => {
        const normalized = normalizeSmartListRule({
            id: ' r1 ',
            name: '  夜间  ',
            ratingMin: 0,
            ratingMax: 9,
            playsMin: 2.6,
            genre: '  jazz ',
            keyword: '  ',
            minDuration: 10,
            limit: 9999,
        });
        expect(normalized).toEqual({
            id: 'r1',
            name: '夜间',
            ratingMin: 1,
            ratingMax: 5,
            playsMin: 3,
            genre: 'jazz',
            minDuration: 10,
            limit: 500,
        });
        expect(normalizeSmartListRule({ id: 'r1', name: '   ' })).toBeNull();
        expect(normalizeSmartListRule({ id: ' ', name: 'x' })).toBeNull();
    });
});

describe('matchesRule', () => {
    const base = candidate({
        item: item({
            id: 't1',
            title: 'Midnight City',
            artist: 'M83',
            album: 'Hurry Up',
            duration: 240,
        }),
        rating: 4,
        plays: 10,
        genre: 'Electronic; Synthpop',
        year: 2011,
        addedAt: NOW - 2 * DAY,
    });

    it('无筛选条件命中任何候选', () => {
        expect(matchesRule(base, { id: 'r', name: '空' }, NOW)).toBe(true);
    });

    it('评分区间：未评分不入围，端点包含', () => {
        const rule: SmartListRule = { id: 'r', name: 'x', ratingMin: 4, ratingMax: 5 };
        expect(matchesRule(base, rule, NOW)).toBe(true);
        expect(
            matchesRule({ ...base, rating: 3 }, rule, NOW),
        ).toBe(false);
        expect(
            matchesRule({ ...base, rating: 0 }, rule, NOW),
        ).toBe(false);
        expect(
            matchesRule({ ...base, rating: 5 }, rule, NOW),
        ).toBe(true);
    });

    it('播放次数 / 年份 / 流派 / 关键字 / 时长 / 添加时间', () => {
        expect(
            matchesRule(base, { id: 'r', name: 'x', playsMin: 10 }, NOW),
        ).toBe(true);
        expect(
            matchesRule(base, { id: 'r', name: 'x', playsMin: 11 }, NOW),
        ).toBe(false);
        expect(
            matchesRule(base, { id: 'r', name: 'x', yearMin: 2011, yearMax: 2011 }, NOW),
        ).toBe(true);
        expect(
            matchesRule(base, { id: 'r', name: 'x', yearMin: 2012 }, NOW),
        ).toBe(false);
        expect(
            matchesRule(
                { ...base, year: 0 },
                { id: 'r', name: 'x', yearMin: 2000 },
                NOW,
            ),
        ).toBe(false);
        expect(
            matchesRule(base, { id: 'r', name: 'x', genre: 'synth' }, NOW),
        ).toBe(true);
        expect(
            matchesRule(base, { id: 'r', name: 'x', genre: 'rock' }, NOW),
        ).toBe(false);
        expect(
            matchesRule(base, { id: 'r', name: 'x', keyword: 'm83' }, NOW),
        ).toBe(true);
        expect(
            matchesRule(base, { id: 'r', name: 'x', keyword: 'hurry' }, NOW),
        ).toBe(true);
        expect(
            matchesRule(base, { id: 'r', name: 'x', keyword: 'nothing' }, NOW),
        ).toBe(false);
        expect(
            matchesRule(
                base,
                { id: 'r', name: 'x', minDuration: 240, maxDuration: 300 },
                NOW,
            ),
        ).toBe(true);
        expect(
            matchesRule(
                { ...base, item: item({ id: 'z', duration: 0 }) },
                { id: 'r', name: 'x', maxDuration: 300 },
                NOW,
            ),
        ).toBe(false);
        expect(
            matchesRule(
                base,
                { id: 'r', name: 'x', addedWithinDays: 3 },
                NOW,
            ),
        ).toBe(true);
        expect(
            matchesRule(
                base,
                { id: 'r', name: 'x', addedWithinDays: 1 },
                NOW,
            ),
        ).toBe(false);
        expect(
            matchesRule(
                { ...base, addedAt: 0 },
                { id: 'r', name: 'x', addedWithinDays: 30 },
                NOW,
            ),
        ).toBe(false);
    });
});

describe('buildCandidates', () => {
    it('本地条目为主并回填评分 / 播放次数，补上仅评分 / 仅统计的曲目并去重', () => {
        const local = item({ id: 'l1', title: 'Local' });
        const ratedOnly = item({ id: 'r1', title: 'Rated' });
        const playedOnly = item({ id: 'p1', title: 'Played' });
        const entries: LocalLibraryEntry[] = [
            {
                item: local,
                meta: {
                    mtimeMs: 1,
                    sizeBytes: 1,
                    addedAt: 500,
                    hasCoverArt: false,
                    albumArtist: '',
                    folderPath: '/music',
                    genre: 'Rock',
                    year: 2001,
                },
            },
        ];
        const ratings: RatingMap = {
            [mediaKey(local)]: { rating: 5, item: local, at: 1 },
            [mediaKey(ratedOnly)]: { rating: 2, item: ratedOnly, at: 2 },
        };
        const stats: Record<string, TrackStat> = {
            [mediaKey(local)]: stat(local, 7),
            [mediaKey(playedOnly)]: stat(playedOnly, 3, 60),
        };
        const playedStat = stat(playedOnly, 3, 60);
        const result = buildCandidates(entries, ratings, stats);
        expect(result).toHaveLength(3);
        expect(result[0]).toMatchObject({
            item: local,
            rating: 5,
            plays: 7,
            genre: 'Rock',
            year: 2001,
            addedAt: 500,
        });
        expect(result[1]).toMatchObject({
            item: ratedOnly,
            rating: 2,
            plays: 0,
            genre: '',
            year: 0,
        });
        expect(result[2]).toMatchObject({
            item: statToItem(playedStat),
            rating: 0,
            plays: 3,
        });
        expect(result[2]?.item).toEqual(statToItem(playedStat));
    });
});

describe('buildSmartListItems', () => {
    const settings = DEFAULT_SMART_LIST_SETTINGS;
    const a = item({ id: 'a', title: 'Alpha', duration: 700 });
    const b = item({ id: 'b', title: 'Beta', duration: 100 });
    const c = item({ id: 'c', title: 'Coda', duration: 900 });
    const stats: Record<string, TrackStat> = {
        [mediaKey(a)]: stat(a, 5, 300),
        [mediaKey(b)]: stat(b, 9, 200),
        [mediaKey(c)]: stat(c, 1, 100),
    };
    const ratings: RatingMap = {
        [mediaKey(a)]: { rating: 2, item: a, at: 10 },
        [mediaKey(b)]: { rating: 5, item: b, at: 20 },
        [mediaKey(c)]: { rating: 1, item: c, at: 30 },
    };
    const sources: SmartListSources = {
        candidates: [
            candidate({ item: a, rating: 2, plays: 5, addedAt: 100 }),
            candidate({ item: b, rating: 5, plays: 9, addedAt: 300 }),
            candidate({ item: c, rating: 1, plays: 1, addedAt: 200 }),
        ],
        stats,
        ratings,
        history: [a, b, c],
        bookmarks: [b, c],
        cueTracks: [c],
    };

    it('内置分类清单包含低评分与长曲目', () => {
        expect(SMART_LIST_CATEGORIES).toContain('lowRated');
        expect(SMART_LIST_CATEGORIES).toContain('longTracks');
    });

    it('最近添加按发现时间倒序并受上限截断', () => {
        expect(
            buildSmartListItems('recentAdded', sources, [], settings, NOW).map(
                i => i.id,
            ),
        ).toEqual(['b', 'c', 'a']);
        expect(
            buildSmartListItems(
                'recentAdded',
                sources,
                [],
                { ...settings, maxItems: 2 },
                NOW,
            ).map(i => i.id),
        ).toEqual(['b', 'c']);
    });

    it('最常播放 / 最高评分按对应指标排序', () => {
        expect(
            buildSmartListItems('mostPlayed', sources, [], settings, NOW).map(
                i => i.id,
            ),
        ).toEqual(['b', 'a', 'c']);
        expect(
            buildSmartListItems('topRated', sources, [], settings, NOW).map(
                i => i.id,
            ),
        ).toEqual(['b', 'a', 'c']);
    });

    it('低评分按阈值过滤并按星级从低到高', () => {
        expect(
            buildSmartListItems(
                'lowRated',
                sources,
                [],
                { ...settings, lowRatingThreshold: 2 },
                NOW,
            ).map(i => i.id),
        ).toEqual(['c', 'a']);
        expect(
            buildSmartListItems(
                'lowRated',
                sources,
                [],
                { ...settings, lowRatingThreshold: 1 },
                NOW,
            ).map(i => i.id),
        ).toEqual(['c']);
    });

    it('长曲目按阈值过滤并按时长从长到短', () => {
        expect(
            buildSmartListItems(
                'longTracks',
                sources,
                [],
                { ...settings, longTrackSeconds: 600 },
                NOW,
            ).map(i => i.id),
        ).toEqual(['c', 'a']);
        expect(
            buildSmartListItems(
                'longTracks',
                sources,
                [],
                { ...settings, longTrackSeconds: 1200 },
                NOW,
            ),
        ).toEqual([]);
    });

    it('最近播放 / 书签 / CUE 沿用数据源顺序并截断', () => {
        expect(
            buildSmartListItems('recentPlayed', sources, [], settings, NOW),
        ).toEqual([a, b, c]);
        expect(
            buildSmartListItems('bookmarks', sources, [], settings, NOW),
        ).toEqual([b, c]);
        expect(
            buildSmartListItems('cue', sources, [], settings, NOW),
        ).toEqual([c]);
        expect(
            buildSmartListItems(
                'recentPlayed',
                sources,
                [],
                { ...settings, maxItems: 1 },
                NOW,
            ),
        ).toEqual([a]);
    });

    it('自定义规则：命中过滤、规则上限优先于全局上限、缺失规则返回空', () => {
        const rule: SmartListRule = {
            id: 'r1',
            name: '低分',
            ratingMax: 2,
            limit: 1,
        };
        const rules = [rule];
        // 先按评分高→低命中（a=2 分在 c=1 分前），再受规则上限截断
        expect(
            buildSmartListItems(
                customSelectionOf('r1'),
                sources,
                rules,
                settings,
                NOW,
            ).map(i => i.id),
        ).toEqual(['a']);
        expect(
            buildSmartListItems(
                customSelectionOf('r1'),
                sources,
                [{ id: 'r1', name: '一星', ratingMax: 1 }],
                settings,
                NOW,
            ).map(i => i.id),
        ).toEqual(['c']);
        expect(
            buildSmartListItems(
                customSelectionOf('missing'),
                sources,
                rules,
                settings,
                NOW,
            ),
        ).toEqual([]);
    });

    it('filterCandidatesByRule 按评分高→低、播放多→少、标题自然序排列', () => {
        const result = filterCandidatesByRule(
            sources.candidates,
            { id: 'r', name: 'all' },
            NOW,
            10,
        );
        expect(result.map(i => i.id)).toEqual(['b', 'a', 'c']);
        const capped = filterCandidatesByRule(
            sources.candidates,
            { id: 'r', name: 'all', limit: 2 },
            NOW,
            10,
        );
        expect(capped.map(i => i.id)).toEqual(['b', 'a']);
    });
});
