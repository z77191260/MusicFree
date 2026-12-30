/**
 * 输出增益控制器：按曲目结算响度对齐（ReplayGain）增益，拆成两路下发
 * - 负增益（衰减）：播放器音量 setVolume（0..1，完整生效）
 * - 正增益（抬升）：音效链增益余量节点（host 前级），由链尾限幅器兜底，突破播放器音量上限 1
 * 淡入淡出 / 交叉过渡全部由原生按绝对时间推进（不依赖 JS 定时器），JS 不参与包络，
 * 避免应用在后台时音量停在淡入低点、回前台才恢复。
 */
import { audioEngine } from '@/native/audioEngine';
import { isLocalPlatform, mediaKey } from '@/utils/media';

import {
    computeGainDb,
    hasMeasure,
    replayGainFromFields,
    replayGainFromSource,
    type ReplayGainPair,
    type ReplayGainMeasure,
} from './replayGain';

import type { IConfig } from '@/core/config';
import type { IMediaMeta } from '@/core/mediaMeta';
import type { MusicItem } from '@/types';

/** 标签解析结果缓存上限（按 mediaKey） */
const TAG_CACHE_LIMIT = 300;

const tagCache = new Map<string, ReplayGainPair | null>();

/** 标签被编辑后清掉该曲的 ReplayGain 缓存，下次播放重新读取 */
export function invalidateReplayGainCache(itemKey?: string): void {
    if (itemKey === undefined) {
        tagCache.clear();
        return;
    }
    for (const key of [...tagCache.keys()]) {
        if (key === itemKey || key.startsWith(`${itemKey}|`)) {
            tagCache.delete(key);
        }
    }
}

function fileLocationOf(item: MusicItem, mediaMeta: IMediaMeta): string | null {
    if (isLocalPlatform(item.platform) && item.url) {
        return item.url;
    }
    if (typeof mediaMeta.getLocalFiles !== 'function') {
        return null;
    }
    const local = mediaMeta.getLocalFiles({
        platform: item.platform,
        id: item.id,
    })[0];
    return local?.path ?? null;
}

/** 从曲目内嵌响度（MusicItem.source 各档位中的 loudness/peak）取兜底测量值 */
function sourceMeasure(item: MusicItem): ReplayGainPair | null {
    const sources = item.source;
    if (!sources) {
        return null;
    }
    for (const source of Object.values(sources)) {
        if (!source) {
            continue;
        }
        const pair = replayGainFromSource(source);
        if (hasMeasure(pair.track)) {
            return pair;
        }
    }
    return null;
}

async function resolvePair(
    item: MusicItem,
    mediaMeta: IMediaMeta,
): Promise<ReplayGainPair | null> {
    const key = mediaKey(item);
    if (tagCache.has(key)) {
        return tagCache.get(key) ?? null;
    }
    let pair: ReplayGainPair | null = null;
    const location = fileLocationOf(item, mediaMeta);
    if (location) {
        try {
            // 懒加载：audioTags 依赖 RNFS（ESM），避免仅导入 Player 的单测在模块初始化时失败
            const { readTags } = require('@/infra/audioTags') as typeof import('@/infra/audioTags');
            const snapshot = await readTags(location);
            const fromTags = replayGainFromFields(snapshot.fields);
            if (hasMeasure(fromTags.track) || hasMeasure(fromTags.album)) {
                pair = fromTags;
            }
        } catch {
            // 无标签 / 不支持格式：落到音源响度
        }
    }
    if (!pair) {
        pair = sourceMeasure(item);
    }
    if (tagCache.size >= TAG_CACHE_LIMIT) {
        const oldest = tagCache.keys().next().value;
        if (oldest !== undefined) {
            tagCache.delete(oldest);
        }
    }
    tagCache.set(key, pair);
    return pair;
}

export interface OutputGainDeps {
    config: IConfig;
    mediaMeta: IMediaMeta;
    /** 把响度对齐正增益（dB）写入音效链；不传时正增益不生效（仅衰减） */
    setReplayGainDb?: (db: number) => void;
}

