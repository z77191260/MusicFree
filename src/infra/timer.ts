import NativeTimer from '@/native/specs/NativeTimer';

/** delay 选项 */
export interface DelayOptions {
    /** 需要后台仍可靠执行（进程存活期间）→ 走原生 timer；缺省 false 走 JS setTimeout */
    runInBackground?: boolean;
    /** 取消信号；abort 时 promise reject 一个 name==='AbortError' 的 Error */
    signal?: AbortSignal;
}

/** abort 的 reject 值：Hermes 不一定有 DOMException，故用普通 Error 打 name */
function abortError(): Error {
    const error = new Error('Aborted');
    error.name = 'AbortError';
    return error;
}

/* 原生路径的 id↔resolver 编织：id 由 JS 分配，一次性订阅 onTimerFire 按 id 派发（迟到事件查不到即 no-op） */
let nextId = 1;
const resolvers = new Map<number, () => void>();

NativeTimer.onTimerFire(({ id }) => {
    const resolve = resolvers.get(id);
    if (resolve) {
        resolvers.delete(id);
        resolve();
    }
});

/** 规范化延时：非法/负值按 0，避免传到原生 int64 转换未定义 */
function normalizeWait(ms: number | undefined): number {
    return Number.isFinite(ms) && (ms as number) > 0 ? (ms as number) : 0;
}

/** 注册一个原生计时器（一次性，到点按 id 派发）；返回不透明 id，与 delay 共用同一 id 空间 */
function scheduleNative(callback: () => void, wait: number): number {
    const id = nextId++;
    resolvers.set(id, callback);
    NativeTimer.setTimeout(id, wait);
    return id;
}

/** 撤销一个尚未触发的原生计时器；已触发 / 未知 id 为 no-op */
function cancelNative(id: number): void {
    if (resolvers.delete(id)) {
        NativeTimer.clearTimeout(id);
    }
}

/**
 * 原生计时器版 setTimeout：不随 App 退后台暂停（RN 的 JS setTimeout 在宿主 pause 后不触发，回前台才补发）。
 * 给插件沙箱注入用：插件在后台解析音源时的等待 / 轮询不会卡到回前台才继续
 * 返回值仍是 number（与 setTimeout 同形），配合 clearNativeTimeout 撤销
 */
export function setNativeTimeout(callback: () => void, ms?: number): number {
    return scheduleNative(callback, normalizeWait(ms));
}

export function clearNativeTimeout(id: number): void {
    cancelNative(id);
}

/** 原生计时器版 setInterval：每次回调前重新登记同一 id，clearNativeTimeout 可同时撤销 */
export function setNativeInterval(callback: () => void, ms?: number): number {
    const wait = normalizeWait(ms);
    const id = nextId++;
    const tick = (): void => {
        // 先重排下一次再跑回调：回调里清掉自己（id）时能把重排一并撤掉
        resolvers.set(id, tick);
        NativeTimer.setTimeout(id, wait);
        callback();
    };
    resolvers.set(id, tick);
    NativeTimer.setTimeout(id, wait);
    return id;
}

/**
 * 延时 Promise。runInBackground=true 走 NativeTimer（原生 Looper/GCD 驱动，进程存活期间后台也触发，
 * 不穿透进程死亡）；否则走 JS setTimeout（前台）。仅 signal.abort() 会 reject（AbortError）、到点 resolve
 */
export function delay(ms: number, opts?: DelayOptions): Promise<void> {
    const { runInBackground = false, signal } = opts ?? {};
    if (signal?.aborted) {
        return Promise.reject(abortError());
    }
    // 净化非法 ms（NaN/Inf/负）→ 0 立即触发，避免传到原生 int64 转换未定义
    const wait = normalizeWait(ms);

    if (!runInBackground) {
        return new Promise<void>((resolve, reject) => {
            let handle: ReturnType<typeof setTimeout>;
            const onAbort = () => {
                clearTimeout(handle);
                reject(abortError());
            };
            handle = setTimeout(() => {
                signal?.removeEventListener('abort', onAbort);
                resolve();
            }, wait);
            signal?.addEventListener('abort', onAbort, { once: true });
        });
    }

    return new Promise<void>((resolve, reject) => {
        let id = 0;
        const onAbort = () => {
            cancelNative(id);
            reject(abortError());
        };
        id = scheduleNative(() => {
            signal?.removeEventListener('abort', onAbort);
            resolve();
        }, wait);
        signal?.addEventListener('abort', onAbort, { once: true });
    });
}

/**
 * withTimeout 超时时抛出的错误：用类型而不是 message 辨认——被套的 Promise 来自第三方（插件）时，
 * 对方自己 `reject(new Error('timeout'))` 是常见写法，按字符串判会把它误认成我们的超时
 */
export class TimeoutError extends Error {
    constructor() {
        super('timeout');
        this.name = 'TimeoutError';
    }
}

/** withTimeout 选项 */
export interface TimeoutOptions {
    /**
     * 缺省 true 走原生计时器（后台可靠）。等的正是一次可能卡住的原生调用时传 false 走 JS setTimeout：
     * 卡住的调用占着原生模块队列，原生计时器的注册会排在它后面、永远发不出去
     */
    runInBackground?: boolean;
}

/**
 * 给 Promise 套超时（缺省后台可靠）；超时 reject `TimeoutError`
 * 原 Promise 无法被取消，调用方须自行忽略它的迟到结果；任一方先结算后都会撤掉计时器
 */
export function withTimeout<T>(
    promise: Promise<T>,
    ms: number,
    { runInBackground = true }: TimeoutOptions = {},
): Promise<T> {
    const controller = new AbortController();
    return Promise.race([
        promise,
        delay(ms, {
            runInBackground,
            signal: controller.signal,
        }).then(() => {
            throw new TimeoutError();
        }),
    ]).finally(() => controller.abort());
}
