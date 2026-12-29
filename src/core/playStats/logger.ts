/**
 * 播放事件 → 听歌统计采集器
 * 只统计「真正在播」的时长：取进度回调里到达过的最大播放位置（不用墙上时钟，避免加载 / 缓冲被算成收听）
 * 离开当前曲的方式（切歌、停止、出错、重新起播）都会结算；暂停不结算，恢复后继续累积
 */
import { mediaKey } from '@/utils/media';

import { MIN_COUNTED_PLAY_SECONDS } from './types';

import type { PlaybackStatsDeps } from './types';
import type { MusicItem } from '@/types';

export interface PlayStatsTrackerDeps extends PlaybackStatsDeps {
    recordPlay(item: MusicItem, seconds: number, at: number): void;
}

interface PlayingSlot {
    item: MusicItem;
    key: string;
    /** 进度回调到达过的最大位置（秒） */
    maxPosition: number;
    /** 曲目总时长（秒），0 表示未知 */
    duration: number;
}

/** 结束播放态：这些状态一出现即视为本次收听结束 */
const SETTLED_STATES = new Set(['stopped', 'idle', 'error']);

export function attachPlayStatsTracker(deps: PlayStatsTrackerDeps): () => void {
    let slot: PlayingSlot | null = null;

    const settle = () => {
        if (!slot) {
            return;
        }
        const finished = slot;
        slot = null;
        const raw =
            finished.duration > 0
                ? Math.min(finished.maxPosition, finished.duration)
                : finished.maxPosition;
        if (!Number.isFinite(raw) || raw < MIN_COUNTED_PLAY_SECONDS) {
            return;
        }
        try {
            deps.recordPlay(finished.item, raw, deps.now());
        } catch {
            // 统计写入失败不影响播放
        }
    };

    const offStart = deps.subscribePlaybackStarted(item => {
        settle();
        slot = {
            item,
            key: mediaKey(item),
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
        if (SETTLED_STATES.has(state)) {
            settle();
        }
    });
    const offProgress = deps.subscribeProgress((position, duration) => {
        if (!slot) {
            return;
        }
        if (
            Number.isFinite(position) &&
            position > 0 &&
            position > slot.maxPosition
        ) {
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
