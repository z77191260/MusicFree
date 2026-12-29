import type { MusicItem } from '@/types';

/**
 * 听歌统计持久化 wire：独立 MMKV store，不与历史 / 设置共用，避免任何既有数据迁移
 * 新功能、无 legacy 契约：首次启动读不到按空统计处理
 */
export const STATS_STORE_ID = 'music.PlayStats';
export const STATS_KEY = 'stats';

/** schema 版本：后续结构变更时递增并在 normalize 中做迁移 */
export const STATS_VERSION = 1;

/** 计入一次播放的最短收听秒数：低于此值视作误触 / 划走，不计次数也不计时长 */
export const MIN_COUNTED_PLAY_SECONDS = 5;

/** 保留最近多少天的明细（逐日桶 + 曲目聚合） */
export const MAX_STATS_DAYS = 366;

/** 曲目元信息目录上限：超出按最近播放时间淘汰，防止长期使用无界增长 */
export const MAX_TRACKS = 2000;

export const HOURS_PER_DAY = 24;

/** 报告时间范围：本周（周一起）/ 本月（1 号起）/ 全部保留期 */
export type ReportRange = 'week' | 'month' | 'all';

/** 曲目元信息 + 累计计数（全局目录） */
export interface TrackStat {
    /** mediaKey(ref) 编码串 */
    key: string;
    platform: string;
    id: string;
    title: string;
    artist: string;
    album: string;
    artwork: string;
    plays: number;
    seconds: number;
    /** 最近一次播放的时间戳（ms） */
    lastAt: number;
}

/** 某一天的某首歌：只存计数，元信息在 TrackStat 目录 */
export interface DayTrackStat {
    plays: number;
    seconds: number;
}

/** 某一天的汇总 */
export interface DayStat {
    plays: number;
    seconds: number;
    /** 长度恒为 24 的各小时播放次数（按本地时区） */
    hours: number[];
    tracks: Record<string, DayTrackStat>;
}

export interface PlayStatsData {
    version: number;
    /** 保留期内合计（与 days 求和一致，写的时候同步维护） */
    totals: { plays: number; seconds: number };
    tracks: Record<string, TrackStat>;
    days: Record<string, DayStat>;
}

/** 挂接播放器事件采集所需的订阅能力（由 app/container 注入，core 不反向依赖 player） */
export interface PlaybackStatsDeps {
    subscribePlaybackStarted(cb: (item: MusicItem) => void): () => void;
    subscribeCurrentMusic(cb: (item: MusicItem | null) => void): () => void;
    subscribePlaybackState(cb: (state: string) => void): () => void;
    subscribeProgress(
        cb: (position: number, duration: number) => void,
    ): () => void;
    now(): number;
}

/** 播放统计端口：记录收听、读取快照、清空 */
export interface IPlayStats {
    /** 挂接 player 事件开始采集；幂等 */
    start(): void;
    /** 停止采集（主要给测试 / 生命周期收尾用） */
    stop(): void;
    /** 记录一次有效收听；seconds 低于门槛或非法输入直接丢弃 */
    record(item: MusicItem, seconds: number, at?: number): void;
    /** 当前统计快照（只读；React 侧用 usePlayStats / usePlayReport 订阅） */
    getStats(): PlayStatsData;
    /** 清空全部统计（不影响播放历史） */
    clear(): void;
}