/**
 * 响度增益控制器：每曲解析一次标签，按设置算增益，负走音量、正走音效链
 * 生命周期与 Player 相同；onStarted/onProgress/onState 保留为兼容空实现（包络已下沉原生）
 */
export class OutputGain {
    readonly #config: IConfig;
    readonly #mediaMeta: IMediaMeta;
    readonly #setReplayGainDb: ((db: number) => void) | undefined;
    #pair: ReplayGainPair | null = null;
    /** setCurrent 的异步解析令牌：切歌后迟到的标签读取结果直接丢弃 */
    #token = 0;
    /** 末次下发的音量 / 链增益，避免重复调用 */
    #appliedVolume = -1;
    #appliedBoost = -1;

    constructor(deps: OutputGainDeps) {
        this.#config = deps.config;
        this.#mediaMeta = deps.mediaMeta;
        this.#setReplayGainDb = deps.setReplayGainDb;
    }

    async setCurrent(item: MusicItem | null): Promise<void> {
        this.#token += 1;
        const token = this.#token;
        this.#pair = null;
        // 切歌先回到中性增益，上一首的响度补偿不能带到新曲
        this.#applyVolume(1);
        this.#applyBoost(0);
        if (!item) {
            return;
        }
        let pair: ReplayGainPair | null = null;
        try {
            pair = await resolvePair(item, this.#mediaMeta);
        } catch {
            pair = null;
        }
        if (token !== this.#token) {
            return;
        }
        this.#pair = pair;
        this.#apply();
    }

    /** 兼容旧调用：淡入已由原生在真正开播时统一处理 */
    onStarted(_item?: MusicItem): void {}

    onProgress(_progress: unknown): void {}

    onState(_state: unknown): void {}

    /** 设置变更（开关 / 模式 / 预放大 / 防削波）后重新结算当前曲 */
    refresh(): void {
        this.#apply();
    }

    #apply(): void {
        if (!(this.#config.get('playback.replayGain') ?? false)) {
            this.#applyVolume(1);
            this.#applyBoost(0);
            return;
        }
        const pair = this.#pair;
        if (!pair) {
            this.#applyVolume(1);
            this.#applyBoost(0);
            return;
        }
        const mode = this.#config.get('playback.replayGainMode') ?? 'track';
        const measure: ReplayGainMeasure =
            mode === 'album' && hasMeasure(pair.album)
                ? pair.album
                : pair.track;
        const preamp = this.#config.get('playback.replayGainPreamp') ?? 0;
        const preventClip =
            this.#config.get('playback.replayGainPreventClip') ?? true;
        const db = computeGainDb(measure, preamp, preventClip);
        const negative = Math.min(db, 0);
        const positive = Math.max(db, 0);
        this.#applyVolume(Math.pow(10, negative / 20));
        this.#applyBoost(positive);
    }

    #applyVolume(scale: number): void {
        const volume = Math.round(
            Math.max(0, Math.min(1, scale)) * 1000,
        ) / 1000;
        if (Math.abs(volume - this.#appliedVolume) < 0.002) {
            return;
        }
        this.#appliedVolume = volume;
        try {
            const result = audioEngine.setVolume(volume);
            if (result && typeof result.catch === 'function') {
                result.catch(() => {
                    // 原生未就绪 / 停止态：音量下发失败不影响播放
                });
            }
        } catch {
            // 原生 / 测试替身未实现 setVolume：忽略
        }
    }

    #applyBoost(db: number): void {
        const boost = Math.round(Math.max(0, db) * 100) / 100;
        if (Math.abs(boost - this.#appliedBoost) < 0.01) {
            return;
        }
        this.#appliedBoost = boost;
        try {
            this.#setReplayGainDb?.(boost);
        } catch {
            // 音效链路不可用：正增益不生效，不影响播放
        }
    }
}
