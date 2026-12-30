/**
 * 自动分类 / 智能歌单计算层：候选池拼装 + 各分类 / 自定义规则出列表（纯函数，可单测）
 * 数据来源由调用方以快照传入（本地库条目、评分、播放统计、历史、书签、CUE 分轨），
 * 本模块不触碰存储、inject 或 React
 */
import { mediaKey } from '@/utils/media';

import { matchesRule } from './rules';

import type {
    SmartListCandidate,
    SmartListRule,
} from './rules';
import type { LocalLibraryEntry } from '@/core/localMusic';
import type { TrackStat } from '@/core/playStats';
import type { RatingMap } from '@/core/ratings';
import type { MusicItem } from '@/types';

/** 内置自动分类键（顺序即展示顺序） */
export type SmartListCategory =
    | 'recentAdded'
    | 'mostPlayed'
    | 'topRated'
    | 'lowRated'
    | 'longTracks'
    | 'recentPlayed'
    | 'bookmarks'
    | 'cue';

export const SMART_LIST_CATEGORIES: readonly SmartListCategory[] = [
    'recentAdded',
    'mostPlayed',
    'topRated',
    'lowRated',
    'longTracks',
    'recentPlayed',
    'bookmarks',
    'cue',
];

export const CUSTOM_SELECTION_PREFIX = 'custom:';

/** 页面/首页卡片的选择键：内置分类或自定义智能歌单（custom:<ruleId>） */
export type SmartListSelection =
    | SmartListCategory
    | `custom:${string}`;

export function isCustomSelection(
    selection: string,
): selection is `custom:${string}` {
    return selection.startsWith(CUSTOM_SELECTION_PREFIX);
}

export function customSelectionOf(ruleId: string): `custom:${string}` {
    return `${CUSTOM_SELECTION_PREFIX}${ruleId}` as `custom:${string}`;
}

export function customSelectionRuleId(selection: `custom:${string}`): string {
    return selection.slice(CUSTOM_SELECTION_PREFIX.length);
}

/** 自动分类设置（读 config 的三个数值键；缺省用默认值） */
export interface SmartListSettings {
    lowRatingThreshold: number;
    longTrackSeconds: number;
    maxItems: number;
}

export const DEFAULT_SMART_LIST_SETTINGS: SmartListSettings = {
    lowRatingThreshold: 2,
    longTrackSeconds: 600,
    maxItems: 100,
};

/** 一次计算用到的全部数据快照 */
export interface SmartListSources {
    candidates: readonly SmartListCandidate[];
    stats: Readonly<Record<string, TrackStat>>;
    ratings: RatingMap;
    history: readonly MusicItem[];
    bookmarks: readonly MusicItem[];
    cueTracks: readonly MusicItem[];
    /** CUE 分轨首次后台刷新中（页面空态显示加载中） */
    cueLoading?: boolean;
}

const EMPTY_ITEMS: readonly MusicItem[] = [];

/** 复用 collator：大小写 / 变音不敏感 + 数字自然序（与本地库排序同一策略） */
const compareText: (a: string, b: string) => number =
    typeof Intl !== 'undefined' && typeof Intl.Collator === 'function'
        ? new Intl.Collator(undefined, {
              sensitivity: 'base',
              numeric: true,
          }).compare
        : (a, b) => a.localeCompare(b);

/** 播放统计条目 → 曲目（无封面 / 时长的兜底字段按空值） */
export function statToItem(stat: TrackStat): MusicItem {
    return {
        platform: stat.platform,
        id: stat.id,
        title: stat.title,
        artist: stat.artist,
        album: stat.album,
        artwork: stat.artwork,
        duration: 0,
    };
}

/** 按 mediaKey 去重（保持顺序） */
export function dedupeByKey(items: readonly MusicItem[]): MusicItem[] {
    const seen = new Set<string>();
    const result: MusicItem[] = [];
    for (const item of items) {
        const key = JSON.stringify([item.platform, item.id]);
        if (seen.has(key)) {
            continue;
        }
        seen.add(key);
        result.push(item);
    }
    return result;
}

/**
 * 拼候选池：本地库条目（带流派 / 年份 / 添加时间）为主，补上只出现在评分或统计里的曲目
 * 按 mediaKey 去重；评分与播放次数按 mediaKey 回填到每条候选
 */
