import { parseFilenameTags } from './filenameTags';

describe('parseFilenameTags', () => {
    it('曲目号 + 艺术家 - 标题', () => {
        expect(parseFilenameTags('/music/01. 周杰伦 - 晴天.mp3')).toEqual({
            artist: '周杰伦',
            title: '晴天',
        });
    });

    it('艺术家 - 专辑 - 标题 (年份)', () => {
        expect(parseFilenameTags('Radiohead - OK Computer - Paranoid Android (1997).flac')).toEqual({
            artist: 'Radiohead',
            album: 'OK Computer',
            title: 'Paranoid Android',
            year: '1997',
        });
    });

    it('只有标题', () => {
        expect(parseFilenameTags('晴天.flac')).toEqual({ title: '晴天' });
    });

    it('四位年份开头不误当曲目号', () => {
        expect(parseFilenameTags('1979 - Smashing Pumpkins.mp3')).toEqual({
            artist: '1979',
            title: 'Smashing Pumpkins',
        });
    });

    it('解码 URI 转义', () => {
        expect(parseFilenameTags('A%20B%20-%20C.mp3')).toEqual({
            artist: 'A B',
            title: 'C',
        });
    });

    it('无分隔符的纯文本', () => {
        expect(parseFilenameTags('Unknown Song')).toEqual({ title: 'Unknown Song' });
    });
});
