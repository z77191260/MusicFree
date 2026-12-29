/**
 * 听歌统计的 React hooks：只读快照 + 按范围现算的报告
 * 写入通过命令式 playStats（IPlayStats）完成，页面不直接改统计
 */
import { useAtomValue } from 'jotai';
import { useMemo } from 'react';

import { buildReport } from './report';
import { playStatsAtom } from './store';

import type { PlayReport } from './report';
import type { PlayStatsData, ReportRange } from './types';

/** 订阅完整统计快照（面向重渲频率低的报告页） */
export function usePlayStats(): PlayStatsData {
    return useAtomValue(playStatsAtom);
}

/** 按当前范围（本周 / 本月 / 全部）计算报告；数据或范围变化时重算 */
export function usePlayReport(range: ReportRange): PlayReport {
    const data = usePlayStats();
    return useMemo(() => buildReport(data, range, Date.now()), [data, range]);
}
