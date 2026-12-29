import { displayUnits, lineProgressAt, windowText } from './lyricWindow';

describe('utils/lyricWindow 长句可见窗口', () => {
    test('单位换算：中文 1、拉丁约半宽、空白更窄', () => {
        expect(displayUnits('你好')).toBe(2);
        expect(displayUnits('ab')).toBeCloseTo(1.1, 5);
        expect(displayUnits('你 好')).toBeCloseTo(2.35, 5);
    });

    test('整句放得下原样返回；放不下按进度滑动且窗口不超宽', () => {
        const short = '短句';
        expect(windowText(short, 0, 12)).toBe(short);
        expect(windowText(short, 0.5, 2)).toBe(short);

        const long = '穿过半个城市只想看你一眼';
        expect(windowText(long, 0, 8).length).toBeLessThanOrEqual(8);
        expect(windowText(long, 0, 8)).toBe('穿过半个城市只想');
        const mid = windowText(long, 0.6, 8);
        const tail = windowText(long, 1, 8);
        expect(mid).not.toBe(windowText(long, 0, 8));
        // 唱到结尾露出尾部
        expect(tail.endsWith('一眼')).toBe(true);
        expect(tail.length).toBeLessThanOrEqual(8);
        // 窗口长度受控（单位数不超过上限）
        for (const progress of [0, 0.2, 0.5, 0.8, 1]) {
            expect(
                displayUnits(windowText(long, progress, 8)),
            ).toBeLessThanOrEqual(8.001);
        }
    });

    test('演唱进度：行起止、逐字片段与估算时长兜底', () => {
        expect(
            lineProgressAt({ time: 10, end: 20, text: '你好' }, undefined, 10),
        ).toBe(0);
        expect(
            lineProgressAt({ time: 10, end: 20, text: '你好' }, undefined, 15),
        ).toBeCloseTo(0.5, 5);
        expect(
            lineProgressAt({ time: 10, end: 20, text: '你好' }, undefined, 30),
        ).toBe(1);

        // 没给 end：用下一句开始时间兜底
        expect(lineProgressAt({ time: 0, text: 'abcd' }, 4, 2)).toBeCloseTo(
            0.5,
            5,
        );

        // 既无 end 也无下一句：按字数估算，落在过程中
        const p = lineProgressAt({ time: 0, text: '四个字啊' }, undefined, 1);
        expect(p).toBeGreaterThan(0);
        expect(p).toBeLessThan(1);
    });
});
