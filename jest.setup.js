/* eslint-env jest */
// 测试环境没有 TurboModule：给 NativeTimer 一个落到 JS setTimeout 的替身，
// 让 infra/timer（含插件沙箱的定时器注入）可直接在单测里跑。
// 需要断言原生计时行为的用例仍可在文件内自行 jest.mock('@/native/specs/NativeTimer', ...) 覆盖
jest.mock('@/native/specs/NativeTimer', () => {
    const listeners = new Set();
    const handles = new Map();
    const emit = id => {
        [...listeners].forEach(cb => cb({ id }));
    };
    return {
        __esModule: true,
        default: {
            setTimeout: (id, ms) => {
                const handle = setTimeout(() => {
                    handles.delete(id);
                    emit(id);
                }, Math.max(0, ms));
                handles.set(id, handle);
            },
            clearTimeout: id => {
                const handle = handles.get(id);
                if (handle !== undefined) {
                    clearTimeout(handle);
                    handles.delete(id);
                }
            },
            onTimerFire: cb => {
                listeners.add(cb);
                return { remove: () => listeners.delete(cb) };
            },
        },
    };
});
