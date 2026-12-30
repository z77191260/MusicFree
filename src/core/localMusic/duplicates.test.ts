import { findDuplicateGroups, normalizeDuplicateText } from './duplicates';

import type { MusicItem } from '@/types';

function track(id: string, title: string, artist: string, duration: number): MusicItem {
    return {
        platform: 'local',
        id,
        title,
        artist,
        album: '',
        artwork: '',
        duration,
    };
}

describe('findDuplicateGroups', () => {
    it('同标题同艺术家且时长接近 → 归组', () => {
        const groups = findDuplicateGroups([
            track('1', '晴天', '周杰伦', 269),
            track('2', '晴天', '周杰伦', 270.5),
            track('3', '七里香', '周杰伦', 300),
        ]);
        expect(groups).toHaveLength(1);
        expect(groups[0]?.items.map(item => item.id)).toEqual(['1', '2']);
    });

    it('时长差超过容差不再归组', () => {
        const groups = findDuplicateGroups([
            track('1', '晴天', '周杰伦', 269),
            track('2', '晴天', '周杰伦', 285),
        ]);
        expect(groups).toHaveLength(0);
    });

    it('标题大小写 / 多余空白归一', () => {
        const groups = findDuplicateGroups([
            track('1', 'Hello  World', 'Adele', 295),
            track('2', 'hello world', 'ADELE', 296),
        ]);
        expect(groups[0]?.items).toHaveLength(2);
        expect(normalizeDuplicateText('  A   B ')).toBe('a b');
    });

    it('时长未知只与同样未知的归并', () => {
        const groups = findDuplicateGroups([
            track('1', 'Track', 'X', 0),
            track('2', 'Track', 'X', 0),
            track('3', 'Track', 'X', 200),
        ]);
        expect(groups).toHaveLength(1);
        expect(groups[0]?.items.map(item => item.id)).toEqual(['1', '2']);
    });
});
