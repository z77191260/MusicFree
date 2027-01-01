import {
    cycleHomeCardSize,
    DEFAULT_HOME_CARDS,
    HOME_CARD_IDS,
    SMART_FOLDER_CARD_IDS,
    isSmartFolderCard,
    moveHomeCard,
    normalizeHomeCards,
    reorderHomeCard,
    setHomeCardHidden,
    smartCategoryOf,
} from './homeCards';

describe('自定义首页入口卡', () => {
    it('读回补齐缺失卡片、过滤未知 id、非法尺寸回落默认', () => {
        const cards = normalizeHomeCards([
            { id: 'localMusic', size: 'bogus' },
            { id: 'unknownCard', size: 'full' },
            { id: 'topList', size: 'wide', hidden: true },
        ]);
        expect(cards.map(c => c.id).slice(0, 2)).toEqual([
            'localMusic',
            'topList',
        ]);
        expect(cards.map(c => c.id).sort()).toEqual([...HOME_CARD_IDS].sort());
        expect(cards.find(c => c.id === 'localMusic')!.size).toBe('small');
        expect(cards.find(c => c.id === 'topList')).toEqual({
            id: 'topList',
            size: 'wide',
            hidden: true,
        });
    });

    it('挪位按索引交换，越界返回原顺序', () => {
        const moved = moveHomeCard(DEFAULT_HOME_CARDS, 'localMusic', -1);
        expect(moved[2]!.id).toBe('localMusic');
        expect(moved[3]!.id).toBe('history');
        expect(moveHomeCard(DEFAULT_HOME_CARDS, 'localMusic', -99)).toEqual(
            DEFAULT_HOME_CARDS,
        );
    });

    it('尺寸循环 small → wide → full → mini → small', () => {
        let cards = normalizeHomeCards([{ id: 'localMusic', size: 'small' }]);
        const sizeOf = () => cards.find(c => c.id === 'localMusic')!.size;
        expect(sizeOf()).toBe('small');
        cards = cycleHomeCardSize(cards, 'localMusic');
        expect(sizeOf()).toBe('wide');
        cards = cycleHomeCardSize(cards, 'localMusic');
        expect(sizeOf()).toBe('full');
        cards = cycleHomeCardSize(cards, 'localMusic');
        expect(sizeOf()).toBe('mini');
        cards = cycleHomeCardSize(cards, 'localMusic');
        expect(sizeOf()).toBe('small');
    });

    it('读回接受迷你尺寸，不回落默认', () => {
        const cards = normalizeHomeCards([{ id: 'smart:topRated', size: 'mini' }]);
        expect(cards.find(c => c.id === 'smart:topRated')!.size).toBe('mini');
    });

    it('隐藏与加回保留尺寸', () => {
        let cards = setHomeCardHidden(DEFAULT_HOME_CARDS, 'topList', true);
        expect(cards.find(c => c.id === 'topList')!.hidden).toBe(true);
        cards = setHomeCardHidden(cards, 'topList', false);
        expect(cards.find(c => c.id === 'topList')).toEqual({
            id: 'topList',
            size: 'small',
        });
    });

    it('读回保留用户保存的顺序，拖拽落位后顺序可持久化', () => {
        const moved = moveHomeCard(DEFAULT_HOME_CARDS, 'localMusic', -1);
        const restored = normalizeHomeCards(moved);
        expect(restored.map(c => c.id)).toEqual(moved.map(c => c.id));
        expect(restored[2]!.id).toBe('localMusic');

        const dragged = reorderHomeCard(restored, 'smartLists', 0);
        expect(dragged[0]!.id).toBe('smartLists');
        expect(normalizeHomeCards(dragged).map(c => c.id)).toEqual(
            dragged.map(c => c.id),
        );
    });

    it('自动分类拆分卡：默认隐藏、加回后读回仍可见、可独立挪位', () => {
        const defaults = normalizeHomeCards([]);
        for (const id of SMART_FOLDER_CARD_IDS) {
            const card = defaults.find(c => c.id === id)!;
            expect(card.hidden).toBe(true);
            expect(isSmartFolderCard(id)).toBe(true);
            expect(smartCategoryOf(id)).toBe(id.slice('smart:'.length));
        }
        let cards = setHomeCardHidden(defaults, 'smart:topRated', false);
        cards = normalizeHomeCards(cards);
        expect(cards.find(c => c.id === 'smart:topRated')!.hidden).toBeUndefined();
        const moved = moveHomeCard(cards, 'smart:topRated', -1);
        expect(normalizeHomeCards(moved).map(c => c.id)).toEqual(
            moved.map(c => c.id),
        );
    });
});
