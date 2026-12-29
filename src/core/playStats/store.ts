/**
 * 听歌统计的 live 真相源：整份 PlayStatsData 快照
 * PlayStats 每次写入都产出新对象经 setPlayStats 发布（不原地 mutate），React 通过 usePlayStats 订阅
 * 走 uiMirror：后台连播时每次结算都会写统计，若直写 atom 会在后台积攒 React 提交
 */
import { atom } from 'jotai';

import { publishToUi, readLatest } from '@/infra/uiMirror';

import { createEmptyStats } from './data';

import type { PlayStatsData } from './types';

export const playStatsAtom = atom<PlayStatsData>(createEmptyStats());

/** 读取当前统计快照；仅允许通过 setPlayStats 替换 */
export function getPlayStats(): PlayStatsData {
    return readLatest(playStatsAtom);
}

/** 发布新统计快照；传入新对象以触发订阅更新 */
export function setPlayStats(next: PlayStatsData): void {
    publishToUi(playStatsAtom, next);
}
