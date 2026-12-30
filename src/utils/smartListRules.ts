/**
 * 智能歌单规则：落库 schema、值域常量、校验与规整纯函数（无依赖的叶子模块）
 * 放在 utils 供 core/config 的 ConfigSchema / configRules 与 core/smartLists 共用，避免 core 模块间运行时互引
 * 规则对候选曲目做「全部已填条件同时成立」过滤；未填的条件不参与判定（匹配逻辑在 core/smartLists）
 */

/** 最多允许保存的自定义智能歌单数 */
export const SMART_LIST_RULES_MAX = 30;

export const LOW_RATING_MIN = 1;
export const LOW_RATING_MAX = 4;
export const LONG_TRACK_SECONDS_MIN = 60;
export const LONG_TRACK_SECONDS_MAX = 7200;
export const SMART_LIST_MAX_ITEMS_MIN = 10;
export const SMART_LIST_MAX_ITEMS_MAX = 500;
export const RULE_LIMIT_MIN = 1;
export const RULE_LIMIT_MAX = 500;
export const RULE_NAME_MAX_LENGTH = 40;
export const RULE_TEXT_MAX_LENGTH = 60;
export const RULE_PLAYS_MAX = 1_000_000;
export const RULE_DURATION_MAX = 86_400;
export const RULE_DAYS_MAX = 3650;
export const RULE_YEAR_MIN = 1000;
export const RULE_YEAR_MAX = 9999;

/** 自定义智能歌单规则（落库在 config 的 smartLists.custom；全部筛选字段可选） */
export interface SmartListRule {
    id: string;
    name: string;
    /** 评分区间（含端点；1–5 星）；填了任一端则未评分曲目不入围 */
    ratingMin?: number;
    ratingMax?: number;
    /** 至少播放次数 */
    playsMin?: number;
    /** 发行年份区间（含端点） */
    yearMin?: number;
    yearMax?: number;
    /** 流派包含（忽略大小写子串） */
    genre?: string;
    /** 标题 / 歌手 / 专辑包含（忽略大小写子串） */
    keyword?: string;
    /** 时长下限 / 上限（秒） */
    minDuration?: number;
    maxDuration?: number;
    /** 最近多少天内添加（按本地库 addedAt） */
    addedWithinDays?: number;
    /** 最多曲目数（未设用全局上限） */
    limit?: number;
}

function isOptionalNumberInRange(
    value: unknown,
    min: number,
    max: number,
): boolean {
    return (
        value === undefined ||
        (typeof value === 'number' &&
            Number.isFinite(value) &&
            value >= min &&
            value <= max)
    );
}

function isOptionalText(value: unknown, maxLength: number): boolean {
    return (
        value === undefined ||
        (typeof value === 'string' && value.length <= maxLength)
    );
}

/** config 校验用：结构 + 值域（读回时非法规则整份回默认，不做迁就） */
export function isSmartListRule(value: unknown): value is SmartListRule {
    if (typeof value !== 'object' || value === null) {
        return false;
    }
    const rule = value as Record<string, unknown>;
    return (
        typeof rule.id === 'string' &&
        rule.id.trim().length > 0 &&
        rule.id.length <= 64 &&
        typeof rule.name === 'string' &&
        rule.name.trim().length > 0 &&
        rule.name.length <= RULE_NAME_MAX_LENGTH &&
        isOptionalNumberInRange(rule.ratingMin, 1, 5) &&
        isOptionalNumberInRange(rule.ratingMax, 1, 5) &&
        isOptionalNumberInRange(rule.playsMin, 0, RULE_PLAYS_MAX) &&
        isOptionalNumberInRange(rule.yearMin, RULE_YEAR_MIN, RULE_YEAR_MAX) &&
        isOptionalNumberInRange(rule.yearMax, RULE_YEAR_MIN, RULE_YEAR_MAX) &&
        isOptionalNumberInRange(rule.minDuration, 0, RULE_DURATION_MAX) &&
        isOptionalNumberInRange(rule.maxDuration, 0, RULE_DURATION_MAX) &&
        isOptionalNumberInRange(rule.addedWithinDays, 1, RULE_DAYS_MAX) &&
        isOptionalNumberInRange(rule.limit, RULE_LIMIT_MIN, RULE_LIMIT_MAX) &&
        isOptionalText(rule.genre, RULE_TEXT_MAX_LENGTH) &&
        isOptionalText(rule.keyword, RULE_TEXT_MAX_LENGTH)
    );
}

