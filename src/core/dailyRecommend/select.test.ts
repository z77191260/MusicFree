import {
    localDateKey,
    msUntilNextLocalMidnight,
    selectDailyItems,
} from './select';

import type { MusicItem } from '@/types';

const song = (id: string, platform = 'test'): MusicItem =>
    ({ platform, id, title: `Song ${id}` } as MusicItem);

describe('每日推荐日期', () => {
    it('按本地日期生成 YYYY-MM-DD', () => {
        expect(localDateKey(new Date(2026, 11, 25, 23, 59, 59).getTime())).toBe(
            '2026-12-25',
        );
        expect(localDateKey(new Date(2026, 11, 26, 0, 0, 0).getTime())).toBe(
            '2026-12-26',
        );
    });

    it('距下一个本地零点至少 1 秒', () => {
        const at = new Date(2026, 11, 25, 23, 59, 50).getTime();
        expect(msUntilNextLocalMidnight(at)).toBe(10_000);
        const exact = new Date(2026, 11, 25, 0, 0, 0).getTime();
        expect(msUntilNextLocalMidnight(exact)).toBe(24 * 60 * 60 * 1000);
    });
});

describe('selectDailyItems', () => {
    const pool = Array.from({ length: 40 }, (_, i) => song(`s${i}`));

    it('同一天结果稳定且去重，跨天顺序会变化', () => {
        const a = selectDailyItems(pool, '2026-12-25', 30);
        const b = selectDailyItems([...pool, song('s0')], '2026-12-25', 30);
        const c = selectDailyItems(pool, '2026-12-26', 30);

        expect(a).toHaveLength(30);
        expect(new Set(a.map(i => i.id)).size).toBe(30);
        expect(b.map(i => i.id)).toEqual(a.map(i => i.id));
        expect(c.map(i => i.id)).not.toEqual(a.map(i => i.id));
    });

    it('不足 30 首时全取，非法条目剔除', () => {
        const result = selectDailyItems(
            [song('a'), { id: 'bad' } as unknown as MusicItem, song('b')],
            '2026-12-25',
            30,
        );
        expect(result.map(i => i.id).sort()).toEqual(['a', 'b']);
    });
});
