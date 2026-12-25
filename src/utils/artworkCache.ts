/**
 * 需鉴权封面的本地缓存：插件给出的封面 URL（如飞牛音乐 NAS）要带 Cookie 才能取到，
 * 由这里在 JS 侧带请求头下载到缓存目录，UI 层改拿 file:// 路径交给图片组件渲染。
 *
 * 为什么不在图片组件上直接附带 header：Android 原生图片加载对自定义 Cookie 头并不可靠，
 * 拿不到就整批裂图（NAS 封面全部不显示）。JS 侧经 RNFS 下载（HttpURLConnection 显式 setRequestProperty）
 * 请求头一定带上；每张封面只下一次（内存表 + 磁盘文件），文件按 URL 哈希命名，token 轮换不影响已缓存封面。
 * 原生模块按需 require：没有登记过封面请求头时（绝大多数场景、也含单测）不触碰 RNFS 原生模块。
 *
 * 令牌轮换：冷启动重新登录后，落盘 / 条目里的请求头是上一轮的旧令牌，下载会 401/403；
 * 此时经 refreshArtworkHeaders 向插件取当前令牌换新，并用新头重试一次（同平台其余封面一并换新）。
 */
import { artworkHeadersOf, artworkOwnerOf, refreshArtworkHeaders } from './artworkHeaders';

/** 缓存子目录（位于应用缓存目录下，系统可回收；缺失时重新下载） */
const CACHE_DIR_NAME = 'authed-artwork';
/** 单张封面体积上限：异常响应直接放弃，免撑爆内存 / 磁盘 */
const MAX_BYTES = 8 * 1024 * 1024;
const CONNECTION_TIMEOUT_MS = 8000;
const READ_TIMEOUT_MS = 15000;
/** 同时下载数上限：长列表会一次挂出几十个封面，排队削峰 */
const MAX_CONCURRENT = 4;
/** 失败重试冷却：避免同一张坏图在每次重新挂载时反复请求 NAS */
const RETRY_COOLDOWN_MS = 30_000;

type FsModule = typeof import('@dr.pogodin/react-native-fs');

let fsModule: FsModule | undefined;

/** 懒取 RNFS 原生模块：只在真要下载/查缓存时才 require */
function fs(): FsModule {
    fsModule ??= require('@dr.pogodin/react-native-fs') as FsModule;
    return fsModule;
}

/** url → 已落盘的 file:// URI（进程内记忆） */
const resolved = new Map<string, string>();
/** url → 进行中的下载（并发去重） */
const inflight = new Map<string, Promise<string | undefined>>();
/**
 * url → 最近一次失败（冷却用）：
 * 请求头对象换了（令牌刷新）或条目身份是从无到有（如启动回填才登记）时旧冷却自动失效，可立即重试
 */
const failedAt = new Map<
    string,
    {
        at: number;
        headers: Record<string, string>;
        hadOwner: boolean;
    }
>();

let active = 0;
const waiting: (() => void)[] = [];

function acquire(): Promise<void> {
    if (active < MAX_CONCURRENT) {
        active += 1;
        return Promise.resolve();
    }
    return new Promise(resolve => {
        waiting.push(() => {
            active += 1;
            resolve();
        });
    });
}

function release(): void {
    active -= 1;
    const next = waiting.shift();
    if (next) {
        next();
    }
}

/** URL → 文件名：两路 32 位 FNV-1a 拼 16 位十六进制，足够避免不同封面撞文件名 */
function hashUrl(text: string): string {
    /* eslint-disable no-bitwise */
    let a = 0x811c9dc5;
    let b = 0x01000193;
    for (let i = 0; i < text.length; i += 1) {
        const code = text.charCodeAt(i);
        a = Math.imul(a ^ code, 0x01000193) >>> 0;
        b = Math.imul(b + code, 0x85ebca6b) >>> 0;
    }
    /* eslint-enable no-bitwise */
    return (
        a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0')
    );
}

function memoryUri(url: string | undefined): string | undefined {
    return url ? resolved.get(url) : undefined;
}

async function fileReady(F: FsModule, path: string): Promise<boolean> {
    try {
        if (!(await F.exists(path))) {
            return false;
        }
        return (await F.stat(path)).size > 0;
    } catch {
        return false;
    }
}

