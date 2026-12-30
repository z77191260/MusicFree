/**
 * 外层竖向 PagerView 的页窗口（纯函数）
 *
 * 推荐流滑动窗口会不断剔除队首旧歌；若直接把这些旧页从 PagerView 子节点里删掉，
 * 原生 ViewPager2 / RecyclerView 的页视图与页位置容易错位（表现为当前页里的按钮全部点不动，
 * 只能切歌才恢复）。所以页只增不删：
 * - 队列只是「去掉一段队首 + 追加队尾」（推荐流补歌 / 单纯追加）时：旧页保留为历史占位（stale），
 *   只把新的队尾页追加到末尾，当前曲所在的页下标保持不变
 * - 队列被整体替换、中间增删改、追加了已存在的页键或页数过多时：epoch + 1，让 PagerView
 *   换 key 整棵重挂，由 initialPage 直接对准当前曲
 */

interface PagerRow<T> {
    /** 稳定页键（mediaKey） */
    key: string;
    item: T;
    /** 已滑出当前队列的历史页：保留页槽避免原生删页，界面只作占位、不参与点播 */
    stale: boolean;
}

interface PagerWindow<T> {
    epoch: number;
    rows: readonly PagerRow<T>[];
}

interface PagerSyncResult<T> {
    window: PagerWindow<T>;
    /** 是否重挂 PagerView（epoch 变了） */
    epochChanged: boolean;
}

/** 页窗口上限：超过后在下一次同步时整棵重挂，避免历史页无限累积 */
const MAX_PAGER_ROWS = 40;

function freshWindow<T>(
    prevEpoch: number,
    queue: readonly T[],
    keyOf: (item: T) => string,
): PagerWindow<T> {
    return {
        epoch: prevEpoch + 1,
        rows: queue.map(item => ({
            key: keyOf(item),
            item,
            stale: false,
        })),
    };
}

/**
 * 根据新旧队列同步页窗口
 * @param prev 上一次的页窗口（rows 尾部与 prevQueue 一一对应，前面可能有 stale 历史页）
 * @param prevQueue 上一次的队列
 * @param nextQueue 新的队列
 * @param keyOf 取稳定页键（mediaKey）
 */
function syncPagerWindow<T>(
    prev: PagerWindow<T>,
    prevQueue: readonly T[],
    nextQueue: readonly T[],
    keyOf: (item: T) => string,
    maxRows = MAX_PAGER_ROWS,
): PagerSyncResult<T> {
    if (nextQueue.length === 0) {
        return {
            window: { epoch: prev.epoch, rows: [] },
            epochChanged: false,
        };
    }
    if (prevQueue.length === 0 || prev.rows.length === 0) {
        return {
            window: freshWindow(prev.epoch, nextQueue, keyOf),
            epochChanged: true,
        };
    }
    const prevKeys = prevQueue.map(keyOf);
    const nextKeys = nextQueue.map(keyOf);
    // 延续判据：nextQueue = prevQueue.slice(drop) + 末尾追加若干新曲
    const drop = prevKeys.indexOf(nextKeys[0]!);
    const kept = prevKeys.length - drop;
    if (
        drop < 0 ||
        nextKeys.length < kept ||
        prevKeys
            .slice(drop)
            .some((key, index) => nextKeys[index] !== key)
    ) {
        return {
            window: freshWindow(prev.epoch, nextQueue, keyOf),
            epochChanged: true,
        };
    }
    // 追加的新页键不能与已有页槽重名（如推荐流再推一首很早以前滑出窗口的歌）
    const existingKeys = new Set(prev.rows.map(row => row.key));
    const appendedKeys = nextKeys.slice(kept);
    if (
        appendedKeys.some(key => existingKeys.has(key)) ||
        prev.rows.length + appendedKeys.length > maxRows
    ) {
        return {
            window: freshWindow(prev.epoch, nextQueue, keyOf),
            epochChanged: true,
        };
    }

    const nextByKey = new Map<string, T>();
    for (const item of nextQueue) {
        nextByKey.set(keyOf(item), item);
    }
    const droppedKeys = new Set(prevKeys.slice(0, drop));
    const rows: PagerRow<T>[] = prev.rows.map(row => {
        if (row.stale) {
            return row;
        }
        if (droppedKeys.has(row.key)) {
            return { ...row, stale: true };
        }
        const fresh = nextByKey.get(row.key);
        return fresh ? { ...row, item: fresh } : { ...row, stale: true };
    });
    for (const item of nextQueue.slice(kept)) {
        rows.push({ key: keyOf(item), item, stale: false });
    }
    return {
        window: { epoch: prev.epoch, rows },
        epochChanged: false,
    };
}

export { MAX_PAGER_ROWS, syncPagerWindow };
export type { PagerRow, PagerSyncResult, PagerWindow };
