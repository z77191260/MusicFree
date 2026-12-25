/**
 * 封面请求头登记表：需鉴权的图源（如飞牛音乐 NAS 封面）由插件在条目上给出 artworkHeaders，
 * 图片图元按 URL 查表并随请求附带。
 *
 * 只存内存（上限内自然淘汰最旧）；启动时由应用层注入落盘适配器（infra 实现、bootstrap 装配），
 * 首次查询 / 登记时恢复落盘表并去抖写回。持久化条目（历史 / 收藏 / 推荐快照 / 每日推荐 /
 * 播放队列 / 本地歌单详情）在重启后即使还没被逐条回填，靠落盘表也能解析；bootstrap 仍会回填
 * 持久化条目，覆盖首次安装 / 落盘丢失。
 *
 * **请求头会过期**：飞牛音乐的登录凭证（Cookie: music-token=…）每次重新登录都会轮换并使旧值失效，
 * 而 App 每次冷启动插件都会重新登录，落盘的封面请求头天然是上一轮的旧令牌。故这里同时记下
 * 封面所属条目（platform + id），下载遇到 401/403 时由应用层注入的刷新器向插件取当前令牌
 * （getMusicInfo / getMediaSource），成功后把同一插件平台的封面请求头一起换新。
 */
const MAX_ENTRIES = 2000;

/** 封面条目身份：用于向插件重新取当前鉴权头 */
export interface ArtworkOwner {
    platform: string;
    id: string;
}

/** 刷新器：由应用层注入（需要 core 的插件管理器），返回该 URL 当前可用的请求头 */
export type ArtworkHeadersRefresher = (
    owner: ArtworkOwner,
    url: string,
) => Promise<Record<string, string> | undefined>;

/** 封面 URL → 请求头 */
const headersByUrl = new Map<string, Record<string, string>>();
/** 封面 URL → 所属条目（platform + id） */
const ownersByUrl = new Map<string, ArtworkOwner>();

/** 封面条目上可能承载 URL 的字段（歌曲 / 专辑 / 歌手 / 歌单） */
const ARTWORK_FIELDS = ['artwork', 'avatar', 'coverImg'] as const;

export interface ArtworkHeadersPersistence {
    /** 读出落盘条目（原样返回，由登记表逐条校验） */
    load(): readonly unknown[];
    /** 登记表有变化：由适配器决定何时 / 如何落盘（如去抖） */
    save(entries: readonly (readonly [string, Record<string, string>])[]): void;
    /** 读出落盘的条目身份（可选：旧版本只落了请求头） */
    loadOwners?(): readonly unknown[];
    /** 条目身份有变化（可选） */
    saveOwners?(entries: readonly (readonly [string, ArtworkOwner])[]): void;
}

let persistence: ArtworkHeadersPersistence | null = null;
let loaded = false;
let refresher: ArtworkHeadersRefresher | null = null;
/** platform → 进行中的刷新（同一插件平台的并发刷新共用一次） */
const refreshingByPlatform = new Map<
    string,
    Promise<Record<string, string> | undefined>
>();

/** 请求头表版本：变更后通知已挂载的封面重新解析（异步合并成一次） */
let version = 0;
let notifyScheduled = false;
const listeners = new Set<() => void>();

function scheduleNotify(): void {
    if (notifyScheduled) {
        return;
    }
    notifyScheduled = true;
    Promise.resolve().then(() => {
        notifyScheduled = false;
        version += 1;
        listeners.forEach(cb => {
            try {
                cb();
            } catch {
                // 单个订阅者异常不影响其它订阅者
            }
        });
    });
}

/** 订阅请求头表变化（供 useResolvedArtwork 经 useSyncExternalStore 重渲染） */
export function subscribeArtworkHeaders(cb: () => void): () => void {
    listeners.add(cb);
    return () => {
        listeners.delete(cb);
    };
}