export function buildCandidates(
    entries: readonly LocalLibraryEntry[],
    ratings: RatingMap,
    stats: Readonly<Record<string, TrackStat>>,
): SmartListCandidate[] {
    const candidates: SmartListCandidate[] = [];
    const seen = new Set<string>();
    for (const { item, meta } of entries) {
        const key = mediaKey(item);
        if (seen.has(key)) {
            continue;
        }
        seen.add(key);
        candidates.push({
            item,
            rating: ratings[key]?.rating ?? 0,
            plays: stats[key]?.plays ?? 0,
            genre: meta?.genre ?? '',
            year: meta?.year ?? 0,
            addedAt: meta?.addedAt ?? 0,
        });
    }
    for (const [key, entry] of Object.entries(ratings)) {
        if (seen.has(key)) {
            continue;
        }
        seen.add(key);
        candidates.push({
            item: entry.item,
            rating: entry.rating,
            plays: stats[key]?.plays ?? 0,
            genre: '',
            year: 0,
            addedAt: 0,
        });
    }
    for (const [key, stat] of Object.entries(stats)) {
        if (seen.has(key)) {
            continue;
        }
        seen.add(key);
        candidates.push({
            item: statToItem(stat),
            rating: 0,
            plays: stat.plays,
            genre: '',
            year: 0,
            addedAt: 0,
        });
    }
    return candidates;
}

/** 自定义规则过滤 + 排序（评分高→低、播放多→少、标题自然序）+ 截断 */
export function filterCandidatesByRule(
    candidates: readonly SmartListCandidate[],
    rule: SmartListRule,
    now: number,
    defaultLimit: number,
): readonly MusicItem[] {
    const matched = candidates.filter(candidate =>
        matchesRule(candidate, rule, now),
    );
    matched.sort(
        (a, b) =>
            b.rating - a.rating ||
            b.plays - a.plays ||
            compareText(a.item.title, b.item.title),
    );
    const limit = Math.max(
        1,
        Math.floor(rule.limit ?? defaultLimit),
    );
    return matched.slice(0, limit).map(candidate => candidate.item);
}

function byAddedAtDesc(a: SmartListCandidate, b: SmartListCandidate): number {
    return (
        b.addedAt - a.addedAt ||
        compareText(a.item.title, b.item.title)
    );
}

function byDurationDesc(a: SmartListCandidate, b: SmartListCandidate): number {
    return (
        (b.item.duration ?? 0) - (a.item.duration ?? 0) ||
        compareText(a.item.title, b.item.title)
    );
}

/**
 * 计算某个选择键（内置分类 / 自定义规则）的曲目列表，按设置与规则上限截断
 * 自定义规则缺失（已删除）返回空列表；now 供「最近 N 天添加」判定
 */
export function buildSmartListItems(
    selection: SmartListSelection,
    sources: SmartListSources,
    rules: readonly SmartListRule[],
    settings: SmartListSettings,
    now: number,
): readonly MusicItem[] {
    const cap = Math.max(1, Math.floor(settings.maxItems));
    if (isCustomSelection(selection)) {
        const id = customSelectionRuleId(selection);
        const rule = rules.find(item => item.id === id);
        if (!rule) {
            return EMPTY_ITEMS;
        }
        return filterCandidatesByRule(sources.candidates, rule, now, cap);
    }
    switch (selection) {
        case 'recentAdded':
            return [...sources.candidates]
                .filter(candidate => candidate.addedAt > 0)
                .sort(byAddedAtDesc)
                .slice(0, cap)
                .map(candidate => candidate.item);
        case 'mostPlayed':
            return dedupeByKey(
                Object.values(sources.stats)
                    .sort(
                        (a, b) =>
                            b.plays - a.plays || b.seconds - a.seconds,
                    )
                    .slice(0, cap)
                    .map(statToItem),
            );
        case 'topRated':
            return Object.values(sources.ratings)
                .sort((a, b) => b.rating - a.rating || b.at - a.at)
                .slice(0, cap)
                .map(entry => entry.item);
        case 'lowRated':
            return Object.values(sources.ratings)
                .filter(
                    entry => entry.rating <= settings.lowRatingThreshold,
                )
                .sort((a, b) => a.rating - b.rating || b.at - a.at)
                .slice(0, cap)
                .map(entry => entry.item);
        case 'longTracks':
            return [...sources.candidates]
                .filter(
                    candidate =>
                        (candidate.item.duration ?? 0) >=
                        settings.longTrackSeconds,
                )
                .sort(byDurationDesc)
                .slice(0, cap)
                .map(candidate => candidate.item);
        case 'recentPlayed':
            return sources.history.slice(0, cap);
        case 'bookmarks':
            return sources.bookmarks.slice(0, cap);
        case 'cue':
            return sources.cueTracks.slice(0, cap);
        default:
            return EMPTY_ITEMS;
    }
}
