/**
 * 需鉴权封面的解析 hook：pending / 成功换本地 / 失败保留原 URL 与请求头 / 命中缓存直接起步 / 换 URL 重置
 */
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import {
    cachedArtworkUri,
    resolveArtworkFile,
} from '@/utils/artworkCache';
import {
    artworkHeadersOf,
    artworkOwnerOf,
    getArtworkHeadersVersion,
    subscribeArtworkHeaders,
} from '@/utils/artworkHeaders';

import { type ResolvedArtwork, useResolvedArtwork } from './useResolvedArtwork';

jest.mock('@/utils/artworkCache', () => ({
    cachedArtworkUri: jest.fn(),
    resolveArtworkFile: jest.fn(),
}));
jest.mock('@/utils/artworkHeaders', () => ({
    artworkHeadersOf: jest.fn(),
    artworkOwnerOf: jest.fn(),
    subscribeArtworkHeaders: jest.fn(() => () => undefined),
    getArtworkHeadersVersion: jest.fn(() => 0),
}));

const mockedCached = cachedArtworkUri as jest.MockedFunction<
    typeof cachedArtworkUri
>;
const mockedResolve = resolveArtworkFile as jest.MockedFunction<
    typeof resolveArtworkFile
>;
const mockedHeaders = artworkHeadersOf as jest.MockedFunction<
    typeof artworkHeadersOf
>;
const mockedSubscribe = subscribeArtworkHeaders as jest.Mock;
const mockedGetVersion = getArtworkHeadersVersion as jest.Mock;
const mockedOwner = artworkOwnerOf as jest.MockedFunction<
    typeof artworkOwnerOf
>;

const HEADERS = { Cookie: 'music-token=t' };
const FRESH_HEADERS = { Cookie: 'music-token=fresh' };
const NAS_A = 'http://nas/a.jpg';
const NAS_B = 'http://nas/b.jpg';

function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(r => {
        resolve = r;
    });
    return { promise, resolve };
}

let latest: ResolvedArtwork | undefined;
function Probe({ url }: { url?: string }) {
    latest = useResolvedArtwork(url);
    return null;
}

let renderer: ReactTestRenderer | undefined;
let headerListeners: (() => void)[] = [];
let headersVersion = 0;
let headerOverrides = new Map<string, Record<string, string>>();

function render(url?: string): void {
    act(() => {
        if (renderer) {
            renderer.update(<Probe url={url} />);
        } else {
            renderer = create(<Probe url={url} />);
        }
    });
}

/** 模拟请求头表换头（令牌刷新）：更新快照与版本并通知订阅方 */
function refreshHeaders(overrides: Map<string, Record<string, string>>): void {
    headerOverrides = overrides;
    headersVersion += 1;
    act(() => {
        headerListeners.forEach(listener => listener());
    });
}

beforeEach(() => {
    jest.clearAllMocks();
    headerListeners = [];
    headersVersion = 0;
    headerOverrides = new Map();
    mockedCached.mockReturnValue(undefined);
    mockedOwner.mockReturnValue(undefined);
    mockedSubscribe.mockImplementation((listener: () => void) => {
        headerListeners.push(listener);
        return () => {
            headerListeners = headerListeners.filter(l => l !== listener);
        };
    });
    mockedGetVersion.mockImplementation(() => headersVersion);
    mockedHeaders.mockImplementation(url => {
        if (url === NAS_A || url === NAS_B) {
            return headerOverrides.get(url) ?? HEADERS;
        }
        return undefined;
    });
});

afterEach(() => {
    act(() => renderer?.unmount());
    renderer = undefined;
    latest = undefined;
});

