import {
    HOME_WIDE_TILE_COLUMNS,
    HOME_WIDE_TILE_GAP,
    homeWideMetricsFor,
    isWideHomeLayout,
} from './wideHome';

jest.mock('@/design', () => ({
    layout: jest.requireActual('@/design/tokens/layout').layout,
    space: jest.requireActual('@/design/tokens/space').space,
}));

describe('isWideHomeLayout：首页横屏两栏判据', () => {
    it('平板横屏 / 车机横屏 / 手机横屏进入两栏', () => {
        expect(isWideHomeLayout(1024, 600)).toBe(true);
        expect(isWideHomeLayout(1280, 800)).toBe(true);
        expect(isWideHomeLayout(800, 480)).toBe(true);
        expect(isWideHomeLayout(915, 412)).toBe(true);
    });

    it('竖屏恒不走两栏（竖屏结构一行不改）', () => {
        expect(isWideHomeLayout(390, 844)).toBe(false);
        expect(isWideHomeLayout(600, 1024)).toBe(false);
        expect(isWideHomeLayout(800, 1280)).toBe(false);
        expect(isWideHomeLayout(412, 915)).toBe(false);
    });

    it('太窄 / 太扁 / 正方形都不走两栏', () => {
        expect(isWideHomeLayout(679, 400)).toBe(false);
        expect(isWideHomeLayout(900, 379)).toBe(false);
        expect(isWideHomeLayout(1024, 1024)).toBe(false);
        expect(isWideHomeLayout(0, 0)).toBe(false);
    });
});

describe('homeWideMetricsFor：首页横屏两栏尺寸', () => {
    it('1024×600 车机：外距 32、左栏 393、两列入口卡 190', () => {
        expect(homeWideMetricsFor(1024)).toEqual({
            leadWidth: 393,
            outerGutter: 32,
            columnGap: 24,
            tileWidth: 190,
        });
    });

    it('1280×800 平板：左栏封顶 440、入口卡 214、右栏 752', () => {
        const m = homeWideMetricsFor(1280);
        expect(m).toEqual({
            leadWidth: 440,
            outerGutter: 32,
            columnGap: 24,
            tileWidth: 214,
        });
        expect(1280 - 2 * m.outerGutter - m.columnGap - m.leadWidth).toBe(752);
    });

    it('800×480 车机：手机外距 16、左栏 312、入口卡 150', () => {
        expect(homeWideMetricsFor(800)).toEqual({
            leadWidth: 312,
            outerGutter: 16,
            columnGap: 24,
            tileWidth: 150,
        });
    });

    it('915×412 手机横屏：左栏 361、入口卡 174', () => {
        expect(homeWideMetricsFor(915)).toEqual({
            leadWidth: 361,
            outerGutter: 16,
            columnGap: 24,
            tileWidth: 174,
        });
    });

    it('外距切换线：959 用手机外距、960 起用平板外距', () => {
        expect(homeWideMetricsFor(959).outerGutter).toBe(16);
        expect(homeWideMetricsFor(960).outerGutter).toBe(32);
    });

    it('全区间不变量：左栏 280…440、右栏 ≥ 320、两列入口卡不溢出左栏', () => {
        for (let width = 680; width <= 2000; width += 7) {
            const m = homeWideMetricsFor(width);
            const right = width - 2 * m.outerGutter - m.columnGap - m.leadWidth;
            expect(m.leadWidth).toBeGreaterThanOrEqual(280);
            expect(m.leadWidth).toBeLessThanOrEqual(440);
            expect(right).toBeGreaterThanOrEqual(320);
            expect(m.columnGap).toBe(24);
            expect(
                m.tileWidth * HOME_WIDE_TILE_COLUMNS +
                    HOME_WIDE_TILE_GAP * (HOME_WIDE_TILE_COLUMNS - 1),
            ).toBeLessThanOrEqual(m.leadWidth);
        }
    });
});
