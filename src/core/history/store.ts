/**
 * 播放历史的 live 真相源：保存 newest-first 的 MusicItem[] 快照
 * History 通过 setHistory 替换整表，React 侧通过 useHistory 订阅；变更一律使用新数组，不原地 mutate 或复用旧引用
 *
 * 发布与读取走 `uiMirror`：后台自动连播时每切一首都会写历史，
 * 若在后台直写 atom，回前台前会积攒多次 React 提交（与其他 store 同因）
 */
import { atom } from 'jotai';

import { publishToUi, readLatest } from '@/infra/uiMirror';

import type { MusicItem } from '@/types';

export const historyAtom = atom<readonly MusicItem[]>([]);

/** 读取当前历史，供 History / React 使用；仅允许通过 setHistory 替换整表 */
export function getHistory(): readonly MusicItem[] {
    return readLatest(historyAtom);
}

/** 发布新历史表；传入新数组以触发订阅更新 */
export function setHistory(next: readonly MusicItem[]): void {
    publishToUi(historyAtom, next);
}
