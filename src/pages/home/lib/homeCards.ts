/**
 * 自定义首页入口卡配置：持久化形态与纯逻辑
 * 卡片顺序、尺寸、隐藏状态都存进 appearance.homeCards；隐藏的卡片保留条目，方便随时加回
 * 纯函数、零副作用：读回校验、挪位、切换尺寸、隐藏/加回都在这里
 */
import { SMART_LIST_CATEGORIES } from '@/core/smartLists';

import type { SmartListCategory } from '@/core/smartLists';

export type BaseHomeCardId =
    | 'dailyRecommend'
    | 'guessYouLike'
    | 'history'
    | 'localMusic'
    | 'downloadManager'
    | 'topList'
    | 'recommend'
    | 'smartLists';

/** 自动分类拆分出来的独立文件夹卡：一个分类一张卡 */
export type SmartFolderCardId = `smart:${SmartListCategory}`;

export type HomeCardId = BaseHomeCardId | SmartFolderCardId;

export type HomeCardSize = 'mini' | 'small' | 'wide' | 'full';

export interface HomeCardConfig {
    id: HomeCardId;
    size: HomeCardSize;
    hidden?: boolean;
}

/** 切换顺序：小格 → 宽格 → 通栏 → 迷你 → 小格 */
const SIZES: readonly HomeCardSize[] = ['small', 'wide', 'full', 'mini'];

/** 拆出来的自动分类文件夹卡 id（顺序与自动分类页一致） */
export const SMART_FOLDER_CARD_IDS: readonly SmartFolderCardId[] =
    SMART_LIST_CATEGORIES.map(category => `smart:${category}` as const);

/** 全部可用入口卡 id；顺序即默认展示顺序（自动分类文件夹卡默认收在「未显示」里） */
export const HOME_CARD_IDS: readonly HomeCardId[] = [
    'dailyRecommend',
    'guessYouLike',
    'history',
    'localMusic',
    'downloadManager',
    'topList',
    'recommend',
    'smartLists',
    ...SMART_FOLDER_CARD_IDS,
];

const DEFAULT_CARDS: Record<BaseHomeCardId, HomeCardSize> = {
    dailyRecommend: 'full',
    guessYouLike: 'full',
    history: 'full',
    localMusic: 'small',
    downloadManager: 'small',
    topList: 'small',
    recommend: 'small',
    smartLists: 'full',
};

/** 默认布局：三张带封面的通栏内容卡 + 四个类型入口 + 自动分类带；拆分卡默认隐藏，按需加回 */
export const DEFAULT_HOME_CARDS: readonly HomeCardConfig[] = HOME_CARD_IDS.map(
    id => defaultCardOf(id),
);

function isSmartFolderCard(id: string): id is SmartFolderCardId {
    return id.startsWith('smart:');
}

function smartCategoryOf(id: SmartFolderCardId): SmartListCategory {
    return id.slice('smart:'.length) as SmartListCategory;
}

function isCardId(value: unknown): value is HomeCardId {
    return (
        typeof value === 'string' &&
        (HOME_CARD_IDS as readonly string[]).includes(value)
    );
}

/** 某张卡未配置时的默认形态：拆分卡默认隐藏、小格 */
function defaultCardOf(id: HomeCardId): HomeCardConfig {
    if (isSmartFolderCard(id)) {
        return { id, size: 'small', hidden: true };
    }
    return { id, size: DEFAULT_CARDS[id as BaseHomeCardId] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCardSize(value: unknown): value is HomeCardSize {
    return (
        typeof value === 'string' &&
        (SIZES as readonly string[]).includes(value)
    );
}

/**
 * 读回不可信配置：按持久化数组顺序还原（顺序是用户拖/移出来的，绝不能按固定 id 表重排）
 * 重复 id 后者覆盖、非法 size 回落默认、缺失的入口按默认补在末尾
 * 补齐缺失入口保证升级后新增的卡片不会被永久隐藏
 */
function normalizeHomeCards(raw: unknown): HomeCardConfig[] {
    const byId = new Map<HomeCardId, HomeCardConfig>();
    const order: HomeCardId[] = [];
    if (Array.isArray(raw)) {
        for (const item of raw) {
            if (!isRecord(item) || !isCardId(item.id)) {
                continue;
            }
            if (!byId.has(item.id)) {
                order.push(item.id);
            }
            const fallback = defaultCardOf(item.id);
            const card: HomeCardConfig = {
                id: item.id,
                size: isCardSize(item.size) ? item.size : fallback.size,
            };
            // 已出现在配置里的条目即视为用户已定制过：不在读回时补 hidden，
            // 否则「从隐藏里加回」的拆分卡又会被默认隐藏覆盖
            if (item.hidden === true) {
                card.hidden = true;
            }
            byId.set(item.id, card);
        }
    }
    for (const id of HOME_CARD_IDS) {
        if (!byId.has(id)) {
            order.push(id);
            byId.set(id, { ...defaultCardOf(id) });
        }
    }
    return order.map(id => byId.get(id)!);
}

/** 按数组顺序与相邻项交换位置（delta = ±1）；越界返回原数组 */
function moveHomeCard(
    cards: readonly HomeCardConfig[],
    id: HomeCardId,
    delta: number,
): HomeCardConfig[] {
    const index = cards.findIndex(c => c.id === id);
    const target = index + delta;
    if (index < 0 || target < 0 || target >= cards.length || delta === 0) {
        return [...cards];
    }
    const next = [...cards];
    const current = next[index]!;
    next[index] = next[target]!;
    next[target] = current;
    return next;
}

/** 拖拽落位：把 fromId 插到 toIndex 处，其余卡片顺延 */
function reorderHomeCard(
    cards: readonly HomeCardConfig[],
    fromId: HomeCardId,
    toIndex: number,
): HomeCardConfig[] {
    const from = cards.findIndex(c => c.id === fromId);
    if (from < 0 || toIndex < 0 || toIndex >= cards.length || from === toIndex) {
        return [...cards];
    }
    const next = [...cards];
    const [moved] = next.splice(from, 1);
    next.splice(toIndex, 0, moved!);
    return next;
}

/** 尺寸循环：small → wide → full → mini → small */
function cycleHomeCardSize(
    cards: readonly HomeCardConfig[],
    id: HomeCardId,
): HomeCardConfig[] {
    return cards.map(card =>
        card.id === id
            ? {
                  ...card,
                  size: SIZES[(SIZES.indexOf(card.size) + 1) % SIZES.length]!,
              }
            : card,
    );
}

function setHomeCardHidden(
    cards: readonly HomeCardConfig[],
    id: HomeCardId,
    hidden: boolean,
): HomeCardConfig[] {
    return cards.map(card =>
        card.id === id
            ? hidden
                ? { ...card, hidden: true }
                : { id: card.id, size: card.size }
            : card,
    );
}

export {
    DEFAULT_CARDS,
    SIZES,
    cycleHomeCardSize,
    isSmartFolderCard,
    moveHomeCard,
    normalizeHomeCards,
    reorderHomeCard,
    setHomeCardHidden,
    smartCategoryOf,
};
