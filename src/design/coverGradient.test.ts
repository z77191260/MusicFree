/**
 * 氛围底渐变配色：封面主色 → 深色底 + 主/副柔光；灰封面走中性兜底；
 * 所有 stop 都必须是合法颜色，且底色永远压得足够深（保住沉浸页文字对比度）
 */
import { colord } from '@/utils/color';

import {
    BACKDROP_BASE_VECTOR,
    BACKDROP_PRIMARY_VECTOR,
    BACKDROP_SECONDARY_VECTOR,
    buildCoverGradient,
    NEUTRAL_BACKDROP_GRADIENT,
} from './coverGradient';

import type { PaletteColors } from '@/utils/sampleColors';

const BLUE_COVER: PaletteColors = {
    averageColor: '#5a7fa8',
    dominantColor: '#1e78dc',
    secondaryColor: '#e0603a',
};

function isValidColor(value: string): boolean {
    return colord(value).isValid();
}

describe('buildCoverGradient', () => {
    test('没有调色板 / 没有主色时走中性兜底', () => {
        expect(buildCoverGradient(null)).toBe(NEUTRAL_BACKDROP_GRADIENT);
        expect(buildCoverGradient(undefined)).toBe(NEUTRAL_BACKDROP_GRADIENT);

        const gray = buildCoverGradient({
            averageColor: '#808080',
            dominantColor: null,
            secondaryColor: null,
        });
        expect(gray.tinted).toBe(false);
        expect(gray.base).toHaveLength(3);
        expect(gray.primaryGlow).toHaveLength(3);
        expect(gray.secondaryGlow).toHaveLength(3);
    });

    test('灰封面（无主色）的中性兜底比默认略亮：平均色亮则顶更深一点', () => {
        const dark = buildCoverGradient({
            averageColor: '#202020',
            dominantColor: null,
            secondaryColor: null,
        });
        const bright = buildCoverGradient({
            averageColor: '#e0e0e0',
            dominantColor: null,
            secondaryColor: null,
        });
        const darkTop = colord(dark.base[0]).toHsl().l;
        const brightTop = colord(bright.base[0]).toHsl().l;
        expect(brightTop).toBeGreaterThan(darkTop);
        // 再亮也不能越过「深底」这条线
        expect(brightTop).toBeLessThan(26);
    });

    test('有主色：底色压得很深、带主色相，自上而下渐暗', () => {
        const g = buildCoverGradient(BLUE_COVER);
        expect(g.tinted).toBe(true);
        const [top, mid, bottom] = g.base.map(c => colord(c).toHsl());
        expect(top!.l).toBeGreaterThan(mid!.l);
        expect(mid!.l).toBeGreaterThan(bottom!.l);
        // 每档都在深色区（明度 ≤ 26%），任何封面都不会把底抬亮
        for (const stop of [top!, mid!, bottom!]) {
            expect(stop.l).toBeLessThanOrEqual(26);
        }
        // 底色带的是封面主色的色相（允许取整误差）
        expect(
            Math.abs(top!.h - colord('#1e78dc').toHsl().h),
        ).toBeLessThanOrEqual(3);
        // 饱和度随明度收，但不是纯灰
        expect(top!.s).toBeGreaterThan(20);
    });

    test('主光斑用主色提亮、副光斑用第二主色，且逐段衰减到全透明', () => {
        const g = buildCoverGradient(BLUE_COVER);
        const primaryStart = colord(g.primaryGlow[0]);
        const primaryMid = colord(g.primaryGlow[1]);
        const primaryEnd = colord(g.primaryGlow[2]);
        expect(primaryStart.isValid()).toBe(true);
        expect(primaryEnd.alpha()).toBe(0);
        expect(primaryStart.alpha()).toBeGreaterThan(primaryMid.alpha());
        expect(primaryMid.alpha()).toBeGreaterThan(0);
        // 主光斑色相跟主色走，且提亮到「发光」区间
        const ph = primaryStart.toHsl();
        expect(
            Math.abs(ph.h - colord('#1e78dc').toHsl().h),
        ).toBeLessThanOrEqual(3);
        expect(ph.l).toBeGreaterThanOrEqual(50);
        expect(ph.l).toBeLessThanOrEqual(63);

        // 副光斑色相跟第二主色（橙红）走，和主光斑拉开层次
        const secondaryStart = colord(g.secondaryGlow[0]);
        const sh = secondaryStart.toHsl();
        expect(
            Math.abs(sh.h - colord('#e0603a').toHsl().h),
        ).toBeLessThanOrEqual(3);
        expect(Math.abs(sh.h - ph.h)).toBeGreaterThan(60);
        expect(secondaryStart.alpha()).toBeGreaterThan(0);
        expect(colord(g.secondaryGlow[2]).alpha()).toBe(0);
    });

    test('单色封面（无第二主色）也能派生出邻近色相的副光斑', () => {
        const mono = buildCoverGradient({
            averageColor: '#5a7fa8',
            dominantColor: '#1e78dc',
            secondaryColor: null,
        });
        const primary = colord(mono.primaryGlow[0]).toHsl();
        const secondary = colord(mono.secondaryGlow[0]).toHsl();
        expect(secondary.h).not.toBeCloseTo(primary.h, 0);
        const gap = Math.abs(secondary.h - primary.h);
        expect(Math.min(gap, 360 - gap)).toBeGreaterThan(20);
        expect(secondary.s).toBeGreaterThan(30);
        expect(colord(mono.secondaryGlow[2]).alpha()).toBe(0);
    });

    test('极暗 / 极饱和封面的主色仍会把光斑提到可发光区间', () => {
        const murky = buildCoverGradient({
            averageColor: '#101010',
            dominantColor: '#163046',
            secondaryColor: null,
        });
        const p = colord(murky.primaryGlow[0]).toHsl();
        expect(p.l).toBeGreaterThanOrEqual(50);
        expect(p.l).toBeLessThanOrEqual(63);
        expect(murky.tinted).toBe(true);
    });

    test('所有 stop 都是合法颜色；方向向量与落点保持约定形状', () => {
        for (const palette of [BLUE_COVER, null]) {
            const g = buildCoverGradient(palette);
            const all = [...g.base, ...g.primaryGlow, ...g.secondaryGlow];
            for (const color of all) {
                expect(isValidColor(color)).toBe(true);
            }
            // 三段落点：0 起、1 止、单调递增
            expect(g.baseLocations[0]).toBe(0);
            expect(g.baseLocations[1]).toBeGreaterThan(0);
            expect(g.baseLocations[1]).toBeLessThan(1);
            expect(g.baseLocations[2]).toBe(1);
            expect(g.glowLocations[0]).toBe(0);
            expect(g.glowLocations[2]).toBeGreaterThan(g.glowLocations[1] ?? 0);
        }
        // 底色正上 → 正下；主光斑从左上往右下；副光斑反向
        expect(BACKDROP_BASE_VECTOR.start.x).toBe(BACKDROP_BASE_VECTOR.end.x);
        expect(BACKDROP_PRIMARY_VECTOR.start).toEqual({ x: 0, y: 0 });
        expect(BACKDROP_PRIMARY_VECTOR.end.x).toBeGreaterThan(0);
        expect(BACKDROP_PRIMARY_VECTOR.end.y).toBeGreaterThan(0);
        // 副光斑从右侧中段起（不贴底角，底部被 scrim 压暗），往左上收
        expect(BACKDROP_SECONDARY_VECTOR.start.x).toBe(1);
        expect(BACKDROP_SECONDARY_VECTOR.start.y).toBeGreaterThan(0.3);
        expect(BACKDROP_SECONDARY_VECTOR.start.y).toBeLessThan(0.75);
        expect(BACKDROP_SECONDARY_VECTOR.end.x).toBeLessThan(0.5);
        expect(BACKDROP_SECONDARY_VECTOR.end.y).toBeLessThan(0.5);
    });
});
