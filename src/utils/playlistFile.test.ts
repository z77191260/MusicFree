/**
 * 歌单文件纯函数单测：格式识别、M3U / PLS / WPL 解析、M3U8 生成、本地库匹配与远端流生成
 */
import {
    buildM3u8,
    detectPlaylistFormat,
    parseM3u,
    parsePls,
    parsePlaylistFile,
    parseWpl,
    resolvePlaylistEntries,
    streamItemFromUrl,
} from './playlistFile';

import type { MusicItem } from '@/types';

function localItem(id: string, path: string): MusicItem {
    return {
        platform: '本地',
        id,
        title: `Track ${id}`,
        artist: 'Artist',
        album: 'Album',
        artwork: '',
        duration: 200,
        url: `file://${path}`,
    };
}

describe('detectPlaylistFormat', () => {
    it('按扩展名优先识别', () => {
        expect(detectPlaylistFormat('a.m3u')).toBe('m3u');
        expect(detectPlaylistFormat('a.M3U8')).toBe('m3u');
        expect(detectPlaylistFormat('a.pls')).toBe('pls');
        expect(detectPlaylistFormat('a.wpl')).toBe('wpl');
    });

    it('无扩展名时按内容嗅探', () => {
        expect(detectPlaylistFormat('list', '[playlist]\nFile1=x')).toBe('pls');
        expect(
            detectPlaylistFormat('list', '<?xml version="1.0"?><smil></smil>'),
        ).toBe('wpl');
        expect(detectPlaylistFormat('list', '#EXTM3U\n/a.mp3')).toBe('m3u');
        expect(detectPlaylistFormat('list', 'http://x/a.mp3')).toBe('m3u');
        expect(detectPlaylistFormat('list', 'hello world')).toBeNull();
    });
});

describe('parseM3u', () => {
    it('解析 EXTINF 时长与歌手 - 标题，忽略注释与空行', () => {
        const text = [
            '\uFEFF#EXTM3U',
            '#EXTINF:245,Artist - Song',
            'http://host/a.mp3',
            '',
            '# a comment',
            '#EXTINF:-1,Only Title',
            '/music/b.flac',
            '/music/c.wav',
        ].join('\r\n');
        expect(parseM3u(text)).toEqual([
            {
                location: 'http://host/a.mp3',
                artist: 'Artist',
                title: 'Song',
                duration: 245,
            },
            { location: '/music/b.flac', title: 'Only Title' },
            { location: '/music/c.wav' },
        ]);
    });
});

describe('parsePls', () => {
    it('按序号配对 File/Title/Length，忽略头部与注释，末尾按序号排序', () => {
        const text = [
            '[playlist]',
            'NumberOfEntries=2',
            'File2=/music/b.mp3',
            'Title2=Artist2 - Song2',
            'Length2=180',
            'File1=/music/a.mp3',
            'Title1=Song1',
            'Length1=-1',
            '; comment',
        ].join('\n');
        expect(parsePls(text)).toEqual([
            { location: '/music/a.mp3', title: 'Song1' },
            {
                location: '/music/b.mp3',
                artist: 'Artist2',
                title: 'Song2',
                duration: 180,
            },
        ]);
    });
});

describe('parseWpl', () => {
    it('提取 media 的 src 与 trackTitle，并解码 XML 实体', () => {
        const text =
            '<smil><body><seq>' +
            '<media src="file:///m/a&amp;b.mp3" trackTitle="A &lt;B&gt;"/>' +
            "<media src='/m/c.mp3'/>" +
            '</seq></body></smil>';
        expect(parseWpl(text)).toEqual([
            { location: 'file:///m/a&b.mp3', title: 'A <B>' },
            { location: '/m/c.mp3' },
        ]);
        expect(parsePlaylistFile('wpl', text)).toHaveLength(2);
    });
});

describe('buildM3u8', () => {
    it('输出 UTF-8 扩展 M3U：#EXTM3U、EXTINF 与位置，非法时长写 -1', () => {
        const text = buildM3u8([
            {
                location: '/music/a.mp3',
                title: 'Song',
                artist: 'Artist',
                duration: 245.4,
            },
            {
                location: 'http://host/stream',
                title: '',
                artist: '',
            },
        ]);
        expect(text).toBe(
            '#EXTM3U\n' +
                '#EXTINF:245,Artist - Song\n' +
                '/music/a.mp3\n' +
                '#EXTINF:-1,Unknown\n' +
                'http://host/stream\n',
        );
    });
});

describe('streamItemFromUrl', () => {
    it('由 URL 生成直链曲目：标题优先条目标题，否则取末段文件名', () => {
        const item = streamItemFromUrl('http://host/radio/My%20Stream.mp3?x=1');
        expect(item.platform).toBe('网络电台');
        expect(item.title).toBe('My Stream.mp3');
        expect(item.url).toBe('http://host/radio/My%20Stream.mp3?x=1');
        expect(item.duration).toBe(0);
        const named = streamItemFromUrl('http://host/live', {
            title: 'Jazz FM',
            artist: 'Station',
            duration: 30,
        });
        expect(named.title).toBe('Jazz FM');
        expect(named.artist).toBe('Station');
        expect(named.duration).toBe(30);
    });
});

describe('resolvePlaylistEntries', () => {
    const a = localItem('a', '/music/a.mp3');
    const b = localItem('b', '/music/sub/b.mp3');
    const dupBase1 = localItem('d1', '/one/same.mp3');
    const dupBase2 = localItem('d2', '/two/same.mp3');
    const library = [a, b, dupBase1, dupBase2];

    it('精确路径、小写路径与唯一文件名兜底命中本地库', () => {
        const result = resolvePlaylistEntries(
            [
                { location: '/music/a.mp3' },
                { location: 'file:///music/sub/b.mp3' },
                { location: 'A.MP3' },
                { location: '/missing/x.mp3' },
                { location: '/x/same.mp3' },
            ],
            library,
        );
        expect(result.items.map(item => item.id)).toEqual(['a', 'b']);
        expect(result.missing).toBe(2);
        expect(result.streams).toBe(0);
    });

    it('http(s) 条目生成远端流；结果按 mediaKey 去重保首条', () => {
        const result = resolvePlaylistEntries(
            [
                { location: 'http://host/live.mp3', title: 'Live' },
                { location: 'https://host/live.mp3', title: 'Live 2' },
                { location: 'http://host/live.mp3', title: 'Dup' },
                { location: '/music/a.mp3' },
                { location: '/music/a.mp3' },
            ],
            library,
        );
        expect(result.items.map(item => item.title)).toEqual([
            'Live',
            'Live 2',
            'Track a',
        ]);
        expect(result.streams).toBe(3);
        expect(result.missing).toBe(0);
    });
});
