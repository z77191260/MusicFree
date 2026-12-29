/**
 * 沉浸播放页「随封面配色」的氛围底：纯配色数学，不碰渲染、不碰 Skia
 *
 * 三层结构（由 widgets/player/Backdrop 负责按序铺开）：
 * 1. 底色：取封面主色相压到很深的水底带（顶略亮、底近黑），任何封面上都兜得住文字对比度；
 * 2. 主光斑：主色提亮后的柔光，左上角起向右下消散；
 * 3. 副光斑：第二主色（没有就按主色的邻近色相派生）自右下角起向左上消散。
 * 灰 / 黑白封面没有主色：走中性墨蓝兜底，再叠两道极淡的品牌蓝柔光，不显得死黑。
 *
 * 所有层都是「不透明底色 + 带 alpha 的光斑」，且任何颜色分量都不超过纯白，
 * 故原有「最坏情况纯白封面」的对比度上界（design/resolveThemeColors.test）仍然成立：
 * 加光斑只是替换底色，不会比纯白更亮。
 */
import { colord, type Colord } from '@/utils/color';

import type { PaletteColors } from '@/utils/sampleColors';

/** 氛围底渐变层：三段色 + 落点直接喂给 expo-linear-gradient */
export interface BackdropGradient {
    /** 底色：主色相压深的纵向深色带（不透明） */
    readonly base: readonly [string, string, string];
    readonly baseLocations: readonly [number, number, number];
    /** 主光斑：主色柔光（带 alpha，向透明收） */
    readonly primaryGlow: readonly [string, string, string];
    /** 副光斑：第二主色（或邻近色相）柔光 */
    readonly secondaryGlow: readonly [string, string, string];
    /** 两道光斑共用落点 */
    readonly glowLocations: readonly [number, number, number];
    /** 是否取到了封面主色（false = 灰 / 无色 / 未提取，走中性兜底） */
    readonly tinted: boolean;
}

/** 底色渐变方向：正上 → 正下 */
export const BACKDROP_BASE_VECTOR = {
    start: { x: 0.5, y: 0 },
    end: { x: 0.5, y: 1 },
} as const;

/** 主光斑方向：左上角 → 右下（在 80% 处已基本消散，不压到底部控件区） */
export const BACKDROP_PRIMARY_VECTOR = {
    start: { x: 0, y: 0 },
    end: { x: 0.9, y: 0.78 },
} as const;

/**
 * 副光斑方向：右侧中段 → 左上
 * 起点不贴到底角：底部被竖直 scrim 压到 0.96，副色放在最底下等于白搭，
 * 抬到中段才看得见那一抹辅助色（主光斑左上、副光斑右侧，两道柔光错开）
 */
export const BACKDROP_SECONDARY_VECTOR = {
    start: { x: 1, y: 0.58 },
    end: { x: 0.12, y: 0.18 },
} as const;

/** 底色落点：中段停在略过半处，让上半更「有色」、下半沉入墨黑 */
const BASE_LOCATIONS = [0, 0.52, 1] as const;
/** 光斑落点：起点最亮、中途只剩一点余晖、八成处完全消散 */
const GLOW_LOCATIONS = [0, 0.42, 0.82] as const;

/** 底色三段明度（HSL 的 L，0–1）：无论封面多亮都压在这个深度内 */
const BASE_TOP_LIGHTNESS = 0.21;
const BASE_MID_LIGHTNESS = 0.11;
const BASE_BOTTOM_LIGHTNESS = 0.045;

/** 光斑亮度区间：够「发光」，又不至于盖住模糊封面的纹理 */
const GLOW_MIN_LIGHTNESS = 0.5;
const GLOW_MAX_LIGHTNESS = 0.63;
const PRIMARY_GLOW_ALPHA = 0.44;
const SECONDARY_GLOW_ALPHA = 0.38;
/** 灰封面兜底的柔光透明度：比有主色时更收敛（只给一点冷光，不抢） */
const NEUTRAL_PRIMARY_ALPHA = 0.22;
const NEUTRAL_SECONDARY_ALPHA = 0.18;

/** 中性兜底的基准色相：与 coverVeilDark (#070b18) 同一族深空靛蓝 */
const NEUTRAL_HUE = 222;

function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
}

function clamp01(value: number): number {
    return Number.isFinite(value) ? clamp(value, 0, 1) : 0;
}

/** HSL（h 0–360、s/l 0–1）→ colord；越界自动夹到合法区间 */
function hslColor(h: number, s: number, l: number): Colord {
    const hue = Number.isFinite(h) ? ((h % 360) + 360) % 360 : 0;
    return colord({
        h: hue,
        s: clamp01(s) * 100,
        l: clamp01(l) * 100,
    });
}