describe('useResolvedArtwork', () => {
    it('普通 URL 原样透传，不触发下载', () => {
        render('https://plain/a.jpg');

        expect(latest).toEqual({
            uri: 'https://plain/a.jpg',
            pending: false,
            failed: false,
        });
        expect(mockedResolve).not.toHaveBeenCalled();
    });

    it('无 URL 时返回空闲态', () => {
        render(undefined);

        expect(latest).toEqual({ pending: false, failed: false });
    });

    it('需鉴权封面解析中标记 pending，完成后改拿本地文件', async () => {
        const d = deferred<string | undefined>();
        mockedResolve.mockReturnValue(d.promise);
        render(NAS_A);

        expect(latest).toEqual({
            uri: NAS_A,
            headers: HEADERS,
            pending: true,
            failed: false,
        });

        await act(async () => {
            d.resolve('file:///cache/a.img');
        });
        expect(latest).toEqual({
            uri: 'file:///cache/a.img',
            pending: false,
            failed: false,
        });
    });

    it('本地解析失败保留原 URL 与请求头，交给图片层再试 / 兜底', async () => {
        const d = deferred<string | undefined>();
        mockedResolve.mockReturnValue(d.promise);
        render(NAS_A);

        await act(async () => {
            d.resolve(undefined);
        });
        expect(latest).toEqual({
            uri: NAS_A,
            headers: HEADERS,
            pending: false,
            failed: true,
        });
    });

    it('请求头刷新换新后，失败过的封面自动用新头重试并改拿本地文件', async () => {
        const first = deferred<string | undefined>();
        const retry = deferred<string | undefined>();
        mockedResolve
            .mockReturnValueOnce(first.promise)
            .mockReturnValueOnce(retry.promise);
        render(NAS_A);

        await act(async () => {
            first.resolve(undefined);
        });
        expect(latest).toEqual({
            uri: NAS_A,
            headers: HEADERS,
            pending: false,
            failed: true,
        });

        refreshHeaders(new Map([[NAS_A, FRESH_HEADERS]]));
        expect(mockedResolve).toHaveBeenCalledTimes(2);
        expect(latest).toEqual({
            uri: NAS_A,
            headers: FRESH_HEADERS,
            pending: true,
            failed: false,
        });

        await act(async () => {
            retry.resolve('file:///cache/a-fresh.img');
        });
        expect(latest).toEqual({
            uri: 'file:///cache/a-fresh.img',
            pending: false,
            failed: false,
        });
    });

    it('请求头刷新但请求头引用未变时，不重复下载已失败的同一条封面', async () => {
        mockedResolve.mockResolvedValue(undefined);
        render(NAS_A);
        await act(async () => {
            await Promise.resolve();
        });
        expect(mockedResolve).toHaveBeenCalledTimes(1);
        expect(latest?.failed).toBe(true);

        refreshHeaders(new Map());
        expect(mockedResolve).toHaveBeenCalledTimes(1);
        expect(latest?.failed).toBe(true);
    });

    it('内存缓存命中时直接以本地文件起步，不再下载', () => {
        mockedCached.mockReturnValue('file:///cache/hit.img');
        render(NAS_A);

        expect(latest).toEqual({
            uri: 'file:///cache/hit.img',
            pending: false,
            failed: false,
        });
        expect(mockedResolve).not.toHaveBeenCalled();
    });

    it('切歌换 URL 立即重置，不沿用上一张的本地文件', async () => {
        const first = deferred<string | undefined>();
        const second = deferred<string | undefined>();
        mockedResolve.mockImplementation(url =>
            url === NAS_A ? first.promise : second.promise,
        );

        render(NAS_A);
        await act(async () => {
            first.resolve('file:///cache/a.img');
        });
        expect(latest?.uri).toBe('file:///cache/a.img');

        render(NAS_B);
        expect(latest).toEqual({
            uri: NAS_B,
            headers: HEADERS,
            pending: true,
            failed: false,
        });

        await act(async () => {
            second.resolve('file:///cache/b.img');
        });
        expect(latest).toEqual({
            uri: 'file:///cache/b.img',
            pending: false,
            failed: false,
        });
    });
});
