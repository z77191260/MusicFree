/**
 * 需鉴权封面（如飞牛 NAS）：JS 侧带请求头下载到缓存，UI 直接拿解析后的 file:// 地址渲染
 */
import * as RNFS from '@dr.pogodin/react-native-fs';

import {
    cachedArtworkUri,
    resetArtworkCache,
    resolveArtworkFile,
} from './artworkCache';
import { artworkHeadersOf } from './artworkHeaders';

jest.mock('@dr.pogodin/react-native-fs', () => ({
    CachesDirectoryPath: '/cache',
    downloadFile: jest.fn(),
    mkdir: jest.fn(),
    exists: jest.fn(),
    stat: jest.fn(),
    moveFile: jest.fn(),
    unlink: jest.fn(),
}));
jest.mock('./artworkHeaders', () => ({ artworkHeadersOf: jest.fn() }));

const fs = RNFS as unknown as {
    downloadFile: jest.Mock;
    mkdir: jest.Mock;
    exists: jest.Mock;
    stat: jest.Mock;
    moveFile: jest.Mock;
    unlink: jest.Mock;
};
const mockedHeaders = artworkHeadersOf as jest.MockedFunction<
    typeof artworkHeadersOf
>;

const NAS_HEADERS = { Cookie: 'music-token=t' };

/** 等微任务链推进到条件成立（下载各步骤有 await，不能只等一拍） */
async function flushUntil(check: () => boolean): Promise<void> {
    for (let i = 0; i < 50 && !check(); i += 1) {
        await Promise.resolve();
    }
}

beforeEach(() => {
    resetArtworkCache();
    jest.clearAllMocks();
    mockedHeaders.mockImplementation(url =>
        url?.startsWith('http://nas/') ? NAS_HEADERS : undefined,
    );
    fs.mkdir.mockResolvedValue(undefined);
    fs.exists.mockResolvedValue(false);
    fs.stat.mockResolvedValue({ size: 0 });
    fs.moveFile.mockResolvedValue(undefined);
    fs.unlink.mockResolvedValue(undefined);
    fs.downloadFile.mockReturnValue({
        promise: Promise.resolve({ statusCode: 200, bytesWritten: 1024 }),
    });
});

describe('resolveArtworkFile', () => {
    it('带请求头下载到缓存目录并返回本地 file:// 地址', async () => {
        const uri = await resolveArtworkFile('http://nas/a.jpg');

        expect(uri).toMatch(
            /^file:\/\/\/cache\/authed-artwork\/[0-9a-f]{16}\.img$/,
        );
        expect(fs.mkdir).toHaveBeenCalledWith('/cache/authed-artwork');
        expect(fs.downloadFile).toHaveBeenCalledTimes(1);
        const options = fs.downloadFile.mock.calls[0][0] as {
            fromUrl: string;
            toFile: string;
            headers: Record<string, string>;
        };
        expect(options.fromUrl).toBe('http://nas/a.jpg');
        expect(options.headers).toEqual(NAS_HEADERS);
        expect(options.toFile).toMatch(/\.part$/);
        expect(fs.moveFile).toHaveBeenCalledWith(
            options.toFile,
            (uri as string).slice('file://'.length),
        );
        // 解析完成：内存命中，二次调用不再下载
        expect(cachedArtworkUri('http://nas/a.jpg')).toBe(uri);
        await resolveArtworkFile('http://nas/a.jpg');
        expect(fs.downloadFile).toHaveBeenCalledTimes(1);
    });

    it('磁盘已有缓存文件时直接复用，不重新下载', async () => {
        const uri = await resolveArtworkFile('http://nas/cached.jpg');
        resetArtworkCache();
        fs.exists.mockResolvedValue(true);
        fs.stat.mockResolvedValue({ size: 2048 });
        fs.downloadFile.mockClear();

        await expect(
            resolveArtworkFile('http://nas/cached.jpg'),
        ).resolves.toBe(uri);
        expect(fs.downloadFile).not.toHaveBeenCalled();
    });

    it('下载失败进入冷却，重置后才重试；失败会清掉临时文件', async () => {
        fs.downloadFile.mockReturnValue({
            promise: Promise.resolve({ statusCode: 401, bytesWritten: 0 }),
        });

        await expect(
            resolveArtworkFile('http://nas/broken.jpg'),
        ).resolves.toBeUndefined();
        expect(fs.downloadFile).toHaveBeenCalledTimes(1);
        const options = fs.downloadFile.mock.calls[0][0] as { toFile: string };
        expect(fs.unlink).toHaveBeenCalledWith(options.toFile);

        await expect(
            resolveArtworkFile('http://nas/broken.jpg'),
        ).resolves.toBeUndefined();
        expect(fs.downloadFile).toHaveBeenCalledTimes(1);

        resetArtworkCache();
        fs.downloadFile.mockReturnValue({
            promise: Promise.resolve({ statusCode: 200, bytesWritten: 10 }),
        });
        await expect(
            resolveArtworkFile('http://nas/broken.jpg'),
        ).resolves.toMatch(/^file:\/\//);
        expect(fs.downloadFile).toHaveBeenCalledTimes(2);
    });

    it('同一 URL 并发只下一次，完成后的结果共享', async () => {
        let resolveDownload!: (value: {
            statusCode: number;
            bytesWritten: number;
        }) => void;
        fs.downloadFile.mockReturnValue({
            promise: new Promise(resolve => {
                resolveDownload = resolve;
            }),
        });

        const first = resolveArtworkFile('http://nas/same.jpg');
        const second = resolveArtworkFile('http://nas/same.jpg');
        await flushUntil(() => fs.downloadFile.mock.calls.length > 0);
        expect(fs.downloadFile).toHaveBeenCalledTimes(1);

        resolveDownload({ statusCode: 200, bytesWritten: 100 });
        const [a, b] = await Promise.all([first, second]);
        expect(a).toBe(b);
        expect(a).toMatch(/^file:\/\//);
    });

    it('并发上限 4：第 5 张等前面让出名额后才发请求', async () => {
        const resolvers: ((value: {
            statusCode: number;
            bytesWritten: number;
        }) => void)[] = [];
        fs.downloadFile.mockImplementation(() => ({
            promise: new Promise(resolve => {
                resolvers.push(resolve);
            }),
        }));

        const tasks = [1, 2, 3, 4, 5].map(i =>
            resolveArtworkFile(`http://nas/${i}.jpg`),
        );
        await flushUntil(() => fs.downloadFile.mock.calls.length >= 4);
        expect(fs.downloadFile).toHaveBeenCalledTimes(4);

        resolvers[0]?.({ statusCode: 200, bytesWritten: 10 });
        await flushUntil(() => fs.downloadFile.mock.calls.length === 5);
        expect(fs.downloadFile).toHaveBeenCalledTimes(5);

        while (resolvers.length < 5) {
            await Promise.resolve();
        }
        for (const resolve of resolvers.slice(1)) {
            resolve({ statusCode: 200, bytesWritten: 10 });
        }
        const uris = await Promise.all(tasks);
        expect(uris.every(uri => typeof uri === 'string')).toBe(true);
    });

    it('未登记请求头的普通 URL 不触碰文件系统', async () => {
        await expect(
            resolveArtworkFile('http://other/x.jpg'),
        ).resolves.toBeUndefined();
        expect(fs.mkdir).not.toHaveBeenCalled();
        expect(fs.downloadFile).not.toHaveBeenCalled();
    });
});
