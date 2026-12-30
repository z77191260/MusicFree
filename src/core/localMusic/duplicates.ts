/**
 * 重复歌曲检测（纯函数）：本地库内标题 + 艺术家归一后相同，且时长相差不超过容差（默认 ±2s）的文件归为一组
 * 时长缺失（0）的文件只与同样缺时长的同组归并，不误伤同名的现场 / 翻唱版本
 */
import type { MusicItem } from '@/types';

export interface DuplicateGroup {
    /** 归一后的「标题|艺术家」键 */
    key: string;
    /** 展示用标题（取组内第一首原样） */
    title: string;
    /** 展示用艺术家 */
    artist: string;
    /** 重复的文件条目（≥2） */
    items: readonly MusicItem[];
}

export function normalizeDuplicateText(raw: string): string {
    return raw
        .toLowerCase()
        .replace(/[\s\u3000]+/g, ' ')
        .trim();
}

export function findDuplicateGroups(
    items: readonly MusicItem[],
    toleranceSec = 2,
): DuplicateGroup[] {
    interface Cluster {
        title: string;
        artist: string;
        refDuration: number;
        items: MusicItem[];
    }
    const buckets = new Map<string, Cluster[]>();
    for (const item of items) {
        const title = normalizeDuplicateText(item.title ?? '');
        const artist = normalizeDuplicateText(item.artist ?? '');
        if (!title) {
            continue;
        }
        const key = `${title}|${artist}`;
        const clusters = buckets.get(key) ?? [];
        const duration =
            typeof item.duration === 'number' && Number.isFinite(item.duration)
                ? item.duration
                : 0;
        let target = clusters.find(cluster =>
            duration > 0 && cluster.refDuration > 0
                ? Math.abs(cluster.refDuration - duration) <= toleranceSec
                : duration <= 0 && cluster.refDuration <= 0,
        );
        if (!target) {
            target = {
                title: (item.title ?? '').trim(),
                artist: (item.artist ?? '').trim(),
                refDuration: duration,
                items: [],
            };
            clusters.push(target);
        }
        target.items.push(item);
        buckets.set(key, clusters);
    }
    const groups: DuplicateGroup[] = [];
    for (const [key, clusters] of buckets) {
        for (const cluster of clusters) {
            if (cluster.items.length > 1) {
                groups.push({
                    key,
                    title: cluster.title,
                    artist: cluster.artist,
                    items: cluster.items,
                });
            }
        }
    }
    groups.sort(
        (a, b) =>
            b.items.length - a.items.length || a.title.localeCompare(b.title),
    );
    return groups;
}
