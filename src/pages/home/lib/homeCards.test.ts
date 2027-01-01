import {
    cycleHomeCardSize,
    DEFAULT_HOME_CARDS,
    HOME_CARD_IDS,
    moveHomeCard,
    normalizeHomeCards,
    reorderHomeCard,
    setHomeCardHidden,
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

    it('尺寸循环 small → wide → full → small', () => {
        let cards = normalizeHomeCards([{ id: 'localMusic', size: 'small' }]);
        const sizeOf = () => cards.find(c => c.id === 'localMusic')!.size;
        expect(sizeOf()).toBe('small');
        cards = cycleHomeCardSize(cards, 'localMusic');
        expect(sizeOf()).toBe('wide');
        cards = cycleHomeCardSize(cards, 'localMusic');
        expect(sizeOf()).toBe('full');
        cards = cycleHomeCardSize(cards, 'localMusic');
        expect(sizeOf()).toBe('small');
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
});
