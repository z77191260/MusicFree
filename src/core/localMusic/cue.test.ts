import { parseCueSheet, parseCueTime } from './cue';
import { decodeCueId, encodeCueId } from './cueItem';

describe('parseCueTime', () => {
    it('解析 mm:ss:ff（75 帧/秒）', () => {
        expect(parseCueTime('00:00:00')).toBe(0);
        expect(parseCueTime('01:02:00')).toBe(62000);
        expect(parseCueTime('00:01:38')).toBe(1507);
        expect(parseCueTime('03:45')).toBe(225000);
    });

    it('拒绝非法时间', () => {
        expect(parseCueTime('00:75:00')).toBeNull();
        expect(parseCueTime('aa:bb')).toBeNull();
        expect(parseCueTime('00:00:75')).toBeNull();
    });
});

describe('parseCueSheet', () => {
    it('整轨多曲：标题 / 艺术家 / 区间', () => {
        const text = [
            'REM GENRE "Rock"',
            'PERFORMER "Album Artist"',
            'TITLE "Demo Album"',
            'FILE "album.flac" WAVE',
            '  TRACK 01 AUDIO',
            '    TITLE "First"',
            '    PERFORMER "Singer A"',
            '    INDEX 01 00:00:00',
            '  TRACK 02 AUDIO',
            '    TITLE "Second"',
            '    INDEX 01 03:20:00',
            '  TRACK 03 AUDIO',
            '    TITLE "Third"',
            '    INDEX 01 05:10:50',
        ].join('\n');
        const sheet = parseCueSheet(text);
        expect(sheet).not.toBeNull();
        expect(sheet?.album).toBe('Demo Album');
        expect(sheet?.performer).toBe('Album Artist');
        expect(sheet?.genre).toBe('Rock');
        expect(sheet?.tracks).toHaveLength(3);
        expect(sheet?.tracks[0]).toMatchObject({
            number: 1,
            title: 'First',
            performer: 'Singer A',
            startMs: 0,
            endMs: 200000,
            file: 'album.flac',
        });
        expect(sheet?.tracks[1]?.startMs).toBe(200000);
        expect(sheet?.tracks[1]?.performer).toBe('');
        expect(sheet?.tracks[2]?.endMs).toBeNull();
    });

    it('多 FILE：各自独立区间的末曲 end 为 null', () => {
        const text = [
            'PERFORMER "X"',
            'FILE "a.flac" WAVE',
            'TRACK 01 AUDIO',
            'TITLE "A1"',
            'INDEX 01 00:00:00',
            'TRACK 02 AUDIO',
            'TITLE "A2"',
            'INDEX 01 01:00:00',
            'FILE "b.flac" WAVE',
            'TRACK 03 AUDIO',
            'TITLE "B1"',
            'INDEX 01 00:00:00',
        ].join('\n');
        const sheet = parseCueSheet(text);
        expect(sheet?.tracks.map(t => t.file)).toEqual([
            'a.flac',
            'a.flac',
            'b.flac',
        ]);
        expect(sheet?.tracks[0]?.endMs).toBe(60000);
        expect(sheet?.tracks[1]?.endMs).toBeNull();
        expect(sheet?.tracks[2]?.endMs).toBeNull();
    });

    it('无 TRACK 返回 null', () => {
        expect(parseCueSheet('TITLE "x"')).toBeNull();
    });
});

describe('cue item id', () => {
    it('编解码往返', () => {
        const id = encodeCueId({ path: '/a/b.flac', startMs: 1234.6, endMs: 4567.2 });
        expect(decodeCueId(id)).toEqual({
            path: '/a/b.flac',
            startMs: 1235,
            endMs: 4567,
        });
        expect(decodeCueId('not-cue')).toBeNull();
        expect(decodeCueId('cue:["a",1]')).toBeNull();
    });
});
