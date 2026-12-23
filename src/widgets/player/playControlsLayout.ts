import { iconButtonShellPad } from '@/components/ui/iconButtonGeometry';
import { layout } from '@/design';

/** 主播放键直径三档（dp）：竖屏 64、短窗口 56、条带档收到 44（仍是命中地板本身） */
export const PLAYER_PLAY_SIZE_REGULAR = 64;
export const PLAYER_PLAY_SIZE_COMPACT = 56;
export const PLAYER_PLAY_SIZE_DENSE = layout.hitTarget;

/**
 * 控件行的最小外宽（dp）：五个 44 命中壳，两端各向外拉一个壳内留白
 * 五个都是定尺寸、RN 默认不收缩 → 行宽低于此值控件会横向溢出
 */
export const playControlsMinWidth = (playSize: number) =>
    4 * layout.hitTarget + playSize - 2 * iconButtonShellPad('lg');

/**
 * 收窄档的控件行最小外宽（dp）：循环键让位后只剩四个
 *
 * 320dp 窗口若还带 59dp 的横屏刘海（横屏分屏可以给出这种窗口），可用宽只有 227、
 * 栏内宽 195，装不下五键的 212。那时收掉**循环**——它是五个里唯一在别处还有入口的
 * （播放队列面板的头部就有一个），队列 / 上一首 / 播放 / 下一首都留住
 */
export const playControlsTightWidth = (playSize: number) =>
    3 * layout.hitTarget + playSize - 2 * iconButtonShellPad('lg');