function clampOptionalNumber(
    raw: number | undefined,
    min: number,
    max: number,
    integer = false,
): number | undefined {
    if (raw === undefined || !Number.isFinite(raw)) {
        return undefined;
    }
    const clamped = Math.min(max, Math.max(min, raw));
    return integer ? Math.round(clamped) : clamped;
}

function cleanOptionalText(raw: string | undefined): string | undefined {
    const text = raw?.trim();
    return text ? text.slice(0, RULE_TEXT_MAX_LENGTH) : undefined;
}

/**
 * 把编辑器产出 / 外部读入的规则规整成合法落库形态：夹值域、去空白、丢非法字段
 * 名称为空（或 id 为空）返回 null，调用方按无效处理
 */
export function normalizeSmartListRule(
    input: SmartListRule,
): SmartListRule | null {
    const id = input.id?.trim();
    const name = input.name?.trim().slice(0, RULE_NAME_MAX_LENGTH);
    if (!id || !name) {
        return null;
    }
    const rule: SmartListRule = { id, name };
    const ratingMin = clampOptionalNumber(input.ratingMin, 1, 5);
    const ratingMax = clampOptionalNumber(input.ratingMax, 1, 5);
    if (ratingMin !== undefined) {
        rule.ratingMin = ratingMin;
    }
    if (ratingMax !== undefined) {
        rule.ratingMax = ratingMax;
    }
    const playsMin = clampOptionalNumber(input.playsMin, 0, RULE_PLAYS_MAX, true);
    if (playsMin !== undefined) {
        rule.playsMin = playsMin;
    }
    const yearMin = clampOptionalNumber(
        input.yearMin,
        RULE_YEAR_MIN,
        RULE_YEAR_MAX,
        true,
    );
    const yearMax = clampOptionalNumber(
        input.yearMax,
        RULE_YEAR_MIN,
        RULE_YEAR_MAX,
        true,
    );
    if (yearMin !== undefined) {
        rule.yearMin = yearMin;
    }
    if (yearMax !== undefined) {
        rule.yearMax = yearMax;
    }
    const genre = cleanOptionalText(input.genre);
    if (genre) {
        rule.genre = genre;
    }
    const keyword = cleanOptionalText(input.keyword);
    if (keyword) {
        rule.keyword = keyword;
    }
    const minDuration = clampOptionalNumber(
        input.minDuration,
        0,
        RULE_DURATION_MAX,
        true,
    );
    const maxDuration = clampOptionalNumber(
        input.maxDuration,
        0,
        RULE_DURATION_MAX,
        true,
    );
    if (minDuration !== undefined) {
        rule.minDuration = minDuration;
    }
    if (maxDuration !== undefined) {
        rule.maxDuration = maxDuration;
    }
    const addedWithinDays = clampOptionalNumber(
        input.addedWithinDays,
        1,
        RULE_DAYS_MAX,
        true,
    );
    if (addedWithinDays !== undefined) {
        rule.addedWithinDays = addedWithinDays;
    }
    const limit = clampOptionalNumber(
        input.limit,
        RULE_LIMIT_MIN,
        RULE_LIMIT_MAX,
        true,
    );
    if (limit !== undefined) {
        rule.limit = limit;
    }
    return rule;
}

let idCounter = 0;

/** 生成不与现有规则冲突的规则 id */
export function generateSmartListId(
    existing: readonly SmartListRule[],
): string {
    const used = new Set(existing.map(rule => rule.id));
    let id: string;
    do {
        idCounter += 1;
        id = `sl-${Date.now().toString(36)}-${idCounter.toString(36)}`;
    } while (used.has(id));
    return id;
}
