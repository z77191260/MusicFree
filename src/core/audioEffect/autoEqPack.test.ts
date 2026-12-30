/**
 * AutoEq 曲线包：解析校验、导入合并进搜索 / 推荐 / 预设解析、导出与清空
 */
import {
    clearAutoEqPack,
    exportAutoEqPackText,
    importAutoEqPackText,
    parseAutoEqPack,
    serializeAutoEqPack,
} from './autoEqPack';
import { autoEqLibrary, autoeqById, searchAutoEq } from './spec/autoEq';
import { autoEqPreset } from './spec/presets';

import type { AutoEqPreset } from './spec/autoEq';

const mockCells = new Map<string, unknown>();

jest.mock('@/infra/storage', () => ({
    getOrCreateMMKV: () => ({}),
    getObject: (_s: unknown, key: string) => mockCells.get(key),
    setObject: (_s: unknown, key: string, value: unknown) => {
        mockCells.set(key, value);
        return true;
    },
}));

const curve = (values: number[]): AutoEqPreset['curve'] =>
    values as unknown as AutoEqPreset['curve'];

const custom: AutoEqPreset = {
    id: 'custom-test-headphone',
    brand: 'TestBrand',
    name: 'Test Headphone',
    curve: curve([1, 2, 3, 4, 5, 4, 3, 2, 1, 0]),
};

beforeEach(() => {
    clearAutoEqPack();
    mockCells.clear();
});

describe('parseAutoEqPack', () => {
    it('拒绝非 JSON / 格式不符 / 版本不符 / 空列表 / 坏条目', () => {
        expect(parseAutoEqPack('{{{')).toEqual({
            ok: false,
            reason: 'format',
        });
        expect(parseAutoEqPack('{"format":"x","version":1,"curves":[]}')).toEqual(
            { ok: false, reason: 'format' },
        );
        expect(
            parseAutoEqPack(
                JSON.stringify({
                    format: 'starlisle-autoeq-pack',
                    version: 2,
                    curves: [custom],
                }),
            ),
        ).toEqual({ ok: false, reason: 'version' });
        expect(
            parseAutoEqPack(
                JSON.stringify({
                    format: 'starlisle-autoeq-pack',
                    version: 1,
                    curves: [],
                }),
            ),
        ).toEqual({ ok: false, reason: 'empty' });
        expect(
            parseAutoEqPack(
                JSON.stringify({
                    format: 'starlisle-autoeq-pack',
                    version: 1,
                    curves: [{ ...custom, curve: [1, 2, 3] }],
                }),
            ),
        ).toEqual({ ok: false, reason: 'invalid' });
    });

    it('序列化与解析往返保留 id / 品牌 / 型号 / 曲线', () => {
        const parsed = parseAutoEqPack(serializeAutoEqPack([custom]));
        expect(parsed).toEqual({ ok: true, curves: [custom] });
    });
});

describe('importAutoEqPackText / exportAutoEqPackText', () => {
    it('导入后立即进入搜索、按 id 查找与预设解析，并持久化', () => {
        const result = importAutoEqPackText(serializeAutoEqPack([custom]));
        expect(result).toEqual({
            ok: true,
            imported: 1,
            total: autoEqLibrary().length,
        });
        expect(autoeqById(custom.id)).toEqual(custom);
        expect(searchAutoEq('TestBrand Test', 10)[0]).toEqual(custom);
        expect(autoEqPreset(`builtin/autoeq-${custom.id}`)).toMatchObject({
            id: `builtin/autoeq-${custom.id}`,
            name: 'Test Headphone',
            kind: 'eq',
        });
        const stored = mockCells.get('curves') as {
            version: number;
            curves: AutoEqPreset[];
        };
        expect(stored.version).toBe(1);
        expect(stored.curves).toEqual([custom]);

        const exported = JSON.parse(exportAutoEqPackText()) as {
            format: string;
            curves: AutoEqPreset[];
        };
        expect(exported.format).toBe('starlisle-autoeq-pack');
        const exportedCustom = exported.curves.find(
            item => item.id === custom.id,
        );
        expect(exportedCustom).toEqual(custom);
    });

    it('重复导入同 id 覆盖旧值；坏包不改变现有库', () => {
        importAutoEqPackText(serializeAutoEqPack([custom]));
        const updated: AutoEqPreset = {
            ...custom,
            name: 'Test Headphone v2',
            curve: curve([0, 1, 2, 3, 4, 5, 4, 3, 2, 1]),
        };
        importAutoEqPackText(serializeAutoEqPack([updated]));
        expect(autoeqById(custom.id)).toEqual(updated);

        const count = autoEqLibrary().length;
        expect(importAutoEqPackText('not a pack')).toEqual({
            ok: false,
            reason: 'format',
        });
        expect(autoEqLibrary().length).toBe(count);
        expect(autoeqById(custom.id)).toEqual(updated);
    });

    it('清空后回到仅内置库（3915 条）', () => {
        importAutoEqPackText(serializeAutoEqPack([custom]));
        expect(clearAutoEqPack()).toBe(true);
        expect(autoEqLibrary().length).toBe(3915);
        expect(autoeqById(custom.id)).toBeUndefined();
    });
});
