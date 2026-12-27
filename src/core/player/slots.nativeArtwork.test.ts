/**
 * 需鉴权封面的原生显示：飞牛等 NAS 封面要带 Cookie 才能取，原生 Media3 的 BitmapLoader 不会带请求头，
 * 直接拿 URL 去拉会 401 → 通知栏 / 锁屏 / 桌面小组件只能落占位图。
 * 改由 JS 侧把带请求头下载好的 file:// 换给原生（updateMeta）。
 */
const mockNative = { playWhenReady: false, stopped: false, state: 'idle' };

const mockResolveArtworkFile = jest.fn();
const mockCachedArtworkUri = jest.fn();

jest.mock('@/utils/artworkCache', () => ({
    resolveArtworkFile: (url: string) => mockResolveArtworkFile(url),
    cachedArtworkUri: (url: string | undefined) => mockCachedArtworkUri(url),
}));

jest.mock('@/infra/device', () => ({ os: 'android' }));
jest.mock('@/native/audioEngine', () => ({
    audioEngine: {
        setup: jest.fn(async () => undefined),
        setAudio: jest.fn(
            async (_item: unknown, autoPlay: boolean, _next: unknown) => {
                mockNative.playWhenReady = autoPlay;
                mockNative.stopped = false;
                mockNative.state = autoPlay ? 'playing' : 'paused';
            },
        ),
        setNext: jest.fn(async () => undefined),
        updateMeta: jest.fn(async () => undefined),
        reset: jest.fn(async () => undefined),
        play: jest.fn(async () => undefined),
        pause: jest.fn(async () => undefined),
        stop: jest.fn(async () => undefined),
        getPlayWhenReady: jest.fn(
            async () => mockNative.playWhenReady && !mockNative.stopped,
        ),
        getState: jest.fn(async () => mockNative.state),
        seekTo: jest.fn(async () => undefined),
        setRate: jest.fn(async () => undefined),
        setSourceResolver: jest.fn(() => () => undefined),
        onAudioEnd: jest.fn(() => () => undefined),
        onStarted: jest.fn(() => () => undefined),
        onError: jest.fn(() => () => undefined),
        onEmbeddedArtwork: jest.fn(() => () => undefined),
        onRemote: jest.fn(() => () => undefined),
        onStateChange: jest.fn(() => () => undefined),
        onProgress: jest.fn(() => () => undefined),
    },
    AudioErrorCode: {
        Source: 'E_SOURCE',
        Unsupported: 'E_UNSUPPORTED',
        Resolve: 'E_RESOLVE',
        Decode: 'E_DECODE',
        Unknown: 'E_UNKNOWN',
    },
    isStoppedRejection: (e: unknown) =>
        (e as { code?: unknown } | null)?.code === 'E_STOPPED',
    PlaybackState: {
        Idle: 'idle',
        Playing: 'playing',
        Paused: 'paused',
        Stopped: 'stopped',
    },
    RemoteCommand: {
        Next: 'next',
        Prev: 'prev',
        Stop: 'stop',
        Play: 'play',
        Pause: 'pause',
    },
    StreamType: { Progressive: 'progressive', Hls: 'hls', Dash: 'dash' },
}));
jest.mock('@/infra/timer', () => ({
    delay: () => new Promise<void>(() => undefined),
}));
jest.mock('./sourceCache', () => ({
    sourceCacheKey: (item: { platform: string; id: string }, quality: string) =>
        `${item.platform}:${item.id}:${quality}`,
}));

import { audioEngine } from '@/native/audioEngine';
import { rememberArtworkHeaders } from '@/utils/artworkHeaders';

import { PlayQueue } from './queue';
import { SlotController } from './slots';
import { RepeatMode } from './types';

import type { SlotHooks } from './slots';
import type { SourceResolver } from './sourceResolver';
import type { MusicItem } from '@/types';

const engine = audioEngine as jest.Mocked<typeof audioEngine>;

const COVER_URL = 'http://nas.local:5666/api/v1/static/cover?coverId=abc&size=600';
const FILE_URI = 'file:///caches/authed-artwork/abc.img';

