/**
 * 播放页封面/氛围底的几何计算（纯函数）
 *
 * 画面按 contain 居中：完整显示封面、不裁切不拉伸；封面之外的留白由氛围底补齐。
 * 背景与前景共用同一套矩形，交界处的模糊色才能接得上。
 */

export interface CoverRect {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

/** 按 contain 把封面放进视口：返回居中的外接矩形；无效输入退化为空矩形 */
export function containCoverRect(
    viewportWidth: number,
    viewportHeight: number,
    aspectRatio: number,
): CoverRect {
    const viewWidth =
        Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 0;
    const viewHeight =
        Number.isFinite(viewportHeight) && viewportHeight > 0
            ? viewportHeight
            : 0;
    if (viewWidth === 0 || viewHeight === 0) {
        return { x: 0, y: 0, width: 0, height: 0 };
    }
    const ratio =
        Number.isFinite(aspectRatio) && aspectRatio > 0 ? aspectRatio : 1;
    let width = viewWidth;
    let height = viewWidth / ratio;
    if (height > viewHeight) {
        height = viewHeight;
        width = viewHeight * ratio;
    }
    return {
        x: (viewWidth - width) / 2,
        y: (viewHeight - height) / 2,
        width,
        height,
    };
}

function readSourceSize(value: unknown): { width: number; height: number } | null {
    if (value == null || typeof value !== 'object') {
        return null;
    }
    const source = (value as { source?: unknown }).source;
    if (source == null || typeof source !== 'object') {
        return null;
    }
    const { width, height } = source as { width?: unknown; height?: unknown };
    if (
        typeof width !== 'number' ||
        typeof height !== 'number' ||
        !Number.isFinite(width) ||
        !Number.isFinite(height) ||
        width <= 0 ||
        height <= 0
    ) {
        return null;
    }
    return { width, height };
}

/**
 * 从图片 onLoad 事件里读宽高比（宽 / 高）
 *
 * 兼容两套事件形状：expo-image 直接把 source 放在事件上，原生 Image（含 react-native-svg
 * 的 Image）则包在 nativeEvent 里。读不到时返回 undefined，由调用方保留默认比例。
 */
export function coverAspectRatioFromEvent(event: unknown): number | undefined {
    if (event == null || typeof event !== 'object') {
        return undefined;
    }
    const direct = readSourceSize(event);
    const nested = readSourceSize((event as { nativeEvent?: unknown }).nativeEvent);
    const size = direct ?? nested;
    return size ? size.width / size.height : undefined;
}