/** 当前请求头表版本号（useSyncExternalStore 快照） */
export function getArtworkHeadersVersion(): number {
    return version;
}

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

/** 注入 / 撤下刷新器（由 bootstrap 装配，依赖插件管理器） */
export function setArtworkHeadersRefresher(
    next: ArtworkHeadersRefresher | null,
): void {
    refresher = next;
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

function isOwner(value: unknown): value is ArtworkOwner {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return false;
    }
    const rec = value as Record<string, unknown>;
    return (
        typeof rec.platform === 'string' &&
        rec.platform.length > 0 &&
        typeof rec.id === 'string' &&
        rec.id.length > 0
    );
}

function sameHeaders(
    a: Record<string, string>,
    b: Record<string, string>,
): boolean {
    const aKeys = Object.keys(a);
    const bKeys = Object.keys(b);
    if (aKeys.length !== bKeys.length) {
        return false;
    }
    return aKeys.every(key => a[key] === b[key]);
}

function trimHeaders(): void {
    while (headersByUrl.size > MAX_ENTRIES) {
        const oldest = headersByUrl.keys().next().value;
        if (oldest === undefined) {
            break;
        }
        headersByUrl.delete(oldest);
    }
}

function trimOwners(): void {
    while (ownersByUrl.size > MAX_ENTRIES) {
        const oldest = ownersByUrl.keys().next().value;
        if (oldest === undefined) {
            break;
        }
        ownersByUrl.delete(oldest);
    }
}

/** 写 URL → 请求头；返回是否真的变了 */
function setHeaders(url: string, headers: Record<string, string>): boolean {
    const prev = headersByUrl.get(url);
    if (prev && sameHeaders(prev, headers)) {
        return false;
    }
    // 重复登记先删后插：Map 迭代顺序即最近使用顺序，超限时淘汰最旧
    headersByUrl.delete(url);
    headersByUrl.set(url, headers);
    trimHeaders();
    return true;
}

