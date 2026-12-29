import { applyRecord, createEmptyStats, normalizeStats } from './data';
import { MAX_STATS_DAYS, STATS_VERSION } from './types';

import type { MusicItem } from '@/types';

function song(id: string, title = `Song ${id}`): MusicItem {
    return {
        platform: 'demo',
        id,
        title,
        artist: 'Artist',
        album: 'Album',
        artwork: 'https://img.example/cover.jpg',
        duration: 200,
    };
}

/** 本地时间构造，避免测试受运行环境时区影响 */
function at(y: number, m: number, d: number, hour = 10, minute = 0): number {
    return new Date(y, m - 1, d, hour, minute).getTime();
}

describe('applyRecord', () => {
    it('首次记录写入逐日桶、目录与合计，且不改入参', () => {
        const base = createEmptyStats();
        const snapshot = JSON.stringify(base);
        const ts = at(2026, 12, 29, 20, 15);
        const next = applyRecord(base, {
            item: song('a'),
            seconds: 42.26,
            at: ts,
        });

        expect(JSON.stringify(base)).toBe(snapshot);
        expect(next.version).toBe(STATS_VERSION);
        expect(next.totals).toEqual({ plays: 1, seconds: 42.3 });
        const day = next.days['2026-12-29']!;
        expect(day.plays).toBe(1);
        expect(day.seconds).toBe(42.3);
        expect(day.hours[20]).toBe(1);
        expect(day.hours.reduce((a, b) => a + b, 0)).toBe(1);
        expect(day.tracks[JSON.stringify(['demo', 'a'])]).toEqual({
            plays: 1,
            seconds: 42.3,
        });
        const track = next.tracks[JSON.stringify(['demo', 'a'])];
        expect(track).toMatchObject({
            title: 'Song a',
            artist: 'Artist',
            album: 'Album',
            artwork: 'https://img.example/cover.jpg',
            plays: 1,
            seconds: 42.3,
            lastAt: ts,
        });
    });

    it('重复播放累加次数与时长，不同小时分别计数', () => {
        let data = createEmptyStats();
        data = applyRecord(data, {
            item: song('a'),
            seconds: 60,
            at: at(2026, 12, 29, 9),
        });
        data = applyRecord(data, {
            item: song('a'),
            seconds: 30.5,
            at: at(2026, 12, 29, 21),
        });
        data = applyRecord(data, {
            item: song('b', 'Other'),
            seconds: 90,
            at: at(2026, 12, 28, 9),
        });

        expect(data.totals).toEqual({ plays: 3, seconds: 180.5 });
        const day = data.days['2026-12-29']!;
        expect(day.plays).toBe(2);
        expect(day.seconds).toBe(90.5);
        expect(day.hours[9]).toBe(1);
        expect(day.hours[21]).toBe(1);
        expect(Object.keys(data.days)).toHaveLength(2);
        const trackA = data.tracks[JSON.stringify(['demo', 'a'])]!;
        expect(trackA.plays).toBe(2);
        expect(trackA.seconds).toBe(90.5);
    });

    it('元信息取最新非空值，空字段不冲掉已有信息', () => {
        let data = applyRecord(createEmptyStats(), {
            item: song('a'),
            seconds: 30,
            at: at(2026, 12, 29),
        });
        const updated: MusicItem = {
            ...song('a', ''),
            artist: '',
            artwork: '',
        };
        data = applyRecord(data, {
            item: updated,
            seconds: 30,
            at: at(2026, 12, 29, 11),
        });
        const track = data.tracks[JSON.stringify(['demo', 'a'])]!;
        expect(track.title).toBe('Song a');
        expect(track.artist).toBe('Artist');
        expect(track.artwork).toBe('https://img.example/cover.jpg');
    });

    it('非法入参原样返回同一引用', () => {
        const base = createEmptyStats();
        expect(
            applyRecord(base, {
                item: { ...song('a'), platform: '' },
                seconds: 30,
                at: at(2026, 12, 29),
            }),
        ).toBe(base);
        expect(
            applyRecord(base, {
                item: song('a'),
                seconds: 0,
                at: at(2026, 12, 29),
            }),
        ).toBe(base);
        expect(
            applyRecord(base, {
                item: song('a'),
                seconds: 30,
                at: Number.NaN,
            }),
        ).toBe(base);
    });

    it('超过保留天数后裁掉最旧日桶并重算合计', () => {
        let data = createEmptyStats();
        const total = MAX_STATS_DAYS + 4;
        for (let i = 0; i < total; i += 1) {
            const ts = at(2026, 1, 1) + i * 24 * 60 * 60 * 1000;
            data = applyRecord(data, {
                item: song(`s${i}`),
                seconds: 10,
                at: ts,
            });
        }
        expect(Object.keys(data.days)).toHaveLength(MAX_STATS_DAYS);
        expect(data.totals).toEqual({
            plays: MAX_STATS_DAYS,
            seconds: MAX_STATS_DAYS * 10,
        });
        // 被裁掉的曲目从目录里一并移除
        expect(data.tracks[JSON.stringify(['demo', 's0'])]).toBeUndefined();
        expect(data.tracks[JSON.stringify(['demo', 's3'])]).toBeUndefined();
        expect(
            data.tracks[JSON.stringify(['demo', `s${total - 1}`])],
        ).toBeDefined();
    });
});

describe('normalizeStats', () => {
    it('版本不符 / 非对象降级为空统计', () => {
        expect(normalizeStats(null)).toEqual(createEmptyStats());
        expect(normalizeStats('nope')).toEqual(createEmptyStats());
        expect(normalizeStats({ version: 999, days: {} })).toEqual(
            createEmptyStats(),
        );
    });

    it('丢弃坏日桶与坏曲目，合计按清洗后的天重算', () => {
        const k1 = JSON.stringify(['demo', 'a']);
        const raw = {
            version: STATS_VERSION,
            totals: { plays: 999, seconds: 999 },
            days: {
                'not-a-date': { plays: 1, seconds: 5, hours: [], tracks: {} },
                '2026-12-29': {
                    plays: 2,
                    seconds: 90,
                    hours: [1, 2],
                    tracks: {
                        [k1]: { plays: 2, seconds: 90 },
                        bad: { plays: -1, seconds: 10 },
                        bad2: 'oops',
                    },
                },
                '2026-12-30': { plays: 0, seconds: 0, hours: [], tracks: {} },
            },
            tracks: {
                [k1]: {
                    platform: 'demo',
                    id: 'a',
                    title: 'T',
                    artist: 'A',
                    album: 'B',
                    artwork: '',
                    plays: 2,
                    seconds: 90,
                    lastAt: 1000,
                },
                mismatch: {
                    platform: 'demo',
                    id: 'x',
                    title: 'X',
                    artist: '',
                    album: '',
                    artwork: '',
                    plays: 1,
                    seconds: 10,
                    lastAt: 1,
                },
            },
        };
        const clean = normalizeStats(raw);
        expect(clean.totals).toEqual({ plays: 2, seconds: 90 });
        expect(Object.keys(clean.days)).toEqual(['2026-12-29']);
        // hours 短数组补零到 24 位
        const day = clean.days['2026-12-29']!;
        expect(day.hours).toHaveLength(24);
        expect(day.hours[1]).toBe(2);
        expect(Object.keys(day.tracks)).toEqual([k1]);
        expect(Object.keys(clean.tracks)).toEqual([k1]);
        expect(clean.tracks[k1]!.title).toBe('T');
    });
});
