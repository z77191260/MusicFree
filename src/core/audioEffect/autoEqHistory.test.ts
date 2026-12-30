/**
 * AutoEq 曲线「最近使用 / 收藏」：记录、去重、上限、持久化与失效 id 清洗
 */
import {
    AUTOEQ_HISTORY_KEY,
    getAutoEqFavorites,
    getAutoEqRecents,
    MAX_AUTOEQ_FAVORITES,
    MAX_AUTOEQ_RECENTS,
    recordAutoEqRecent,
    resetAutoEqHistoryForTest,
    toggleAutoEqFavorite,
} from './autoEqHistory';

const mockCells = new Map<string, unknown>();
let mockFailWrites = false;

jest.mock('@/infra/storage', () => ({
    getOrCreateMMKV: () => ({}),
    getObject: (_s: unknown, key: string) => mockCells.get(key),
    setObject: (_s: unknown, key: string, value: unknown) => {
        if (mockFailWrites) {
            return false;
        }
        mockCells.set(key, value);
        return true;
    },
}));

const VALID_A = 'sony-wh1000xm4';
const VALID_B = 'sony-wh1000xm5';
const VALID_C = 'sennheiser-hd650';

beforeEach(() => {
    mockCells.clear();
    mockFailWrites = false;
    resetAutoEqHistoryForTest();
});

describe('收藏', () => {
    it('切换收藏并持久化，再切一次取消', () => {
        expect(toggleAutoEqFavorite(VALID_A)).toBe(true);
        expect(getAutoEqFavorites()).toEqual([VALID_A]);
        const stored = mockCells.get(AUTOEQ_HISTORY_KEY) as {
            favorites: string[];
        };
        expect(stored.favorites).toEqual([VALID_A]);

        expect(toggleAutoEqFavorite(VALID_B)).toBe(true);
        expect(getAutoEqFavorites()).toEqual([VALID_B, VALID_A]);

        expect(toggleAutoEqFavorite(VALID_A)).toBe(false);
        expect(getAutoEqFavorites()).toEqual([VALID_B]);
    });

    it('不在曲线库里的 id 忽略', () => {
        expect(toggleAutoEqFavorite('not-a-real-curve')).toBe(false);
        expect(getAutoEqFavorites()).toEqual([]);
        expect(mockCells.has(AUTOEQ_HISTORY_KEY)).toBe(false);
    });

    it('最多保留上限条数', () => {
        const ids = Array.from(
            { length: MAX_AUTOEQ_FAVORITES + 5 },
            (_v, i) => `curve-${i}`,
        );
        mockCells.set(AUTOEQ_HISTORY_KEY, {
            version: 1,
            recent: [],
            favorites: ids,
        });
        resetAutoEqHistoryForTest();
        expect(getAutoEqFavorites()).toHaveLength(MAX_AUTOEQ_FAVORITES);
    });

    it('写入失败时仍更新内存状态', () => {
        mockFailWrites = true;
        expect(toggleAutoEqFavorite(VALID_A)).toBe(true);
        expect(getAutoEqFavorites()).toEqual([VALID_A]);
    });
});

describe('最近使用', () => {
    it('最新在前、重复使用去重并前置', () => {
        recordAutoEqRecent(VALID_A);
        recordAutoEqRecent(VALID_B);
        expect(getAutoEqRecents()).toEqual([VALID_B, VALID_A]);

        recordAutoEqRecent(VALID_A);
        expect(getAutoEqRecents()).toEqual([VALID_A, VALID_B]);

        // 已在首位不重复落盘
        const before = mockCells.get(AUTOEQ_HISTORY_KEY);
        recordAutoEqRecent(VALID_A);
        expect(mockCells.get(AUTOEQ_HISTORY_KEY)).toBe(before);
    });

    it('无效 id 不记录', () => {
        recordAutoEqRecent('not-a-real-curve');
        expect(getAutoEqRecents()).toEqual([]);
    });

    it('读回时清洗非法 / 重复 / 超限的 id', () => {
        mockCells.set(AUTOEQ_HISTORY_KEY, {
            version: 1,
            recent: [
                '',
                'bad id',
                'a'.repeat(200),
                VALID_A,
                VALID_A,
                VALID_B,
                ...Array.from({ length: 40 }, (_v, i) => `x-${i}`),
            ],
            favorites: ['bad id', VALID_C, VALID_C],
        });
        resetAutoEqHistoryForTest();
        // reset 只丢内存，再读需触发 ensure（getter 会惰性读回）
        expect(getAutoEqRecents()).toHaveLength(MAX_AUTOEQ_RECENTS);
        expect(getAutoEqRecents().slice(0, 2)).toEqual([VALID_A, VALID_B]);
        expect(getAutoEqFavorites()).toEqual([VALID_C]);
    });

    it('版本不符时丢弃旧数据', () => {
        mockCells.set(AUTOEQ_HISTORY_KEY, {
            version: 99,
            recent: [VALID_A],
            favorites: [VALID_B],
        });
        resetAutoEqHistoryForTest();
        expect(getAutoEqRecents()).toEqual([]);
        expect(getAutoEqFavorites()).toEqual([]);
    });
});
