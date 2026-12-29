import { mergeCandidates } from './candidates';
import { dedupeAcrossPlatforms } from './dedupe';

import type { Candidate } from './types';
import type { MusicItem } from '@/types';

function song(
    platform: string,
    id: string,
    title: string,
    artist: string,
): MusicItem {
    return {
        platform,
        id,
        title,
        artist,
        album: '',
        artwork: '',
        duration: 200,
    };
}

function candidate(
    item: MusicItem,
    extra: Partial<Candidate> = {},
): Candidate {
    return { item, origin: 'topList', occurrences: 1, ...extra };
}

describe('recommend/跨平台同曲去重', () => {
    test('不同平台同一首歌（歌名+歌手相同）只保留一条，来源与热度并入保留项', () => {
        const qq = candidate(
            song('qq', 'qq-1', '夜曲', '周杰伦'),
            { group: 'QQ音乐', sourceId: 'qq:top:1', sourceIds: ['qq:top:1'] },
        );
        const wy = candidate(
            song('wy', 'wy-9', '夜曲', '周杰伦'),
            { group: '网易云', sourceId: 'wy:top:9', sourceIds: ['wy:top:9'], occurrences: 2 },
        );
        const other = candidate(song('wy', 'wy-10', '晴天', '周杰伦'), {
            group: '网易云',
        });
        // wy 副本出现在两个来源里，按出现次数优先保留
        const merged = mergeCandidates([[qq, other], [wy, wy]]);
        expect(
            merged.filter(
                c => c.item.title === '夜曲' && c.item.artist === '周杰伦',
            ),
        ).toHaveLength(1);
        const kept = merged.find(c => c.item.title === '夜曲');
        // 出现次数更多的分平台版本胜出，另一个平台的来源 id 并入
        expect(kept?.item.platform).toBe('wy');
        expect(kept?.occurrences).toBe(3);
        expect(kept?.sourceIds).toEqual(
            expect.arrayContaining(['qq:top:1', 'wy:top:9']),
        );
        // 不同歌名的曲目不受影响
        expect(merged.some(c => c.item.title === '晴天')).toBe(true);
    });

    test('用户自己的收藏 / 历史条目优先于插件推荐条目保留', () => {
        const fav = candidate(song('qq', 'qq-1', '夜曲', '周杰伦'), {
            origin: 'favorite',
            occurrences: 1,
        });
        const fromTop = candidate(song('wy', 'wy-9', '夜曲', '周杰伦'), {
            origin: 'topList',
            occurrences: 5,
            group: '网易云',
        });
        const kept = mergeCandidates([[fromTop, fav]]);
        expect(kept).toHaveLength(1);
        expect(kept[0]?.item.platform).toBe('qq');
        expect(kept[0]?.origin).toBe('favorite');
        expect(kept[0]?.occurrences).toBe(2);
    });

    test('歌名或歌手不同、或信息缺失时不误合并', () => {
        const list = [
            candidate(song('a', '1', '夜曲', '周杰伦')),
            candidate(song('b', '2', '夜曲', '周杰伦 / 某歌手')),
            candidate(song('c', '3', '夜曲 (Live)', '周杰伦')),
            candidate(song('d', '4', '夜曲', '')),
            candidate(song('e', '5', '夜曲', '')),
        ];
        const out = dedupeAcrossPlatforms(list);
        // 不同歌手 / 不同标题各算一首；歌手缺失的条目不参与合并
        expect(out).toHaveLength(5);
    });

    test('同平台同曲仍按 mediaKey 合并，跨平台同曲再合并一次', () => {
        const a = song('qq', 'qq-1', '夜曲', '周杰伦');
        const b = song('qq', 'qq-1', '夜曲', '周杰伦');
        const c = song('wy', 'wy-9', '夜曲', '周杰伦');
        const merged = mergeCandidates([[candidate(a)], [candidate(b)], [candidate(c)]]);
        expect(merged).toHaveLength(1);
        expect(merged[0]?.occurrences).toBe(3);
    });
});
