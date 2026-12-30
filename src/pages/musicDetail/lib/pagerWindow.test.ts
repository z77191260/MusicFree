/**
 * 外层竖向 PagerView 页窗口：只增不删、限定延续判据、必要时换 epoch 整棵重挂
 */
import { MAX_PAGER_ROWS, syncPagerWindow as syncRaw } from './pagerWindow';

import type { PagerWindow } from './pagerWindow';

interface Item {
    id: string;
}

const keyOf = (item: Item) => item.id;
const syncPagerWindow = (
    prev: PagerWindow<Item>,
    prevQueue: readonly Item[],
    nextQueue: readonly Item[],
    maxRows?: number,
) => syncRaw(prev, prevQueue, nextQueue, keyOf, maxRows);
const item = (id: string): Item => ({ id });
const queue = (...ids: string[]): Item[] => ids.map(item);
const EMPTY: PagerWindow<Item> = { epoch: 0, rows: [] };

describe('syncPagerWindow', () => {
    it('空窗口遇到首个队列：epoch + 1，页与队列一一对应', () => {
        const result = syncPagerWindow(EMPTY, [], queue('a', 'b'));
        expect(result.epochChanged).toBe(true);
        expect(result.window.epoch).toBe(1);
        expect(result.window.rows.map(row => [row.key, row.stale])).toEqual([
            ['a', false],
            ['b', false],
        ]);
    });

    it('只追加队尾：不重挂，旧页保留、新页追加在后面', () => {
        const first = syncPagerWindow(EMPTY, [], queue('a', 'b')).window;
        const result = syncPagerWindow(first, queue('a', 'b'), queue('a', 'b', 'c'));
        expect(result.epochChanged).toBe(false);
        expect(result.window.epoch).toBe(first.epoch);
        expect(result.window.rows.map(row => row.key)).toEqual(['a', 'b', 'c']);
    });

    it('推荐流去掉队首并追加：旧页变历史占位保留，页下标不整体前移', () => {
        const first = syncPagerWindow(
            EMPTY,
            [],
            queue('a', 'b', 'c', 'd'),
        ).window;
        const nextQueue = queue('c', 'd', 'e', 'f');
        const result = syncPagerWindow(first, queue('a', 'b', 'c', 'd'), nextQueue);
        expect(result.epochChanged).toBe(false);
        expect(result.window.rows.map(row => [row.key, row.stale])).toEqual([
            ['a', true],
            ['b', true],
            ['c', false],
            ['d', false],
            ['e', false],
            ['f', false],
        ]);
        // rows 尾部与队列一一对应，offset = 历史页数
        const offset = result.window.rows.length - nextQueue.length;
        expect(offset).toBe(2);
        expect(result.window.rows.slice(offset).map(row => row.key)).toEqual([
            'c',
            'd',
            'e',
            'f',
        ]);
    });

    it('保留页的 item 对象引用随队列更新（如封面解析结果变化）', () => {
        const first = syncPagerWindow(EMPTY, [], queue('a', 'b')).window;
        const updated = { id: 'b', artwork: 'file:///new' };
        const result = syncPagerWindow(first, queue('a', 'b'), [
            item('a'),
            updated,
        ]);
        expect(result.window.rows[1]?.item).toBe(updated);
    });

    it('整份替换队列：epoch + 1，不沿用旧页', () => {
        const first = syncPagerWindow(EMPTY, [], queue('a', 'b')).window;
        const result = syncPagerWindow(first, queue('a', 'b'), queue('x', 'y'));
        expect(result.epochChanged).toBe(true);
        expect(result.window.epoch).toBe(first.epoch + 1);
        expect(result.window.rows.map(row => row.key)).toEqual(['x', 'y']);
        expect(result.window.rows.every(row => !row.stale)).toBe(true);
    });

    it('删队尾 / 中间改序：epoch + 1 重挂', () => {
        const q = queue('a', 'b', 'c');
        const first = syncPagerWindow(EMPTY, [], q).window;
        expect(syncPagerWindow(first, q, queue('a', 'b')).epochChanged).toBe(
            true,
        );
        expect(
            syncPagerWindow(first, q, queue('a', 'c', 'b')).epochChanged,
        ).toBe(true);
    });

    it('追加的页键与历史页重名：epoch + 1 重挂', () => {
        const first = syncPagerWindow(EMPTY, [], queue('a', 'b', 'c')).window;
        const slid = syncPagerWindow(
            first,
            queue('a', 'b', 'c'),
            queue('b', 'c', 'd'),
        ).window;
        // a 已滑出到历史页；新队列又追加 a
        const result = syncPagerWindow(
            slid,
            queue('b', 'c', 'd'),
            queue('c', 'd', 'b2', 'a'),
        );
        expect(result.epochChanged).toBe(true);
        expect(result.window.rows.map(row => row.key)).toEqual([
            'c',
            'd',
            'b2',
            'a',
        ]);
    });

    it('页数超过上限：epoch + 1 重挂并只保留当前队列', () => {
        let window = syncPagerWindow(EMPTY, [], queue('a', 'b')).window;
        let current = queue('a', 'b');
        let id = 0;
        let epochs = 0;
        for (let i = 0; i < 5; i++) {
            const next = [
                ...current.slice(1),
                item(`n${id++}`),
                item(`n${id++}`),
                item(`n${id++}`),
            ];
            const result = syncPagerWindow(window, current, next, 8);
            if (result.epochChanged) {
                epochs += 1;
                expect(result.window.rows.length).toBe(next.length);
                expect(result.window.rows.every(row => !row.stale)).toBe(true);
            } else {
                // 未重挂时页数始终不超过上限
                expect(result.window.rows.length).toBeLessThanOrEqual(8);
            }
            window = result.window;
            current = next;
        }
        expect(window.rows.length).toBeLessThanOrEqual(current.length);
        expect(epochs).toBeGreaterThan(0);
    });

    it('队列清空：窗口清空但 epoch 不变；再起播时重挂', () => {
        const first = syncPagerWindow(EMPTY, [], queue('a')).window;
        const cleared = syncPagerWindow(first, queue('a'), []);
        expect(cleared.window.rows).toEqual([]);
        expect(cleared.epochChanged).toBe(false);
        const restarted = syncPagerWindow(cleared.window, [], queue('b'));
        expect(restarted.epochChanged).toBe(true);
        expect(restarted.window.epoch).toBe(first.epoch + 1);
        expect(restarted.window.rows.map(row => row.key)).toEqual(['b']);
    });

    it('MAX_PAGER_ROWS 是正整数', () => {
        expect(MAX_PAGER_ROWS).toBeGreaterThan(10);
    });
});
