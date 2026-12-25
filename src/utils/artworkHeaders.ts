/**
 * 封面请求头登记表：需鉴权的图源（如飞牛音乐 NAS 封面）由插件在条目上给出 artworkHeaders，
 * 图片图元按 URL 查表并随请求附带。只存内存（上限内自然淘汰最旧）；持久化条目（历史 / 收藏 /
 * 推荐快照 / 播放队列）在启动时由 bootstrap 重新登记，重启后封面仍可加载。
 */
const MAX_ENTRIES = 2000;

/** 封面 URL → 请求头 */
const headersByUrl = new Map<string, Record<string, string>>();

/** 封面条目上可能承载 URL 的字段（歌曲 / 专辑 / 歌手 / 歌单） */
const ARTWORK_FIELDS = ['artwork', 'avatar', 'coverImg'] as const;

function isHeaderMap(value: unknown): value is Record<string, string> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return false;
    }
    const entries = Object.values(value as Record<string, unknown>);
    return (
        entries.length > 0 && entries.every(v => typeof v === 'string')
    );
}

/** 按封面 URL 取请求头；未登记返回 undefined */
export function artworkHeadersOf(
    url: string | undefined,
): Record<string, string> | undefined {
    if (!url) {
        return undefined;
    }
    return headersByUrl.get(url);
}

/** 登记单个条目的封面请求头（无 artworkHeaders 或字段非法时忽略） */
export function rememberArtworkHeaders(item: unknown): void {
    if (typeof item !== 'object' || item === null) {
        return;
    }
    const rec = item as Record<string, unknown>;
    const headers = rec.artworkHeaders;
    if (!isHeaderMap(headers)) {
        return;
    }
    for (const field of ARTWORK_FIELDS) {
        const url = rec[field];
        if (typeof url !== 'string' || url.trim() === '') {
            continue;
        }
        // 重复登记先删后插：Map 迭代顺序即最近使用顺序，超限时淘汰最旧
        headersByUrl.delete(url);
        headersByUrl.set(url, headers);
        if (headersByUrl.size > MAX_ENTRIES) {
            const oldest = headersByUrl.keys().next().value;
            if (oldest !== undefined) {
                headersByUrl.delete(oldest);
            }
        }
    }
}

/** 批量登记（启动时把历史 / 收藏 / 推荐快照 / 恢复队列里的持久化条目重新登记） */
export function hydrateArtworkHeaders(items: readonly unknown[]): void {
    for (const item of items) {
        rememberArtworkHeaders(item);
    }
}
