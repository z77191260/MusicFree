import { decodeLyric } from './parser';

describe('增强 LRC 逐字时间标签', () => {
    it('行内 <mm:ss.xx> 拆成逐字片段，正文去掉标签，片段拼回正文', () => {
        const decoded = decodeLyric(
            '[00:10.00]<00:10.00>你<00:10.50>好 <00:11.20>世界',
        );
        const line = decoded.lines[0];
        expect(line?.text).toBe('你好 世界');
        expect(line?.textSegments).toEqual([
            { time: 10, end: 10.5, text: '你' },
            { time: 10.5, end: 11.2, text: '好 ' },
            { time: 11.2, text: '世界' },
        ]);
    });

    it('第一个标签前的文字归到行首时刻', () => {
        const decoded = decodeLyric('[00:10.00]前面<00:10.50>后面');
        const line = decoded.lines[0];
        expect(line?.text).toBe('前面后面');
        expect(line?.textSegments).toEqual([
            { time: 10, end: 10.5, text: '前面' },
            { time: 10.5, text: '后面' },
        ]);
    });

    it('普通 LRC 与含 < 但非时间标签的文字原样保留', () => {
        const plain = decodeLyric('[00:10.00]普通歌词');
        expect(plain.lines[0]?.text).toBe('普通歌词');
        expect(plain.lines[0]?.textSegments).toBeUndefined();
        const angle = decodeLyric('[00:10.00]I <3 you <abc:def>');
        expect(angle.lines[0]?.text).toBe('I <3 you <abc:def>');
        expect(angle.lines[0]?.textSegments).toBeUndefined();
    });

    it('只有时间标签没有文字：不产生片段，正文为空', () => {
        const decoded = decodeLyric('[00:10.00]<00:10.00><00:11.00>');
        expect(decoded.lines[0]?.text).toBe('');
        expect(decoded.lines[0]?.textSegments).toBeUndefined();
    });
});
