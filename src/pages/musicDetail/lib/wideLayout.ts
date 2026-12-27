/**
 * 正在播放页 · 横屏宽屏（平板横屏 / 车机横屏）的尺寸计算（纯函数）
 * 从 layout.ts 拆出：那里已有 600 行上限，且这套判据与旧分栏/翻页形态互不相干
 */
import { layout, space } from '@/design';

/** 宽屏播放页最小宽（dp）：再窄两栏挤不下，仍走竖屏翻页版 */
const WIDE_PLAYER_MIN_WIDTH = 680;
/** 宽屏播放页最小高（dp）：低于它横屏太扁，改走紧凑竖屏布局 */
const WIDE_PLAYER_MIN_HEIGHT = 380;
/** 左栏（封面 + 信息 + 控件）宽的上限 / 下限（dp） */
const WIDE_PLAYER_LEAD_MAX = 440;
const WIDE_PLAYER_LEAD_MIN = 280;
/** 右栏歌词卡优先保住的最小宽（dp） */
const WIDE_PLAYER_LYRIC_MIN = 360;
/** 宽于此值用平板外距（32），否则用手机外距（16）（dp） */
const WIDE_PLAYER_TABLET_GUTTER_FROM = 960;
/** 横屏高度低于它进紧凑档（标题、主播放键各收一档，把高度留给封面） */
export const PLAYER_WIDE_DENSE_HEIGHT = 560;

export interface PlayerWideMetrics {
    /** 左栏宽（dp），右栏吃掉剩余宽 */
    leadWidth: number;
    /** 页面左右外距（dp） */
    outerGutter: number;
    /** 两栏间距（dp） */
    columnGap: number;
    /** 矮横屏（车机 480 高 / 手机横屏）：标题与播放键收一档 */
    dense: boolean;
}

/**
 * 横屏宽屏判据：窗口横向且宽高都够
 * 平板横屏（如 1024×600、1280×800）与车机横屏都落在这里；
 * 竖屏恒 false（竖屏一行不改），窄高的竖向分屏也不会误入
 */
export function isWidePlayerLayout(width: number, height: number): boolean {
    return (
        width > height &&
        width >= WIDE_PLAYER_MIN_WIDTH &&
        height >= WIDE_PLAYER_MIN_HEIGHT
    );
}

/**
 * 横屏两栏尺寸（纯计算，与窗口尺寸单调）
 * 左栏取可用内宽的 42%，夹在 280…440 之间；右栏歌词卡至少保住 360，
 * 空间实在不够时优先压左栏（封面缩小还能看，歌词挤成一列就没法读）
 */
export function playerWideMetricsFor(
    width: number,
    height: number,
): PlayerWideMetrics {
    const outerGutter =
        width >= WIDE_PLAYER_TABLET_GUTTER_FROM
            ? layout.gutter.tablet
            : layout.screenGutter;
    const columnGap = space.xl;
    const inner = Math.max(0, width - 2 * outerGutter - columnGap);
    const ideal = Math.round(inner * 0.42);
    const leadWidth = Math.min(
        WIDE_PLAYER_LEAD_MAX,
        Math.max(
            WIDE_PLAYER_LEAD_MIN,
            Math.min(ideal, inner - WIDE_PLAYER_LYRIC_MIN),
        ),
    );
    return {
        leadWidth,
        outerGutter,
        columnGap,
        dense: height < PLAYER_WIDE_DENSE_HEIGHT,
    };
}
