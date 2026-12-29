/**
 * 封面调色板采样：Skia 解码 → 居中裁正方形缩到 24px → 读像素 → samplePalette
 *
 * 只给沉浸播放页的氛围底取色用：失败 / 超时一律返回 null，调用方退回中性渐变，绝不影响播放页。
 * 与 themeEditor 的 bakeCoverBitmap 不同，这里不落盘、不求平均亮度精度，只要主色 / 第二主色。
 */
import {
    ColorType,
    FilterMode,
    MipmapMode,
    Skia,
    type SkImage,
    type SkPaint,
    type SkSurface,
} from '@shopify/react-native-skia';

import { samplePalette } from '@/utils/sampleColors';

import type { PaletteColors } from '@/utils/sampleColors';

/** 采样边长：24×24 足够定各色相档的占比与明暗，也便宜 */
const SAMPLE_EDGE = 24;
/** 单次采样超时：远端封面卡住时不让调用方一直等 */
const SAMPLE_TIMEOUT_MS = 8000;
/** 同时采样上限：连续翻页时不会一次性解多张大图 */
const MAX_CONCURRENT = 2;
/** 透明区域合成底色：中性灰，不把带透明通道的图误判成深色 */
const TRANSPARENT_BACKDROP = '#808080';

let active = 0;
const waiting: (() => void)[] = [];

function acquire(): Promise<void> {
    if (active < MAX_CONCURRENT) {
        active += 1;
        return Promise.resolve();
    }
    return new Promise(resolve => {
        waiting.push(() => {
            active += 1;
            resolve();
        });
    });
}

function release(): void {
    active -= 1;
    const next = waiting.shift();
    next?.();
}

async function withTimeout<T>(
    promise: Promise<T>,
    ms: number,
): Promise<T | null> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        return await Promise.race([
            promise,
            new Promise<null>(resolve => {
                timer = setTimeout(() => resolve(null), ms);
            }),
        ]);
    } finally {
        if (timer !== undefined) {
            clearTimeout(timer);
        }
    }
}

async function decodeAndSample(uri: string): Promise<PaletteColors | null> {
    const data = await Skia.Data.fromURI(uri);
    let image: SkImage | null = null;
    let surface: SkSurface | null = null;
    let sample: SkImage | null = null;
    let paint: SkPaint | null = null;
    try {
        image = Skia.Image.MakeImageFromEncoded(data);
        if (!image) {
            return null;
        }
        const width = image.width();
        const height = image.height();
        if (width <= 0 || height <= 0) {
            return null;
        }
        surface = Skia.Surface.MakeOffscreen(SAMPLE_EDGE, SAMPLE_EDGE);
        if (!surface) {
            return null;
        }
        const canvas = surface.getCanvas();
        canvas.clear(Skia.Color(TRANSPARENT_BACKDROP));
        paint = Skia.Paint();
        // 居中裁出正方形再缩：与页面上封面的视觉中心一致，横图两侧的留白不参与取色
        const side = Math.min(width, height);
        canvas.drawImageRectOptions(
            image,
            Skia.XYWHRect((width - side) / 2, (height - side) / 2, side, side),
            Skia.XYWHRect(0, 0, SAMPLE_EDGE, SAMPLE_EDGE),
            FilterMode.Linear,
            MipmapMode.Linear,
            paint,
        );
        surface.flush();
        sample = surface.makeImageSnapshot();
        const pixels = sample.readPixels(0, 0, {
            width: SAMPLE_EDGE,
            height: SAMPLE_EDGE,
            colorType: ColorType.RGBA_8888,
            alphaType: sample.getImageInfo().alphaType,
        });
        return pixels ? samplePalette(pixels) : null;
    } finally {
        sample?.dispose();
        paint?.dispose();
        surface?.dispose();
        image?.dispose();
        data.dispose();
    }
}

/**
 * 采样一张封面的调色板（主色 / 第二主色 / 平均色）
 * 任何失败（无法解码、网络失败、超时）都返回 null，不抛错
 */
export async function sampleCoverPalette(
    uri: string,
): Promise<PaletteColors | null> {
    if (!uri) {
        return null;
    }
    await acquire();
    try {
        return await withTimeout(decodeAndSample(uri), SAMPLE_TIMEOUT_MS);
    } catch {
        return null;
    } finally {
        release();
    }
}