/** 生成三段柔光 stop：起点 alpha、中段衰减、终点透明 */
function glowStops(
    color: Colord,
    alpha: number,
): readonly [string, string, string] {
    return [
        color.alpha(alpha).toRgbString(),
        color.alpha(alpha * 0.36).toRgbString(),
        color.alpha(0).toRgbString(),
    ];
}

/** 中性兜底：灰 / 黑白封面或尚未取到颜色时用；按封面平均亮度微调深浅 */
function buildNeutralGradient(averageColor?: string): BackdropGradient {
    const avg = averageColor ? colord(averageColor) : null;
    const avgL = avg?.isValid() ? clamp01(avg.toHsl().l / 100) : 0.35;
    const primary = hslColor(218, 0.72, 0.6);
    const secondary = hslColor(228, 0.55, 0.56);
    return {
        base: [
            hslColor(NEUTRAL_HUE, 0.42, 0.11 + avgL * 0.1).toHex(),
            hslColor(NEUTRAL_HUE, 0.36, 0.065 + avgL * 0.05).toHex(),
            hslColor(NEUTRAL_HUE, 0.35, BASE_BOTTOM_LIGHTNESS).toHex(),
        ],
        baseLocations: BASE_LOCATIONS,
        primaryGlow: glowStops(primary, NEUTRAL_PRIMARY_ALPHA),
        secondaryGlow: glowStops(secondary, NEUTRAL_SECONDARY_ALPHA),
        glowLocations: GLOW_LOCATIONS,
        tinted: false,
    };
}

/** 灰 / 黑白封面 / 尚未取到色时的默认氛围底（模块级常量，避免引用每次新建对象） */
export const NEUTRAL_BACKDROP_GRADIENT: BackdropGradient =
    buildNeutralGradient();

/**
 * 从封面调色板派生氛围底渐变
 * @param palette samplePalette 的产物；null / undefined / 无主色时走中性兜底
 */
export function buildCoverGradient(
    palette?: PaletteColors | null,
): BackdropGradient {
    if (!palette) {
        return NEUTRAL_BACKDROP_GRADIENT;
    }
    const dominant = palette.dominantColor
        ? colord(palette.dominantColor)
        : null;
    if (!dominant || !dominant.isValid()) {
        return buildNeutralGradient(palette.averageColor);
    }
    const d = dominant.toHsl();
    const dh = d.h;
    const ds = clamp01(d.s / 100);
    const dl = clamp01(d.l / 100);

    // 底色：主色相压深（饱和度随明度一并收，避免深色带发灰或发土）
    const base: readonly [string, string, string] = [
        hslColor(dh, clamp(ds * 0.7, 0.26, 0.58), BASE_TOP_LIGHTNESS).toHex(),
        hslColor(dh, clamp(ds * 0.5, 0.2, 0.44), BASE_MID_LIGHTNESS).toHex(),
        hslColor(
            dh,
            clamp(ds * 0.4, 0.16, 0.36),
            BASE_BOTTOM_LIGHTNESS,
        ).toHex(),
    ];

    // 主光斑：主色提亮加拉饱和，暗沉封面的主色也发得出光
    const primary = hslColor(
        dh,
        clamp(ds, 0.52, 0.95),
        clamp(dl * 0.7 + 0.3, GLOW_MIN_LIGHTNESS, GLOW_MAX_LIGHTNESS),
    );

    // 副光斑：优先用第二主色；整图只有一个色相时按邻近色相派生（暖色往红偏、冷色往紫偏）
    const secondarySource = palette.secondaryColor
        ? colord(palette.secondaryColor)
        : null;
    let secondary: Colord;
    if (secondarySource && secondarySource.isValid()) {
        const sec = secondarySource.toHsl();
        secondary = hslColor(
            sec.h,
            clamp(sec.s / 100, 0.5, 0.92),
            clamp(
                (sec.l / 100) * 0.6 + 0.3,
                GLOW_MIN_LIGHTNESS - 0.03,
                GLOW_MAX_LIGHTNESS - 0.04,
            ),
        );
    } else {
        const shift = dh >= 15 && dh <= 65 ? -36 : 38;
        secondary = hslColor(
            dh + shift,
            clamp(ds * 0.85, 0.42, 0.85),
            clamp(
                dl * 0.6 + 0.26,
                GLOW_MIN_LIGHTNESS - 0.04,
                GLOW_MAX_LIGHTNESS - 0.06,
            ),
        );
    }

    return {
        base,
        baseLocations: BASE_LOCATIONS,
        primaryGlow: glowStops(primary, PRIMARY_GLOW_ALPHA),
        secondaryGlow: glowStops(secondary, SECONDARY_GLOW_ALPHA),
        glowLocations: GLOW_LOCATIONS,
        tinted: true,
    };
}
