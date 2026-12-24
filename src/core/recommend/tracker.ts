import { mediaKey } from '@/utils/media';

import type { FeedbackEvent } from './types';
import type { MusicItem } from '@/types';

/** 判定为「完整收听」的最短秒数：低于此值切走视为跳过负反馈 */
const SKIP_THRESHOLD_SECONDS = 15;
/** 播到结尾的比例阈值：达到即视为听完（completed） */
const COMPLETED_RATIO = 0.9;
/** 低于此秒数视为加载 / 误触，不参与完成度打分 */
export const MIN_TRACK_FEEDBACK_SECONDS = 8;

interface PlayingSlot {
    key: string;
    startedAt: number;
    /** 进度回调上报过的最大播放位置（秒） */
    maxPosition: number;
    /** 曲目总时长（秒），0 表示未知 */
    duration: number;
}

export interface TrackerDeps {
    subscribePlaybackStarted(cb: (item: MusicItem) => void): () => void;
    subscribeCurrentMusic(cb: (item: MusicItem | null) => void): () => void;
    subscribePlaybackState(cb: (state: string) => void): () => void;
    subscribeProgress(
        cb: (position: number, duration: number) => void,
    ): () => void;
    addFeedback(event: FeedbackEvent): void;
    now(): number;
}

/**
 * 从播放器事件采集正/负反馈
 *
 * 只记录「开始播放 → 离开该曲」这一段的实际收听位置：
 * - 记录最大播放位置与曲目总时长，算出听完比例 ratio（0~1）与是否播到结尾 completed；
 * - 开始时 15 秒内切走 = skip，超过 15 秒 = play（旧字段保留兼容）；
 * - 暂停不算离开；加载失败（无任何进度）也不算完整收听。
 * 所有订阅异常都被隔离，绝不影响播放链路。
 */
export function attachFeedbackTracker(deps: TrackerDeps): () => void {
    let slot: PlayingSlot | null = null;

    const settle = () => {
        if (!slot) {
            return;
        }
        const finished = slot;
        slot = null;
        const wall = Math.max(0, (deps.now() - finished.startedAt) / 1000);
        const seconds = Math.min(
            3600,
            finished.maxPosition > 0 ? finished.maxPosition : wall,
        );
        const played =
            finished.maxPosition > 0 && seconds >= SKIP_THRESHOLD_SECONDS;
        const duration = finished.duration > 0 ? finished.duration : 0;
        const ratio =
            duration > 0 ? Math.min(1, seconds / duration) : undefined;
        const completed = ratio !== undefined && ratio >= COMPLETED_RATIO;
        try {
            deps.addFeedback({
                key: finished.key,
                kind: played ? 'play' : 'skip',
                at: deps.now(),
                seconds: Math.round(seconds * 10) / 10,
                ...(ratio !== undefined
                    ? { ratio: Math.round(ratio * 1000) / 1000, duration }
                    : {}),
                ...(completed ? { completed: true } : {}),
            });
        } catch {
            // 反馈写入失败不影响播放
        }
    };

    const offStart = deps.subscribePlaybackStarted(item => {
        settle();
        slot = {
            key: mediaKey(item),
            startedAt: deps.now(),
            maxPosition: 0,
            duration:
                typeof item.duration === 'number' && item.duration > 0
                    ? item.duration
                    : 0,
        };
    });
    const offCurrent = deps.subscribeCurrentMusic(item => {
        if (slot && (item === null || mediaKey(item) !== slot.key)) {
            settle();
        }
    });
    const offState = deps.subscribePlaybackState(state => {
        if (state === 'stopped' || state === 'idle' || state === 'error') {
            settle();
        }
    });
    const offProgress = deps.subscribeProgress((position, duration) => {
        if (!slot) {
            return;
        }
        if (Number.isFinite(position) && position > slot.maxPosition) {
            slot.maxPosition = position;
        }
        if (Number.isFinite(duration) && duration > 0 && slot.duration === 0) {
            slot.duration = duration;
        }
    });

    return () => {
        offStart();
        offCurrent();
        offState();
        offProgress();
    };
}
