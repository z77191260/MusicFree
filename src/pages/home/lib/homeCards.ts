/**
 * 自定义首页入口卡配置：持久化形态与纯逻辑
 * 卡片顺序、尺寸、隐藏状态都存进 appearance.homeCards；隐藏的卡片保留条目，方便随时加回
 * 纯函数、零副作用：读回校验、挪位、切换尺寸、隐藏/加回都在这里
 */
export type HomeCardId =
    | 'dailyRecommend'
    | 'guessYouLike'
    | 'history'
    | 'localMusic'
    | 'downloadManager'
    | 'topList'
    | 'recommend'
    | 'smartLists';

export type HomeCardSize = 'small' | 'wide' | 'full';

export interface HomeCardConfig {
    id: HomeCardId;
    size: HomeCardSize;
    hidden?: boolean;
}

const SIZES: readonly HomeCardSize[] = ['small', 'wide', 'full'];

/** 全部可用入口卡 id；顺序即默认展示顺序 */
export const HOME_CARD_IDS: readonly HomeCardId[] = [
    'dailyRecommend',
    'guessYouLike',
    'history',
    'localMusic',
    'downloadManager',
    'topList',
    'recommend',
    'smartLists',
];

const DEFAULT_CARDS: Record<HomeCardId, HomeCardSize> = {
    dailyRecommend: 'full',
    guessYouLike: 'full',
    history: 'full',
    localMusic: 'small',
    downloadManager: 'small',
    topList: 'small',
    recommend: 'small',
    smartLists: 'full',
};

/** 默认布局：三张带封面的通栏内容卡 + 四个类型入口 + 自动分类带 */
export const DEFAULT_HOME_CARDS: readonly HomeCardConfig[] = HOME_CARD_IDS.map(
    id => ({ id, size: DEFAULT_CARDS[id] }),
);

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCardId(value: unknown): value is HomeCardId {
    return (
        typeof value === 'string' &&
        (HOME_CARD_IDS as readonly string[]).includes(value)
    );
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
            const card: HomeCardConfig = {
                id: item.id,
                size: isCardSize(item.size)
                    ? item.size
                    : DEFAULT_CARDS[item.id],
            };
            if (item.hidden === true) {
                card.hidden = true;
            }
            byId.set(item.id, card);
        }
    }
    for (const id of HOME_CARD_IDS) {
        if (!byId.has(id)) {
            order.push(id);
            byId.set(id, { id, size: DEFAULT_CARDS[id] });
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

/** 尺寸循环：small → wide → full → small */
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
    moveHomeCard,
    normalizeHomeCards,
    reorderHomeCard,
    setHomeCardHidden,
};
