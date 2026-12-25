import {
    artworkHeadersOf,
    artworkOwnerOf,
    getArtworkHeadersVersion,
    hydrateArtworkHeaders,
    refreshArtworkHeaders,
    rememberArtworkHeaders,
    setArtworkHeadersRefresher,
    subscribeArtworkHeaders,
} from './artworkHeaders';

describe('artworkHeaders 封面请求头登记', () => {
    it('登记 artwork / avatar / coverImg 三类字段对应的 URL', () => {
        const headers = { Cookie: 'music-token=abc' };
        rememberArtworkHeaders({
            platform: '飞牛音乐',
            id: '1',
            artwork: 'http://nas/music/api/v1/static/cover?coverId=album_1',
            avatar: 'http://nas/music/api/v1/static/cover?coverId=artist_1',
            coverImg: 'http://nas/music/api/v1/static/cover?coverId=album_2',
            artworkHeaders: headers,
        });
        expect(
            artworkHeadersOf(
                'http://nas/music/api/v1/static/cover?coverId=album_1',
            ),
        ).toEqual(headers);
        expect(
            artworkHeadersOf(
                'http://nas/music/api/v1/static/cover?coverId=artist_1',
            ),
        ).toEqual(headers);
        expect(
            artworkHeadersOf(
                'http://nas/music/api/v1/static/cover?coverId=album_2',
            ),
        ).toEqual(headers);
    });

    it('未登记 URL、空 URL、非串值请求头都返回 undefined / 不登记', () => {
        expect(artworkHeadersOf(undefined)).toBeUndefined();
        expect(artworkHeadersOf('')).toBeUndefined();
        expect(artworkHeadersOf('http://other/x.jpg')).toBeUndefined();

        rememberArtworkHeaders({
            artwork: 'http://nas/invalid-headers.jpg',
            artworkHeaders: { Cookie: 123 },
        });
        rememberArtworkHeaders({
            artwork: 'http://nas/array-headers.jpg',
            artworkHeaders: ['Cookie'],
        });
        rememberArtworkHeaders({
            artwork: 'http://nas/empty-headers.jpg',
            artworkHeaders: {},
        });
        expect(artworkHeadersOf('http://nas/invalid-headers.jpg')).toBeUndefined();
        expect(artworkHeadersOf('http://nas/array-headers.jpg')).toBeUndefined();
        expect(artworkHeadersOf('http://nas/empty-headers.jpg')).toBeUndefined();
        expect(() => rememberArtworkHeaders(null)).not.toThrow();
    });

    it('hydrateArtworkHeaders 批量登记历史 / 收藏 / 队列里的持久化条目', () => {
        const headers = { Cookie: 'music-token=restored' };
        hydrateArtworkHeaders([
            { artwork: 'http://nas/history-1.jpg', artworkHeaders: headers },
            { title: '无请求头' },
            { artwork: 'http://nas/queue-1.jpg', artworkHeaders: headers },
        ]);
        expect(artworkHeadersOf('http://nas/history-1.jpg')).toEqual(headers);
        expect(artworkHeadersOf('http://nas/queue-1.jpg')).toEqual(headers);
    });

    it('超过容量上限时淘汰最旧登记项', () => {
        const headers = { Cookie: 'music-token=lru' };
        for (let i = 0; i < 2001; i++) {
            rememberArtworkHeaders({
                artwork: `http://nas/lru-${i}.jpg`,
                artworkHeaders: headers,
            });
        }
        expect(artworkHeadersOf('http://nas/lru-0.jpg')).toBeUndefined();
        expect(artworkHeadersOf('http://nas/lru-2000.jpg')).toEqual(headers);
    });
});

