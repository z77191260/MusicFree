import {
    computeGainScale,
    parseGainDb,
    parsePeakLinear,
    replayGainFromFields,
    replayGainFromSource,
} from './replayGain';

describe('replayGain 解析', () => {
    it('解析增益与峰值文本', () => {
        expect(parseGainDb('-6.53 dB')).toBe(-6.53);
        expect(parseGainDb(['+2.1dB'])).toBe(2.1);
        expect(parseGainDb('abc')).toBeNull();
        expect(parsePeakLinear('0.988')).toBe(0.988);
        expect(parsePeakLinear('-1')).toBeNull();
    });

    it('从字段表提取 track / album 增益与峰值（大小写与前缀无关）', () => {
        const pair = replayGainFromFields({
            REPLAYGAIN_TRACK_GAIN: ['-7.10 dB'],
            REPLAYGAIN_TRACK_PEAK: ['0.950'],
            'TXXX:REPLAYGAIN_ALBUM_GAIN': ['-5.20 dB'],
        });
        expect(pair.track).toEqual({ gainDb: -7.1, peakLinear: 0.95 });
        expect(pair.album).toEqual({ gainDb: -5.2, peakLinear: null });
    });

    it('从 LUFS / 峰值推导', () => {
        const pair = replayGainFromSource({ loudness: -12, peak: -1 });
        expect(pair.track.gainDb).toBe(-6);
        expect(pair.track.peakLinear).toBeCloseTo(Math.pow(10, -1 / 20), 5);
    });

    it('计算线性增益并做防削波', () => {
        expect(computeGainScale({ gainDb: -6, peakLinear: 0.5 }, 0, true)).toBeCloseTo(0.501, 2);
        // 抬升到过载时按峰值压回不削波（正增益本身受播放器上限 1 截断）
        expect(computeGainScale({ gainDb: 3, peakLinear: 1.5 }, 0, true)).toBeCloseTo(1 / 1.5, 5);
        expect(computeGainScale({ gainDb: 6, peakLinear: 0.8 }, 0, true)).toBe(1);
        // 关闭防削波则原样截断到 1
        expect(computeGainScale({ gainDb: 6, peakLinear: 0.8 }, 0, false)).toBe(1);
        expect(computeGainScale({ gainDb: null, peakLinear: null }, 0, true)).toBe(1);
    });
});