function makeController(items: MusicItem[]) {
    const queue = new PlayQueue();
    queue.replace(items);
    const hooks: SlotHooks = {
        getRepeatMode: () => RepeatMode.Queue,
        getPreferredQuality: () => 'standard',
        stopOnError: () => false,
        onCurrentChange: jest.fn(),
        onPlaybackStarted: jest.fn(),
        onEmbeddedArtwork: jest.fn(),
        onStateChange: jest.fn(),
        onProgress: jest.fn(),
        onPauseAfterCurrentChange: jest.fn(),
        onError: jest.fn(),
    };
    const controller = new SlotController({
        resolver: {} as SourceResolver,
        cache: {
            getStreamType: () => undefined,
            invalidate: jest.fn(),
        } as never,
        queue,
        hooks,
    });
    return { controller };
}

const authTrack = (id: string, artwork = COVER_URL): MusicItem =>
    ({
        platform: 'feiniu',
        id,
        title: `曲 ${id}`,
        artwork,
    } as MusicItem);

async function flush(): Promise<void> {
    for (let i = 0; i < 20; i++) {
        await Promise.resolve();
    }
}

beforeEach(() => {
    jest.clearAllMocks();
    mockResolveArtworkFile.mockResolvedValue(undefined);
    mockCachedArtworkUri.mockReturnValue(undefined);
});

describe('SlotController 需鉴权封面的原生显示', () => {
    it('带请求头的封面解析成本地文件后，再 updateMeta 把 file:// 换给原生', async () => {
        rememberArtworkHeaders({
            platform: 'feiniu',
            id: 'a',
            artwork: COVER_URL,
            artworkHeaders: { Cookie: 'music-token=test' },
        });
        mockResolveArtworkFile.mockResolvedValue(FILE_URI);
        const { controller } = makeController([authTrack('a')]);

        await controller.play(authTrack('a'));
        expect(engine.setAudio.mock.calls.at(-1)?.[0]).toMatchObject({
            artwork: COVER_URL,
        });
        await flush();
        expect(mockResolveArtworkFile).toHaveBeenCalledWith(COVER_URL);
        expect(engine.updateMeta.mock.calls.at(-1)?.[0]).toMatchObject({
            artwork: FILE_URI,
        });
    });

    it('已有本地缓存命中时，下发给原生时直接用 file://', async () => {
        rememberArtworkHeaders({
            platform: 'feiniu',
            id: 'b',
            artwork: COVER_URL,
            artworkHeaders: { Cookie: 'music-token=test' },
        });
        mockCachedArtworkUri.mockReturnValue(FILE_URI);
        const { controller } = makeController([authTrack('b')]);

        await controller.play(authTrack('b'));
        expect(engine.setAudio.mock.calls.at(-1)?.[0]).toMatchObject({
            artwork: FILE_URI,
        });
        expect(mockResolveArtworkFile).not.toHaveBeenCalled();
    });

    it('普通封面 URL（无请求头）不触发本地解析', async () => {
        const { controller } = makeController([authTrack('c', 'https://cdn/x.jpg')]);

        await controller.play(authTrack('c', 'https://cdn/x.jpg'));
        await flush();
        expect(mockResolveArtworkFile).not.toHaveBeenCalled();
        expect(engine.updateMeta).not.toHaveBeenCalled();
    });

    it('解析期间已切歌：迟到的本地文件不会裁到新曲上', async () => {
        rememberArtworkHeaders({
            platform: 'feiniu',
            id: 'd',
            artwork: COVER_URL,
            artworkHeaders: { Cookie: 'music-token=test' },
        });
        let resolveArt: (uri: string | undefined) => void = () => undefined;
        mockResolveArtworkFile.mockImplementation(
            () =>
                new Promise<string | undefined>(r => {
                    resolveArt = r;
                }),
        );
        const { controller } = makeController([authTrack('d'), authTrack('e', 'https://cdn/e.jpg')]);

        await controller.play(authTrack('d'));
        await controller.play(authTrack('e', 'https://cdn/e.jpg'));
        resolveArt(FILE_URI);
        await flush();

        expect(engine.updateMeta).not.toHaveBeenCalledWith(
            expect.objectContaining({ artwork: FILE_URI }),
        );
    });
});
