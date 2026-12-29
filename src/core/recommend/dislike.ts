import { normField } from './text';

import type { MusicItem } from '@/types';

/** 用于判断「不喜欢」的条目：完整曲目或只带身份字段的引用 */
export type DislikeTarget = Pick<MusicItem, 'platform' | 'id'> &
    Partial<Pick<MusicItem, 'title' | 'artist'>>;

/**
 * 跨平台同曲识别键：归一化歌名 + 歌手；缺任一项时退回 mediaKey
 *
 * 「不喜欢」按这首歌记，不按某个平台的 id 记：同一首歌换个平台出现也照样排除
 */
export function dislikeIdOf(item: DislikeTarget): string {
    const title = typeof item.title === 'string' ? normField(item.title) : '';
    const artist = typeof item.artist === 'string' ? normField(item.artist) : '';
    if (title && artist) {
        return `${title}|${artist}`;
    }
    return JSON.stringify([item.platform ?? '', item.id ?? '']);
}
