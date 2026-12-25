/**
 * 封面请求头落盘：重启后无需逐条回填也能解析（含本地歌单详情等未在启动回填列表里的来源）
 */
function createStorage(memory: Map<string, unknown>) {
    return {
        getOrCreateMMKV: jest.fn(() => ({})),
        getObject: jest.fn((_mmkv: unknown, key: string) => memory.get(key)),
        setObject: jest.fn(
            (_mmkv: unknown, key: string, value: unknown) => {
                memory.set(key, value);
                return true;
            },
        ),
    };
}

/** 每次调用都拿全新模块实例，模拟一次启动；存储对象由调用方跨启动共享 */
function bootWith(
    storageModule: unknown,
): typeof import('@/utils/artworkHeaders') {
    jest.resetModules();
    jest.doMock('@/infra/storage', () => storageModule);
    let headers: typeof import('@/utils/artworkHeaders') | undefined;
    let installer: typeof import('@/infra/artworkHeadersStore') | undefined;
    jest.isolateModules(() => {
        headers = require('@/utils/artworkHeaders');
        installer = require('@/infra/artworkHeadersStore');
    });
    if (!headers || !installer) {
        throw new Error('加载封面请求头模块失败');
    }
    installer.installArtworkHeadersPersistence();
    return headers;
}

beforeEach(() => {
    jest.useFakeTimers();
});

afterEach(() => {
    jest.dontMock('@/infra/storage');
    jest.useRealTimers();
    jest.resetModules();
});

describe('artworkHeaders 落盘', () => {
    it('装配后登记去抖写入存储，重启后直接恢复', () => {
        const memory = new Map<string, unknown>();
        const headers = { Cookie: 'music-token=persisted' };
        const first = bootWith(createStorage(memory));
        first.rememberArtworkHeaders({
            artwork: 'http://nas/persisted.jpg',
            artworkHeaders: headers,
        });
        // 去抖窗口内还没写
        expect(memory.size).toBe(0);
        jest.advanceTimersByTime(500);
        expect(memory.size).toBe(1);

        const restarted = bootWith(createStorage(memory));
        expect(restarted.artworkHeadersOf('http://nas/persisted.jpg')).toEqual(
            headers,
        );
    });

    it('条目身份随请求头落盘，重启后仍能按平台刷新请求头', async () => {
        const memory = new Map<string, unknown>();
        const oldHeaders = { Cookie: 'music-token=old' };
        const first = bootWith(createStorage(memory));
        first.rememberArtworkHeaders({
            platform: '飞牛音乐',
            id: 'track_1',
            artwork: 'http://nas/owned.jpg',
            artworkHeaders: oldHeaders,
        });
        jest.advanceTimersByTime(500);
        expect(memory.has('owners.v1')).toBe(true);

        const restarted = bootWith(createStorage(memory));
        restarted.setArtworkHeadersRefresher(async () => ({
            Cookie: 'music-token=new',
        }));
        await expect(
            restarted.refreshArtworkHeaders('http://nas/owned.jpg'),
        ).resolves.toEqual({ Cookie: 'music-token=new' });
        expect(restarted.artworkHeadersOf('http://nas/owned.jpg')).toEqual({
            Cookie: 'music-token=new',
        });
    });

    it('落盘内容损坏时跳过坏条目，仍能登记新封面', () => {
        const memory = new Map<string, unknown>([
            [
                'byUrl.v1',
                [
                    ['http://nas/good.jpg', { Cookie: 'music-token=old' }],
                    ['http://nas/bad.jpg', { Cookie: 123 }],
                    'not-an-entry',
                ],
            ],
        ]);
        const headers = bootWith(createStorage(memory));
        expect(headers.artworkHeadersOf('http://nas/good.jpg')).toEqual({
            Cookie: 'music-token=old',
        });
        expect(headers.artworkHeadersOf('http://nas/bad.jpg')).toBeUndefined();

        headers.rememberArtworkHeaders({
            artwork: 'http://nas/fresh.jpg',
            artworkHeaders: { Cookie: 'music-token=fresh' },
        });
        expect(headers.artworkHeadersOf('http://nas/fresh.jpg')).toEqual({
            Cookie: 'music-token=fresh',
        });
    });

    it('存储抛错时退化为内存表，不影响封面登记与读取', () => {
        const storage = {
            getOrCreateMMKV: () => {
                throw new Error('storage unavailable');
            },
            getObject: jest.fn(),
            setObject: jest.fn(),
        };
        const headers = bootWith(storage);
        headers.rememberArtworkHeaders({
            artwork: 'http://nas/memory-only.jpg',
            artworkHeaders: { Cookie: 'music-token=mem' },
        });
        expect(headers.artworkHeadersOf('http://nas/memory-only.jpg')).toEqual(
            { Cookie: 'music-token=mem' },
        );
        expect(() => jest.advanceTimersByTime(500)).not.toThrow();
        expect(storage.setObject).not.toHaveBeenCalled();
    });
});
