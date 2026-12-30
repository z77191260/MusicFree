/**
 * 智能歌单规则的匹配逻辑：候选快照 + 规则 → 是否命中（纯函数）
 * 规则 schema / 校验收敛在 utils/smartListRules，本模块只做筛选判定
 */
import type { MusicItem } from '@/types';
import type { SmartListRule } from '@/utils/smartListRules';

export type { SmartListRule } from '@/utils/smartListRules';

/** 匹配用的曲目快照：曲目本体 + 从本地库 / 评分 / 统计拼出的可筛选属性 */
export interface SmartListCandidate {
    item: MusicItem;
    /** 0 = 未评分 */
    rating: number;
    plays: number;
    /** 本地库流派原文（多值以「; 」连接）；无本地元数据为空串 */
    genre: string;
    /** 发行年份；0 = 未知 */
    year: number;
    /** 本地库首次发现时间（ms）；0 = 未知 */
    addedAt: number;
}

/** 单条规则是否命中候选（全部已填条件同时成立） */
export function matchesRule(
    candidate: SmartListCandidate,
    rule: SmartListRule,
    now: number,
): boolean {
    if (rule.ratingMin !== undefined || rule.ratingMax !== undefined) {
        if (candidate.rating <= 0) {
            return false;
        }
        if (rule.ratingMin !== undefined && candidate.rating < rule.ratingMin) {
            return false;
        }
        if (rule.ratingMax !== undefined && candidate.rating > rule.ratingMax) {
            return false;
        }
    }
    if (rule.playsMin !== undefined && candidate.plays < rule.playsMin) {
        return false;
    }
    if (rule.yearMin !== undefined || rule.yearMax !== undefined) {
        if (candidate.year <= 0) {
            return false;
        }
        if (rule.yearMin !== undefined && candidate.year < rule.yearMin) {
            return false;
        }
        if (rule.yearMax !== undefined && candidate.year > rule.yearMax) {
            return false;
        }
    }
    if (rule.genre) {
        const query = rule.genre.trim().toLowerCase();
        if (query.length > 0 && !candidate.genre.toLowerCase().includes(query)) {
            return false;
        }
    }
    if (rule.keyword) {
        const query = rule.keyword.trim().toLowerCase();
        if (query.length > 0) {
            const haystack =
                `${candidate.item.title} ${candidate.item.artist} ${candidate.item.album}`.toLowerCase();
            if (!haystack.includes(query)) {
                return false;
            }
        }
    }
    if (rule.minDuration !== undefined || rule.maxDuration !== undefined) {
        const duration = candidate.item.duration ?? 0;
        if (!(duration > 0)) {
            return false;
        }
        if (rule.minDuration !== undefined && duration < rule.minDuration) {
            return false;
        }
        if (rule.maxDuration !== undefined && duration > rule.maxDuration) {
            return false;
        }
    }
    if (rule.addedWithinDays !== undefined) {
        if (!(candidate.addedAt > 0)) {
            return false;
        }
        if (now - candidate.addedAt > rule.addedWithinDays * 86_400_000) {
            return false;
        }
    }
    return true;
}
