/**
 * 首页（音乐库）横屏两栏的版式判据与尺寸（纯函数，与 React 无关）
 *
 * 竖屏（含平板竖屏）页面结构一行不改；只有「宽过高的窗口」才切成两栏：
 * - 左栏（入口）：每日推荐 / 猜你喜欢 / 最近播放三张通栏卡 + 类型入口 2×2
 * - 右栏（歌单）：PlaylistTabs + 歌单列表，吃满剩余宽度
 * 与播放页（pages/musicDetail/lib/wideLayout）用同一套判据口径：
 * 宽 > 高、宽 ≥ 680、高 ≥ 380 —— 手机横屏 / 平板横屏 / 车机横屏都进入两栏，竖屏永不进入。
 * 放独立文件（不放进 EntryCards）：纯计算好测，且首页的入口网格有自己的尺寸账，别搅在一起
 */
import { layout, space } from '@/design';

/** 进两栏的最小窗口宽（dp）：再窄两栏都挤，竖屏单列结构本就够用 */
const WIDE_HOME_MIN_WIDTH = 680;
/** 进两栏的最小窗口高（dp）：再扁连 AppBar + 播放条的 chrome 都放不下 */
const WIDE_HOME_MIN_HEIGHT = 380;
/** 左栏宽上限（dp）：1280 宽的平板上入口区不必跟着无限长大 */
const WIDE_HOME_LEAD_MAX = 440;
/** 左栏宽下限（dp）：三张通栏卡（封面 80 + 文案）与两列入口卡（图标 40 + 标签）的最低需求 */
const WIDE_HOME_LEAD_MIN = 280;
/** 右栏歌单区的最小宽（dp）：44 封面 + 标题 + 平台 Tag + 副标题 */
const WIDE_HOME_PLAYLIST_MIN = 320;
/** 宽到这一步用平板外距 32，以下用手机外距 16（与播放页 wideLayout 同一条线） */
const WIDE_HOME_TABLET_GUTTER_FROM = 960;
/** 左栏占两栏净宽的理想比例：入口区是导航，歌单是内容，内容多分一点 */
const WIDE_HOME_LEAD_RATIO = 0.42;
/** 类型入口卡的列数：4 张卡两列成 2×2，不出末行孤卡 */
export const HOME_WIDE_TILE_COLUMNS = 2;
/** 类型入口卡的卡距（dp）：与竖屏网格的 GAP 同一个刻度 */
export const HOME_WIDE_TILE_GAP = space.md;

export interface HomeWideMetrics {
    /** 左栏宽（dp） */
    leadWidth: number;
    /** 内容到屏幕左右边的距离（dp）：16 或 32 */
    outerGutter: number;
    /** 两栏之间的间距（dp） */
    columnGap: number;
    /** 左栏类型入口卡的单卡宽（dp）：两列等宽、含卡距，floor 后余几像素不换行 */
    tileWidth: number;
}

/** 该不该走横屏两栏 */
export function isWideHomeLayout(width: number, height: number): boolean {
    return (
        width > height &&
        width >= WIDE_HOME_MIN_WIDTH &&
        height >= WIDE_HOME_MIN_HEIGHT
    );
}

/**
 * 横屏两栏的尺寸（只吃窗口宽：两栏的横向分配与高度无关）
 *
 * 与 playerWideMetricsFor 同一套算法（外距随宽切档、左栏 42% 夹在上下限、
 * 右栏吃掉剩余宽度），但各自持有常量：两页的栏内容不同，调一处不该牵动另一处
 */
export function homeWideMetricsFor(width: number): HomeWideMetrics {
    const outerGutter =
        width >= WIDE_HOME_TABLET_GUTTER_FROM
            ? layout.gutter.tablet
            : layout.screenGutter;
    const columnGap = space.xl;
    const inner = Math.max(0, width - 2 * outerGutter - columnGap);
    const ideal = Math.round(inner * WIDE_HOME_LEAD_RATIO);
    const leadWidth = Math.min(
        WIDE_HOME_LEAD_MAX,
        Math.max(
            WIDE_HOME_LEAD_MIN,
            Math.min(ideal, inner - WIDE_HOME_PLAYLIST_MIN),
        ),
    );
    const tileWidth = Math.floor(
        (leadWidth - HOME_WIDE_TILE_GAP * (HOME_WIDE_TILE_COLUMNS - 1)) /
            HOME_WIDE_TILE_COLUMNS,
    );
    return { leadWidth, outerGutter, columnGap, tileWidth };
}
