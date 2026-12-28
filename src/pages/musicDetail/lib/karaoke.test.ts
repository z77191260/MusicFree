import {
    capTokens,
    estimateSungDuration,
    MAX_SYNTH_SEGMENTS,
    MIN_INTERLUDE_SECONDS,
    synthesizeSegments,
    tokenizeForKaraoke,
} from './karaoke';

describe('tokenizeForKaraoke', () => {
    it('汉字逐字成段，标点粘在前一个字上', () => {
        expect(tokenizeForKaraoke('你好，世界')).toEqual([
            '你',
            '好，',
            '世',
            '界',
        ]);
    });

    it('英文按词成段，空格粘在前一个词上', () => {
        expect(tokenizeForKaraoke('hello world!')).toEqual([
            'hello ',
            'world!',
        ]);
    });

    it('中英混排与撇号、数字都保持顺序且拼回原文', () => {
        const text = "Don't stop 爱你 2026年";
        const tokens = tokenizeForKaraoke(text);
        expect(tokens.join('')).toBe(text);
        expect(tokens).toContain("Don't ");
        expect(tokens).toContain('stop ');
    });

    it('超过上限时合并成上限段，文字不丢', () => {
        const text = '字'.repeat(MAX_SYNTH_SEGMENTS + 40);
        const capped = capTokens(tokenizeForKaraoke(text));
        expect(capped).toHaveLength(MAX_SYNTH_SEGMENTS);
        expect(capped.join('')).toBe(text);
    });
});

describe('synthesizeSegments', () => {
    it('按可见字数分配时长：首尾贴住区间、时间单调递增、片段拼回原文', () => {
        const segs = synthesizeSegments('你好世界', 10, 12) ?? [];
        expect(segs).toHaveLength(4);
        expect(segs.map(s => s.text).join('')).toBe('你好世界');
        expect(segs[0]?.time).toBe(10);
        expect(segs[0]?.end).toBe(10.5);
        expect(segs[3]?.end).toBe(12);
        for (let i = 1; i < segs.length; i += 1) {
            expect(segs[i]?.time).toBe(segs[i - 1]?.end);
        }
    });

    it('英文词整词亮，权重按词长分', () => {
        const segs = synthesizeSegments('a bb', 0, 1) ?? [];
        expect(segs.map(s => s.text)).toEqual(['a ', 'bb']);
        // 权重 1 : 2
        expect(segs[0]?.end).toBeCloseTo(1 / 3, 3);
        expect(segs[1]?.end).toBe(1);
    });

    it('空白文字、空区间、倒序区间返回 null', () => {
        expect(synthesizeSegments('   ', 0, 1)).toBeNull();
        expect(synthesizeSegments('', 0, 1)).toBeNull();
        expect(synthesizeSegments('你好', 1, 1)).toBeNull();
        expect(synthesizeSegments('你好', 2, 1)).toBeNull();
    });
});

describe('estimateSungDuration', () => {
    it('按可见字数估算，空白不计', () => {
        expect(estimateSungDuration('')).toBe(0.6);
        expect(estimateSungDuration('你好')).toBeCloseTo(1.12, 5);
        expect(estimateSungDuration('你 好')).toBeCloseTo(1.12, 5);
    });

    it('间奏阈值是 4 秒', () => {
        expect(MIN_INTERLUDE_SECONDS).toBe(4);
    });
});