function remember(url: string, path: string): string {
    const uri = `file://${path}`;
    resolved.set(url, uri);
    return uri;
}

/** 带一组请求头下载到临时文件再原子替换；401/403 且允许刷新时换当前令牌重试一次 */
async function attemptDownload(
    F: FsModule,
    url: string,
    path: string,
    headers: Record<string, string>,
    allowRefresh: boolean,
): Promise<string> {
    // 临时文件带随机段：同名 .part 在上一轮异常退出时可能残留，直接覆盖写会与它的读并发
    const tmp = `${path}.${Date.now().toString(36)}${
        allowRefresh ? '' : '-r'
    }.part`;
    try {
        const { promise } = F.downloadFile({
            fromUrl: url,
            toFile: tmp,
            headers,
            connectionTimeout: CONNECTION_TIMEOUT_MS,
            readTimeout: READ_TIMEOUT_MS,
        });
        const result = await promise;
        if (
            allowRefresh &&
            (result.statusCode === 401 || result.statusCode === 403)
        ) {
            const fresh = await refreshArtworkHeaders(url);
            if (fresh) {
                return await attemptDownload(F, url, path, fresh, false);
            }
        }
        if (result.statusCode < 200 || result.statusCode >= 300) {
            throw new Error(`artwork http ${result.statusCode}`);
        }
        if (result.bytesWritten <= 0 || result.bytesWritten > MAX_BYTES) {
            throw new Error('artwork size invalid');
        }
        await F.moveFile(tmp, path);
        return remember(url, path);
    } finally {
        // 失败 / 重试时清掉半截文件；成功 move 后这条是空操作
        F.unlink(tmp).catch(() => undefined);
    }
}

async function download(url: string): Promise<string | undefined> {
    const headers = artworkHeadersOf(url);
    if (!headers) {
        return undefined;
    }
    const F = fs();
    const dir = `${F.CachesDirectoryPath}/${CACHE_DIR_NAME}`;
    const path = `${dir}/${hashUrl(url)}.img`;
    try {
        await F.mkdir(dir);
        if (await fileReady(F, path)) {
            failedAt.delete(url);
            return remember(url, path);
        }
        await acquire();
        try {
            const uri = await attemptDownload(F, url, path, headers, true);
            failedAt.delete(url);
            return uri;
        } finally {
            release();
        }
    } catch {
        // 冷却按失败时所用的请求头与条目身份记：刷新换头 / 补齐身份后旧冷却不再拦截重试
        failedAt.set(url, {
            at: Date.now(),
            headers: artworkHeadersOf(url) ?? headers,
            hadOwner: artworkOwnerOf(url) !== undefined,
        });
        return undefined;
    }
}

/**
 * 解析需鉴权封面为本地文件 URI：
 * - 没有登记请求头的普通 URL 直接返回 undefined（调用方按原 URL 加载）
 * - 命中内存 / 磁盘缓存直接返回；并发请求同一 URL 共用一次下载
 * - 下载失败进入冷却并返回 undefined（调用方可退回原 URL 尝试）；
 *   请求头刷新（令牌轮换）后旧冷却失效，可立即重试
 */
export function resolveArtworkFile(url: string): Promise<string | undefined> {
    const headers = artworkHeadersOf(url);
    if (!url || !headers) {
        return Promise.resolve(undefined);
    }
    const done = resolved.get(url);
    if (done) {
        return Promise.resolve(done);
    }
    const failed = failedAt.get(url);
    if (
        failed &&
        failed.headers === headers &&
        failed.hadOwner === (artworkOwnerOf(url) !== undefined) &&
        Date.now() - failed.at < RETRY_COOLDOWN_MS
    ) {
        return Promise.resolve(undefined);
    }
    const running = inflight.get(url);
    if (running) {
        return running;
    }
    const task = download(url).finally(() => {
        inflight.delete(url);
    });
    inflight.set(url, task);
    return task;
}

/** 同步读已解析的本地 URI（用于列表回收 / 二次挂载时直接命中，免一帧空白） */
export function cachedArtworkUri(url: string | undefined): string | undefined {
    return memoryUri(url);
}

/** 清空进程内的已解析 / 失败记录（磁盘缓存保留，供系统回收） */
export function resetArtworkCache(): void {
    resolved.clear();
    failedAt.clear();
}
