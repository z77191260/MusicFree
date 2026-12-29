import { applyRecord, createEmptyStats } from './data';
import { buildReport } from './report';

import type { PlayStatsData } from './types';
import type { MusicItem } from '@/types';

interface Seed {
    day: [number, number, number];
    hour: number;
    id: string;
    title: string;
    artist: string;
    seconds: number;
}

function at(y: number, m: number, d: number, hour = 10, minute = 0): number {
    return new Date(y, m - 1, d, hour, minute).getTime();
}

function song(id: string, title: string, artist: string): MusicItem {
    return {
        platform: 'demo',
        id,
        title,
        artist,
        album: '',
        artwork: '',
        duration: 240,
    };
}

function seedData(seeds: Seed[]): PlayStatsData {
    let data = createEmptyStats();
    for (const seed of seeds) {
        const ts = at(seed.day[0], seed.day[1], seed.day[2], seed.hour);
        data = applyRecord(data, {
            item: song(seed.id, seed.title, seed.artist),
            seconds: seed.seconds,
            at: ts,
        });
    }
    return data;
}

const NOW = at(2026, 12, 29, 15);

const SEEDS: Seed[] = [
    {
        day: [2026, 12, 28],
        hour: 10,
        id: 'a',
        title: 'A',
        artist: 'Alice',
        seconds: 60,
    },
    {
        day: [2026, 12, 28],
        hour: 20,
        id: 'a',
        title: 'A',
        artist: 'Alice',
        seconds: 100,
    },
    {
        day: [2026, 12, 28],
        hour: 20,
        id: 'a',
        title: 'A',
        artist: 'Alice',
        seconds: 20,
    },
    {
        day: [2026, 12, 29],
        hour: 9,
        id: 'b',
        title: 'B',
        artist: 'Bob',
        seconds: 30,
    },
    {
        day: [2026, 12, 5],
        hour: 8,
        id: 'c',
        title: 'C',
        artist: 'Alice',
        seconds: 50,
    },
    {
        day: [2026, 11, 30],
        hour: 22,
        id: 'd',
        title: 'D',
        artist: 'Cara',
        seconds: 70,
    },
];

describe('buildReport', () => {
    const data = seedData(SEEDS);

    it('本周（周一起）：只统计本周数据，按播放次数排序并给出连续天数', () => {
        const report = buildReport(data, 'week', NOW);
        expect(report.from).toBe('2026-12-28');
        expect(report.to).toBe('2026-12-29');
        expect(report.totalPlays).toBe(4);
        expect(report.totalSeconds).toBe(210);
        expect(report.activeDays).toBe(2);
        expect(report.streakDays).toBe(2);
        expect(report.topHour).toBe(20);
        expect(report.topTracks.map(t => [t.id, t.plays, t.seconds])).toEqual([
            ['a', 3, 180],
            ['b', 1, 30],
        ]);
        expect(report.topArtists).toEqual([
            { name: 'Alice', plays: 3, seconds: 180 },
            { name: 'Bob', plays: 1, seconds: 30 },
        ]);
        expect(report.daily).toEqual([
            { date: '2026-12-28', plays: 3, seconds: 180 },
            { date: '2026-12-29', plays: 1, seconds: 30 },
        ]);
    });

    it('本月：覆盖 1 号至今，趋势补齐零值天', () => {
        const report = buildReport(data, 'month', NOW);
        expect(report.from).toBe('2026-12-01');
        expect(report.totalPlays).toBe(5);
        expect(report.totalSeconds).toBe(260);
        expect(report.activeDays).toBe(3);
        expect(report.topTracks[0]).toMatchObject({ id: 'a', plays: 3 });
        expect(report.topArtists.map(a => a.name)).toEqual(['Alice', 'Bob']);
        expect(report.daily).toHaveLength(29);
        expect(report.daily[0]).toEqual({
            date: '2026-12-01',
            plays: 0,
            seconds: 0,
        });
        expect(report.daily[4]).toEqual({
            date: '2026-12-05',
            plays: 1,
            seconds: 50,
        });
        expect(report.daily[28]).toEqual({
            date: '2026-12-29',
            plays: 1,
            seconds: 30,
        });
    });

    it('全部：覆盖所有保留日；趋势图默认只取最近 30 天', () => {
        const report = buildReport(data, 'all', NOW);
        expect(report.from).toBe('2026-11-30');
        expect(report.totalPlays).toBe(6);
        expect(report.totalSeconds).toBe(330);
        expect(report.activeDays).toBe(4);
        // 同为一首时按收听时长排：Cara(70s) 在 Bob(30s) 前
        expect(report.topArtists.map(a => a.name)).toEqual([
            'Alice',
            'Cara',
            'Bob',
        ]);
        expect(report.daily).toHaveLength(30);
        expect(report.daily[0]!.date).toBe('2026-11-30');
        expect(report.daily[29]!.date).toBe('2026-12-29');
        expect(report.topHour).toBe(20);
    });

    it('支持限制条数与趋势天数', () => {
        const report = buildReport(data, 'all', NOW, {
            topTracks: 1,
            topArtists: 1,
            allSeriesDays: 7,
        });
        expect(report.topTracks).toHaveLength(1);
        expect(report.topTracks[0]!.id).toBe('a');
        expect(report.topArtists).toHaveLength(1);
        expect(report.daily).toHaveLength(7);
        expect(report.daily[6]!.date).toBe('2026-12-29');
    });

    it('空数据：全部为 0，无最常时段，本周趋势仍给出 7 天骨架', () => {
        const report = buildReport(createEmptyStats(), 'week', NOW);
        expect(report).toMatchObject({
            from: '2026-12-28',
            to: '2026-12-29',
            totalPlays: 0,
            totalSeconds: 0,
            activeDays: 0,
            streakDays: 0,
            topHour: null,
            topTracks: [],
            topArtists: [],
        });
        expect(report.daily).toEqual([
            { date: '2026-12-28', plays: 0, seconds: 0 },
            { date: '2026-12-29', plays: 0, seconds: 0 },
        ]);
    });

    it('连续天数：今天没听则从昨天往前数；时钟回拨写入的未来日期被忽略', () => {
        const future = applyRecord(data, {
            item: song('z', 'Future', 'Zed'),
            seconds: 30,
            at: at(2026, 12, 30, 9),
        });
        const report = buildReport(future, 'week', NOW);
        expect(report.totalPlays).toBe(4);

        const yesterdayOnly = seedData([
            {
                day: [2026, 12, 27],
                hour: 10,
                id: 'a',
                title: 'A',
                artist: 'Alice',
                seconds: 30,
            },
            {
                day: [2026, 12, 28],
                hour: 10,
                id: 'a',
                title: 'A',
                artist: 'Alice',
                seconds: 30,
            },
        ]);
        expect(buildReport(yesterdayOnly, 'all', NOW).streakDays).toBe(2);
    });
});
