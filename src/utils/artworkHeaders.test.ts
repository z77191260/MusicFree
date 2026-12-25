import {
    artworkHeadersOf,
    hydrateArtworkHeaders,
    rememberArtworkHeaders,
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