function setOwner(url: string, owner: ArtworkOwner): boolean {
    const prev = ownersByUrl.get(url);
    if (prev && prev.platform === owner.platform && prev.id === owner.id) {
        return false;
    }
    ownersByUrl.delete(url);
    ownersByUrl.set(url, owner);
    trimOwners();
    return true;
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
        raw = [];
    }
    if (Array.isArray(raw)) {
        for (const entry of raw) {
            if (!Array.isArray(entry) || entry.length !== 2) {
                continue;
            }
            const [url, headers] = entry as [unknown, unknown];
            if (typeof url !== 'string' || !isHeaderMap(headers)) {
                continue;
            }
            setHeaders(url, headers);
        }
    }
    let rawOwners: readonly unknown[] = [];
    try {
        rawOwners = persistence.loadOwners?.() ?? [];
    } catch {
        rawOwners = [];
    }
    if (Array.isArray(rawOwners)) {
        for (const entry of rawOwners) {
            if (!Array.isArray(entry) || entry.length !== 2) {
                continue;
            }
            const [url, owner] = entry as [unknown, unknown];
            if (typeof url !== 'string' || !isOwner(owner)) {
                continue;
            }
            setOwner(url, { platform: owner.platform, id: owner.id });
        }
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

/** 按封面 URL 取所属条目身份（供刷新器定位插件与条目） */
export function artworkOwnerOf(
    url: string | undefined,
): ArtworkOwner | undefined {
    if (!url) {
        return undefined;
    }
    ensureLoaded();
    return ownersByUrl.get(url);
}

/** 登记单个条目的封面请求头（无 artworkHeaders 或字段非法时忽略） */
export function rememberArtworkHeaders(item: unknown): void {
    if (typeof item !== 'object' || item === null) {
        return;
    }
    ensureLoaded();
    const rec = item as Record<string, unknown>;
    const headers = rec.artworkHeaders;
    const hasHeaders = isHeaderMap(headers);
    const platform =
        typeof rec.platform === 'string' && rec.platform.length > 0
            ? rec.platform
            : undefined;
    const idRaw = rec.id;
    const id =
        typeof idRaw === 'string' && idRaw.length > 0
            ? idRaw
            : typeof idRaw === 'number' && Number.isFinite(idRaw)
            ? String(idRaw)
            : undefined;
    let changedHeaders = false;
    let changedOwners = false;
    for (const field of ARTWORK_FIELDS) {
        const url = rec[field];
        if (typeof url !== 'string' || url.trim() === '') {
            continue;
        }
        if (hasHeaders && setHeaders(url, headers)) {
            changedHeaders = true;
        }
        // 只给「有鉴权头」或「表里已有请求头」的封面记身份：普通图源不需要刷新，免撑大落盘表
        if (
            platform &&
            id &&
            (hasHeaders || headersByUrl.has(url)) &&
            setOwner(url, { platform, id })
        ) {
            changedOwners = true;
        }
    }
    if (changedHeaders) {
        try {
            persistence?.save([...headersByUrl.entries()]);
        } catch {
            // 落盘失败只影响下次冷启动的解析，不影响当前会话
        }
    }
    if (changedOwners) {
        try {
            persistence?.saveOwners?.([...ownersByUrl.entries()]);
        } catch {
            // 落盘失败只影响下次冷启动的刷新，不影响当前会话
        }
    }
    // 请求头或条目身份任一变化都通知：身份补齐（如启动回填 / 从歌单恢复后才登记）
    // 时之前无法刷新的失败封面要能重新解析
    if (changedHeaders || changedOwners) {
        scheduleNotify();
    }
}

/**
 * 请求头失效（如 401）时向插件取当前鉴权头：
 * - 同一 platform 并发刷新共用一次请求
 * - 成功后把这个 platform 上所有已登记封面的请求头一并换新（同一凭证）
 * - 没有刷新器 / 没有条目身份 / 插件不可用时返回 undefined
 */
export function refreshArtworkHeaders(
    url: string,
): Promise<Record<string, string> | undefined> {
    if (!url) {
        return Promise.resolve(undefined);
    }
    ensureLoaded();
    const owner = ownersByUrl.get(url);
    const activeRefresher = refresher;
    if (!owner || !activeRefresher) {
        return Promise.resolve(undefined);
    }
    const running = refreshingByPlatform.get(owner.platform);
    if (running) {
        return running;
    }
    const task = (async (): Promise<Record<string, string> | undefined> => {
        let fresh: Record<string, string> | undefined;
        try {
            fresh = await activeRefresher(owner, url);
        } catch {
            return undefined;
        }
        if (!isHeaderMap(fresh)) {
            return undefined;
        }
        let changed = false;
        for (const [entryUrl, entryOwner] of ownersByUrl) {
            if (entryOwner.platform !== owner.platform) {
                continue;
            }
            if (!headersByUrl.has(entryUrl)) {
                continue;
            }
            const prev = headersByUrl.get(entryUrl);
            if (prev && sameHeaders(prev, fresh)) {
                continue;
            }
            headersByUrl.set(entryUrl, fresh);
            changed = true;
        }
        if (changed) {
            try {
                persistence?.save([...headersByUrl.entries()]);
            } catch {
                // 落盘失败只影响下次冷启动，不影响当前会话
            }
            scheduleNotify();
        }
        return fresh;
    })().finally(() => {
        if (refreshingByPlatform.get(owner.platform) === task) {
            refreshingByPlatform.delete(owner.platform);
        }
    });
    refreshingByPlatform.set(owner.platform, task);
    return task;
}

/** 批量登记（启动时把历史 / 收藏 / 推荐快照 / 每日推荐 / 恢复队列里的持久化条目重新登记） */
export function hydrateArtworkHeaders(items: readonly unknown[]): void {
    for (const item of items) {
        rememberArtworkHeaders(item);
    }
}
