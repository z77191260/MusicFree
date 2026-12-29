import {
    formatHourRange,
    formatListeningTime,
    shortDayLabel,
    splitListeningDuration,
} from './format';

describe('splitListeningDuration', () => {
    it.each([
        [-5, { kind: 'second', seconds: 0 }],
        [0, { kind: 'second', seconds: 0 }],
        [45.4, { kind: 'second', seconds: 45 }],
        [60, { kind: 'minute', minutes: 1 }],
        [65, { kind: 'minuteSecond', minutes: 1, seconds: 5 }],
        [599, { kind: 'minuteSecond', minutes: 9, seconds: 59 }],
        [600, { kind: 'minute', minutes: 10 }],
        [1800, { kind: 'minute', minutes: 30 }],
        [3599, { kind: 'minute', minutes: 59 }],
        [3600, { kind: 'hour', hours: 1 }],
        [3900, { kind: 'hourMinute', hours: 1, minutes: 5 }],
        [7200, { kind: 'hour', hours: 2 }],
        [Number.NaN, { kind: 'second', seconds: 0 }],
    ])('%p 秒 → %p', (input, expected) => {
        expect(splitListeningDuration(input)).toEqual(expected);
    });
});

describe('formatListeningTime', () => {
    it('按当前语言（默认简体中文）输出口语化时长', () => {
        expect(formatListeningTime(45)).toBe('45 秒');
        expect(formatListeningTime(330)).toBe('5 分 30 秒');
        expect(formatListeningTime(720)).toBe('12 分钟');
        expect(formatListeningTime(3900)).toBe('1 小时 5 分');
        expect(formatListeningTime(7200)).toBe('2 小时');
    });
});

describe('图表标签辅助', () => {
    it('shortDayLabel 取月日', () => {
        expect(shortDayLabel('2026-12-29')).toBe('12/29');
        expect(shortDayLabel('bad')).toBe('bad');
    });

    it('formatHourRange 输出起止整点，越界收敛', () => {
        expect(formatHourRange(20)).toBe('20:00–21:00');
        expect(formatHourRange(23)).toBe('23:00–24:00');
        expect(formatHourRange(-1)).toBe('00:00–01:00');
    });
});
