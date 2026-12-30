/**
 * 引擎遥测辅助单测：频段合并、频谱读取容错
 */
const mockFxGetSpectrum = jest.fn();
const mockFxGetStats = jest.fn();

jest.mock('@/native/audioEngine', () => ({
    audioEngine: {
        fxGetSpectrum: () => mockFxGetSpectrum(),
        fxGetStats: () => mockFxGetStats(),
    },
}));
jest.mock('@/native/audioOutput', () => ({
    audioOutput: {
        getCurrent: jest.fn(),
        subscribe: jest.fn(() => () => undefined),
    },
}));

import { downsampleBands, readFxStats, readSpectrum } from './telemetry';

describe('audioEffect telemetry', () => {
    beforeEach(() => {
        mockFxGetSpectrum.mockReset();
        mockFxGetStats.mockReset();
    });

    it('downsampleBands：空数组补零、等长直拷、按区间取峰值', () => {
        expect(downsampleBands([], 3)).toEqual([0, 0, 0]);
        expect(downsampleBands([0.1, 0.2], 0)).toEqual([]);
        expect(downsampleBands([0.1, 0.2, 0.3], 3)).toEqual([0.1, 0.2, 0.3]);
        // 4 个频段合并成 2 根柱：各自取区间最大值
        expect(downsampleBands([0.1, 0.6, 0.3, 0.2], 2)).toEqual([0.6, 0.3]);
        // 频段比柱少时（柱数多于频段）不越界，空区间为 0
        expect(downsampleBands([0.5], 2)).toEqual([0.5, 0.5]);
    });

    it('readSpectrum：正常返回数组，抛错回落空数组', async () => {
        mockFxGetSpectrum.mockResolvedValueOnce([0.1, 0.2]);
        await expect(readSpectrum()).resolves.toEqual([0.1, 0.2]);
        mockFxGetSpectrum.mockRejectedValueOnce(new Error('boom'));
        await expect(readSpectrum()).resolves.toEqual([]);
    });

    it('readFxStats 透传原生统计', async () => {
        const stats = { active: true };
        mockFxGetStats.mockResolvedValueOnce(stats);
        await expect(readFxStats()).resolves.toBe(stats);
    });
});
