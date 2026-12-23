const mockNativeSetTimeout = jest.fn();
jest.mock('@/native/specs/NativeTimer', () => {
    const handles = new Map<number, ReturnType<typeof setTimeout>>();
    let listener: ((event: { id: number }) => void) | undefined;
    return {
        __esModule: true,
        default: {
            onTimerFire: (callback: (event: { id: number }) => void) => {
                listener = callback;
            },
            setTimeout: (id: number, ms: number) => {
                mockNativeSetTimeout(id, ms);
                handles.set(
                    id,
                    setTimeout(() => {
                        handles.delete(id);
                        listener?.({ id });
                    }, ms),
                );
            },
            clearTimeout: (id: number) => {
                const handle = handles.get(id);
                if (handle !== undefined) {
                    clearTimeout(handle);
                    handles.delete(id);
                }
            },
        },
    };
});

import {
    clearNativeTimeout,
    setNativeInterval,
    setNativeTimeout,
    TimeoutError,
    withTimeout,
} from './timer';

describe('withTimeout', () => {
    beforeEach(() => {
        jest.useFakeTimers();
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    it('原 Promise 先完成时返回其结果并撤掉计时器', async () => {
        await expect(withTimeout(Promise.resolve('done'), 1000)).resolves.toBe(
            'done',
        );
        expect(jest.getTimerCount()).toBe(0);
    });

    it('到达时限时以 timeout 错误拒绝', async () => {
        const pending = withTimeout(new Promise<void>(() => {}), 1000);
        const settled = pending.catch(error => error);

        await jest.advanceTimersByTimeAsync(1000);

        await expect(settled).resolves.toEqual(expect.any(TimeoutError));
    });

    it('runInBackground: false 走 JS 计时器，不经原生', async () => {
        mockNativeSetTimeout.mockClear();
        const settled = withTimeout(new Promise<void>(() => {}), 1000, {
            runInBackground: false,
        }).catch(error => error);

        await jest.advanceTimersByTimeAsync(1000);

        await expect(settled).resolves.toEqual(expect.any(TimeoutError));
        expect(mockNativeSetTimeout).not.toHaveBeenCalled();
    });
});

describe('插件沙箱用原生计时器（setNativeTimeout / setNativeInterval）', () => {
    beforeEach(() => {
        jest.useFakeTimers();
        mockNativeSetTimeout.mockClear();
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    it('setNativeTimeout 恒走原生 timer，到点只回调一次', () => {
        const cb = jest.fn();
        const id = setNativeTimeout(cb, 50);

        expect(mockNativeSetTimeout).toHaveBeenCalledWith(id, 50);
        jest.advanceTimersByTime(49);
        expect(cb).not.toHaveBeenCalled();
        jest.advanceTimersByTime(1);
        expect(cb).toHaveBeenCalledTimes(1);
        jest.advanceTimersByTime(100);
        expect(cb).toHaveBeenCalledTimes(1);
    });

    it('clearNativeTimeout 撤掉未触发的回调', () => {
        const cb = jest.fn();
        const id = setNativeTimeout(cb, 10);

        clearNativeTimeout(id);
        jest.advanceTimersByTime(100);
        expect(cb).not.toHaveBeenCalled();
    });

    it('非法延时按 0 处理，不把脏值传到原生', () => {
        const cb = jest.fn();

        setNativeTimeout(cb, Number.NaN);
        expect(mockNativeSetTimeout).toHaveBeenCalledWith(
            expect.any(Number),
            0,
        );
        jest.advanceTimersByTime(0);
        expect(cb).toHaveBeenCalledTimes(1);
    });

    it('setNativeInterval 按间隔重复触发，回调内可自清', () => {
        let count = 0;
        const id = setNativeInterval(() => {
            count += 1;
            if (count === 2) {
                clearNativeTimeout(id);
            }
        }, 100);

        jest.advanceTimersByTime(250);
        expect(count).toBe(2);
        jest.advanceTimersByTime(500);
        expect(count).toBe(2);
    });
});
