import {
    isWidePlayerLayout,
    PLAYER_WIDE_DENSE_HEIGHT,
    playerWideMetricsFor,
} from './wideLayout';

jest.mock('@/design', () => ({
    layout: jest.requireActual('@/design/tokens/layout').layout,
    iconSize: jest.requireActual('@/design/tokens/iconSize').iconSize,
    space: jest.requireActual('@/design/tokens/space').space,
    fontSize: jest.requireActual('@/design/tokens/typography').fontSize,
    lineHeightMultiplier: jest.requireActual('@/design/tokens/typography')
        .lineHeightMultiplier,
    breakpoints: jest.requireActual('@/design/tokens/breakpoints').breakpoints,
}));

describe('isWidePlayerLayout：横屏宽屏判据', () => {
    it('平板横屏 / 车机横屏进入宽屏', () => {
        expect(isWidePlayerLayout(1024, 600)).toBe(true);
        expect(isWidePlayerLayout(1280, 800)).toBe(true);
        expect(isWidePlayerLayout(800, 480)).toBe(true);
        expect(isWidePlayerLayout(915, 412)).toBe(true);
    });

    it('竖屏恒不走宽屏（竖屏一行不改）', () => {
        expect(isWidePlayerLayout(390, 844)).toBe(false);
        expect(isWidePlayerLayout(600, 1024)).toBe(false);
        expect(isWidePlayerLayout(800, 1280)).toBe(false);
        expect(isWidePlayerLayout(412, 915)).toBe(false);
    });

    it('太窄 / 太扁 / 正方形都不走宽屏', () => {
        expect(isWidePlayerLayout(679, 400)).toBe(false);
        expect(isWidePlayerLayout(900, 379)).toBe(false);
        expect(isWidePlayerLayout(1024, 1024)).toBe(false);
        expect(isWidePlayerLayout(0, 0)).toBe(false);
    });
});

describe('playerWideMetricsFor：横屏两栏尺寸', () => {
    it('1024×600 车机：平板外距 32、左栏约 38% 宽、常规档', () => {
        expect(playerWideMetricsFor(1024, 600)).toEqual({
            leadWidth: 393,
            outerGutter: 32,
            columnGap: 24,
            dense: false,
        });
    });

    it('1280×800 平板：左栏封顶 440，右栏吃掉余宽', () => {
        const m = playerWideMetricsFor(1280, 800);
        expect(m).toEqual({
            leadWidth: 440,
            outerGutter: 32,
            columnGap: 24,
            dense: false,
        });
        expect(1280 - 2 * m.outerGutter - m.columnGap - m.leadWidth).toBe(752);
    });

    it('800×480 车机：手机外距 16、矮横屏进紧凑档', () => {
        expect(playerWideMetricsFor(800, 480)).toEqual({
            leadWidth: 312,
            outerGutter: 16,
            columnGap: 24,
            dense: true,
        });
    });

    it('矮横屏边界：559 紧凑 / 560 常规', () => {
        expect(PLAYER_WIDE_DENSE_HEIGHT).toBe(560);
        expect(playerWideMetricsFor(1024, 559).dense).toBe(true);
        expect(playerWideMetricsFor(1024, 560).dense).toBe(false);
    });

    it('外距切换线：959 用手机外距、960 起用平板外距', () => {
        expect(playerWideMetricsFor(959, 600).outerGutter).toBe(16);
        expect(playerWideMetricsFor(960, 600).outerGutter).toBe(32);
    });

    it('全区间不变量：左栏 280…440，右栏至少 344，两栏不越界', () => {
        for (let width = 680; width <= 2000; width += 7) {
            for (let height = 380; height <= 1200; height += 11) {
                const m = playerWideMetricsFor(width, height);
                const right =
                    width - 2 * m.outerGutter - m.columnGap - m.leadWidth;
                expect(m.leadWidth).toBeGreaterThanOrEqual(280);
                expect(m.leadWidth).toBeLessThanOrEqual(440);
                expect(right).toBeGreaterThanOrEqual(344);
                expect(m.columnGap).toBe(24);
            }
        }
    });
});
