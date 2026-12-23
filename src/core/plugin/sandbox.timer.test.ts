/**
 * 插件沙箱定时器单测：插件里的 setTimeout / clearTimeout 必须走 NativeTimer（后台可靠），
 * 不能落到全局 JS 定时器（App 退后台会被宿主暂停，回前台才补发 → 后台切歌久等）
 */
const mockNativeSetTimeout = jest.fn();
const mockNativeClearTimeout = jest.fn();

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
                mockNativeClearTimeout(id);
                const handle = handles.get(id);
                if (handle !== undefined) {
                    clearTimeout(handle);
                    handles.delete(id);
                }
            },
        },
    };
});
jest.mock('cheerio', () => ({}));
jest.mock('webdav', () => ({}));
jest.mock('@/infra/device', () => ({
    appVersion: '1.0.0-test',
    os: 'android',
}));

import { compile, createSandboxEnv } from './sandbox';

import type { MusicItem } from '@/types';

describe('插件沙箱定时器：恒走原生计时器（后台不被宿主暂停）', () => {
    beforeEach(() => {
        jest.useFakeTimers();
        mockNativeSetTimeout.mockClear();
        mockNativeClearTimeout.mockClear();
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    it('插件内 setTimeout 走原生计时器，额外实参透传', async () => {
        const { definition } = compile(
            `
            module.exports = {
                platform: 'timer-test',
                async getMediaSource() {
                    const got = await new Promise(resolve => {
                        setTimeout((a, b) => resolve(a + ':' + b), 120, 'x', 2);
                    });
                    return { url: 'https://example.com/' + got };
                },
            };
            `,
            createSandboxEnv(() => ({})),
        );

        const pending = definition.getMediaSource!({} as MusicItem, 'standard');
        expect(mockNativeSetTimeout).toHaveBeenCalledTimes(1);

        await jest.advanceTimersByTimeAsync(120);
        await expect(pending).resolves.toEqual({
            url: 'https://example.com/x:2',
        });
    });

    it('插件内 clearTimeout 撤销的是原生计时器', () => {
        const { definition } = compile(
            `
            module.exports = {
                platform: 'timer-test',
                getTopLists() {
                    const id = setTimeout(() => { throw new Error('不应触发'); }, 500);
                    clearTimeout(id);
                    return [];
                },
            };
            `,
            createSandboxEnv(() => ({})),
        );

        definition.getTopLists!();
        expect(mockNativeSetTimeout).toHaveBeenCalledTimes(1);
        expect(mockNativeClearTimeout).toHaveBeenCalledTimes(1);
    });
});
