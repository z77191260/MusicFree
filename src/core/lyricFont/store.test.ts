const mockStored = new Map<string, unknown>();

jest.mock('@/infra/storage', () => ({
    getOrCreateMMKV: () => ({}),
    getObject: (_store: unknown, key: string) => mockStored.get(key),
    setObject: (_store: unknown, key: string, value: unknown) => {
        mockStored.set(key, value);
        return true;
    },
}));

import { SYSTEM_FONT_ID, isValidLyricFontId } from './catalog';
import {
    DEFAULT_LYRIC_FONT_STATE,
    readLyricFontState,
    writeLyricFontState,
} from './store';

const STATE_KEY = 'state.v1';

beforeEach(() => {
    mockStored.clear();
});

describe('歌词字体持久状态', () => {
    it('空存储回默认状态（系统默认、无已安装）', () => {
        expect(readLyricFontState()).toEqual(DEFAULT_LYRIC_FONT_STATE);
    });

    it('写入后可原样读回', () => {
        const state = {
            activeId: 'pacifico',
            installed: ['pacifico', 'local.abc123'],
            local: [{ id: 'local.abc123', name: '我的字体' }],
        };
        writeLyricFontState(state);
        expect(readLyricFontState()).toEqual(state);
    });

    it('损坏字段回落：非法 id / 非数组 / 名字过长被裁剪', () => {
        mockStored.set(STATE_KEY, {
            activeId: '../../etc/passwd',
            installed: ['pacifico', '', 'bad id', 'local.ok', 7],
            local: [
                { id: 'local.ok', name: '  本地字体  ' },
                { id: 'bad id', name: '坏' },
                { id: 'local.noname', name: '   ' },
                'not-an-object',
            ],
        });
        const state = readLyricFontState();
        expect(state.activeId).toBe(SYSTEM_FONT_ID);
        expect(state.installed).toEqual(['pacifico', 'local.ok']);
        expect(state.local).toEqual([{ id: 'local.ok', name: '本地字体' }]);
    });

    it('id 约束与原生一致：路径分隔 / 双点 / 过长一律非法', () => {
        expect(isValidLyricFontId('zcool-xiaowei')).toBe(true);
        expect(isValidLyricFontId('local.abc123')).toBe(true);
        expect(isValidLyricFontId('../x')).toBe(false);
        expect(isValidLyricFontId('a..b')).toBe(false);
        expect(isValidLyricFontId('a/b')).toBe(false);
        expect(isValidLyricFontId('a'.repeat(65))).toBe(false);
        expect(isValidLyricFontId('')).toBe(false);
        expect(isValidLyricFontId(null)).toBe(false);
    });
});
