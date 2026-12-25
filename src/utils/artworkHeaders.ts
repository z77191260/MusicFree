/**
 * 封面请求头登记表：需鉴权的图源（如飞牛音乐 NAS 封面）由插件在条目上给出 artworkHeaders，
 * 图片图元按 URL 查表并随请求附带。
 *
 * 只存内存（上限内自然淘汰最旧）；启动时由应用层注入落盘适配器（infra 实现、bootstrap 装配），
 * 首次查询 / 登记时恢复落盘表并去抖写回。持久化条目（历史 / 收藏 / 推荐快照 / 每日推荐 /
 * 播放队列 / 本地歌单详情）在重启后即使还没被逐条回填，靠落盘表也能解析；bootstrap 仍会回填
 * 持久化条目，覆盖首次安装 / 落盘丢失。
 */
const MAX_ENTRIES = 2000;

/** 封面 URL → 请求头 */
const headersByUrl = new Map<string, Record<string, string>>();

/** 封面条目上可能承载 URL 的字段（歌曲 / 专辑 / 歌手 / 歌单） */
const ARTWORK_FIELDS = ['artwork', 'avatar', 'coverImg'] as const;

export interface ArtworkHeadersPersistence {
    /** 读出落盘条目（原样返回，由登记表逐条校验） */
    load(): readonly unknown[];
    /** 登记表有变化：由适配器决定何时 / 如何落盘（如去抖） */
    save(entries: readonly (readonly [string, Record<string, string>])[]): void;
}

let persistence: ArtworkHeadersPersistence | null = null;
let loaded = false;

/**
 * 注入 / 撤下落盘适配器（纯工具层不依赖 infra；由 bootstrap 装配）
 * 注册前已查询过的话，注册时立即补读一次，避免先挂载的组件看不到落盘表
 */
export function setArtworkHeadersPersistence(
    next: ArtworkHeadersPersistence | null,
): void {
    persistence = next;
    if (next && loaded) {
        loadFromPersistence();
    }
}

function isHeaderMap(value: unknown): value is Record<string, string> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return false;
    }
    const entries = Object.values(value as Record<string, unknown>);
    return (
        entries.length > 0 && entries.every(v => typeof v === 'string')
    );
}

/** 从落盘恢复登记表：损坏条目跳过，不超过容量上限 */
function loadFromPersistence(): void {
    if (!persistence) {
        return;
    }
    let raw: readonly unknown[];
    try {
        raw = persistence.load();
    } catch {
        return;
    }
    if (!Array.isArray(raw)) {
        return;
    }
    for (const entry of raw) {
        if (!Array.isArray(entry) || entry.length !== 2) {
            continue;
        }
        const [url, headers] = entry as [unknown, unknown];
        if (typeof url !== 'string' || !isHeaderMap(headers)) {
            continue;
        }
        headersByUrl.set(url, headers);
    }
    while (headersByUrl.size > MAX_ENTRIES) {
        const oldest = headersByUrl.keys().next().value;
        if (oldest === undefined) {
            break;
        }
        headersByUrl.delete(oldest);
    }
}

/** 首次查询 / 登记前恢复落盘表（只读一次） */
function ensureLoaded(): void {
    if (loaded) {
        return;
    }
    loaded = true;
    loadFromPersistence();
}

/** 按封面 URL 取请求头；未登记返回 undefined */
export function artworkHeadersOf(
    url: string | undefined,
): Record<string, string> | undefined {
    if (!url) {
        return undefined;
    }
    ensureLoaded();
    return headersByUrl.get(url);
}

/** 登记单个条目的封面请求头（无 artworkHeaders 或字段非法时忽略） */
export function rememberArtworkHeaders(item: unknown): void {
    if (typeof item !== 'object' || item === null) {
        return;
    }
    ensureLoaded();
    const rec = item as Record<string, unknown>;
    const headers = rec.artworkHeaders;
    if (!isHeaderMap(headers)) {
        return;
    }
    let changed = false;
    for (const field of ARTWORK_FIELDS) {
        const url = rec[field];
        if (typeof url !== 'string' || url.trim() === '') {
            continue;
        }
        // 重复登记先删后插：Map 迭代顺序即最近使用顺序，超限时淘汰最旧
        headersByUrl.delete(url);
        headersByUrl.set(url, headers);
        changed = true;
        if (headersByUrl.size > MAX_ENTRIES) {
            const oldest = headersByUrl.keys().next().value;
            if (oldest !== undefined) {
                headersByUrl.delete(oldest);
            }
        }
    }
    if (changed) {
        try {
            persistence?.save([...headersByUrl.entries()]);
        } catch {
            // 落盘失败只影响下次冷启动的解析，不影响当前会话
        }
    }
}

/** 批量登记（启动时把历史 / 收藏 / 推荐快照 / 每日推荐 / 恢复队列里的持久化条目重新登记） */
export function hydrateArtworkHeaders(items: readonly unknown[]): void {
    for (const item of items) {
        rememberArtworkHeaders(item);
    }
}