describe('artworkHeaders 条目身份与令牌刷新', () => {
    afterEach(() => {
        setArtworkHeadersRefresher(null);
    });

    it('登记请求头时同时记下条目身份（platform + 字符串化后的 id）', () => {
        rememberArtworkHeaders({
            platform: '身份平台',
            id: 42,
            artwork: 'http://nas/owner.jpg',
            artworkHeaders: { Cookie: 'music-token=owner' },
        });
        expect(artworkOwnerOf('http://nas/owner.jpg')).toEqual({
            platform: '身份平台',
            id: '42',
        });
        expect(artworkOwnerOf('http://nas/unknown-owner.jpg')).toBeUndefined();
        // 普通图源（无请求头、表里也没有该 URL）不登记身份，避免撑大身份表
        rememberArtworkHeaders({
            platform: '普通平台',
            id: 'plain',
            artwork: 'http://other/plain.jpg',
        });
        expect(artworkOwnerOf('http://other/plain.jpg')).toBeUndefined();
    });

    it('刷新成功后同平台所有已登记封面一起换新，并通知订阅者', async () => {
        const platform = '刷新平台';
        const oldHeaders = { Cookie: 'music-token=old' };
        rememberArtworkHeaders({
            platform,
            id: 'a',
            artwork: 'http://nas/refresh-1.jpg',
            artworkHeaders: oldHeaders,
        });
        rememberArtworkHeaders({
            platform,
            id: 'b',
            artwork: 'http://nas/refresh-2.jpg',
            artworkHeaders: oldHeaders,
        });
        rememberArtworkHeaders({
            platform: '别的平台',
            id: 'c',
            artwork: 'http://nas/other-platform.jpg',
            artworkHeaders: { Cookie: 'music-token=other' },
        });
        const refresher = jest.fn(async () => ({ Cookie: 'music-token=new' }));
        setArtworkHeadersRefresher(refresher);
        const listener = jest.fn();
        const unsubscribe = subscribeArtworkHeaders(listener);
        try {
            const versionBefore = getArtworkHeadersVersion();
            await expect(
                refreshArtworkHeaders('http://nas/refresh-1.jpg'),
            ).resolves.toEqual({ Cookie: 'music-token=new' });
            expect(refresher).toHaveBeenCalledTimes(1);
            expect(artworkHeadersOf('http://nas/refresh-1.jpg')).toEqual({
                Cookie: 'music-token=new',
            });
            expect(artworkHeadersOf('http://nas/refresh-2.jpg')).toEqual({
                Cookie: 'music-token=new',
            });
            expect(
                artworkHeadersOf('http://nas/other-platform.jpg'),
            ).toEqual({ Cookie: 'music-token=other' });
            await Promise.resolve();
            expect(getArtworkHeadersVersion()).toBeGreaterThan(versionBefore);
            expect(listener).toHaveBeenCalled();
        } finally {
            unsubscribe();
        }
    });

    it('同平台并发刷新共用一次请求；缺身份 / 缺刷新器 / 刷新失败返回 undefined', async () => {
        const platform = '并发平台';
        const oldHeaders = { Cookie: 'music-token=old' };
        rememberArtworkHeaders({
            platform,
            id: '1',
            artwork: 'http://nas/concurrent-1.jpg',
            artworkHeaders: oldHeaders,
        });
        rememberArtworkHeaders({
            platform,
            id: '2',
            artwork: 'http://nas/concurrent-2.jpg',
            artworkHeaders: oldHeaders,
        });
        let resolveFresh!: (value: Record<string, string>) => void;
        const refresher = jest.fn(
            () =>
                new Promise<Record<string, string>>(resolve => {
                    resolveFresh = resolve;
                }),
        );
        setArtworkHeadersRefresher(refresher);
        const first = refreshArtworkHeaders('http://nas/concurrent-1.jpg');
        const second = refreshArtworkHeaders('http://nas/concurrent-2.jpg');
        expect(refresher).toHaveBeenCalledTimes(1);
        resolveFresh({ Cookie: 'music-token=new' });
        await expect(Promise.all([first, second])).resolves.toEqual([
            { Cookie: 'music-token=new' },
            { Cookie: 'music-token=new' },
        ]);
        expect(refresher).toHaveBeenCalledTimes(1);

        setArtworkHeadersRefresher(null);
        await expect(
            refreshArtworkHeaders('http://nas/concurrent-1.jpg'),
        ).resolves.toBeUndefined();
        await expect(
            refreshArtworkHeaders('http://nas/no-owner.jpg'),
        ).resolves.toBeUndefined();
        await expect(refreshArtworkHeaders('')).resolves.toBeUndefined();

        setArtworkHeadersRefresher(async () => {
            throw new Error('refresh failed');
        });
        await expect(
            refreshArtworkHeaders('http://nas/concurrent-1.jpg'),
        ).resolves.toBeUndefined();
        expect(artworkHeadersOf('http://nas/concurrent-1.jpg')).toEqual({
            Cookie: 'music-token=new',
        });
    });
});
