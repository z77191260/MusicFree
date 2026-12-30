/**
 * 自动分类 / 智能歌单：纯计算与规则导出（React / 存储相关见 hooks 与调用方）
 * 首页入口卡与自动分类页共用同一份分类顺序与键名，避免两处各排一套
 */
export {
    CUSTOM_SELECTION_PREFIX,
    DEFAULT_SMART_LIST_SETTINGS,
    SMART_LIST_CATEGORIES,
    buildCandidates,
    buildSmartListItems,
    customSelectionOf,
    customSelectionRuleId,
    dedupeByKey,
    filterCandidatesByRule,
    isCustomSelection,
    statToItem,
} from './compute';
export type {
    SmartListCategory,
    SmartListSelection,
    SmartListSettings,
    SmartListSources,
} from './compute';
export type { SmartListCandidate, SmartListRule } from './rules';
export { matchesRule } from './rules';
export {
    LONG_TRACK_SECONDS_MAX,
    LONG_TRACK_SECONDS_MIN,
    LOW_RATING_MAX,
    LOW_RATING_MIN,
    RULE_LIMIT_MAX,
    RULE_LIMIT_MIN,
    RULE_NAME_MAX_LENGTH,
    RULE_TEXT_MAX_LENGTH,
    SMART_LIST_MAX_ITEMS_MAX,
    SMART_LIST_MAX_ITEMS_MIN,
    SMART_LIST_RULES_MAX,
    generateSmartListId,
    isSmartListRule,
    normalizeSmartListRule,
} from '@/utils/smartListRules';
