import { recommendAutoEq, searchAutoEq } from './spec/autoEq';

describe('AutoEq 中文搜索与设备推荐', () => {
    it('中文品牌名能搜到对应曲线', () => {
        const xiaomi = searchAutoEq('小米', 100);
        expect(xiaomi.length).toBeGreaterThan(0);
        expect(xiaomi.every(item => item.brand === 'Xiaomi')).toBe(true);

        const huawei = searchAutoEq('华为', 100);
        expect(huawei.length).toBeGreaterThan(0);
        expect(huawei.every(item => item.brand === 'Huawei')).toBe(true);

        expect(searchAutoEq('铁三角', 100).every(item => item.brand === 'Audio-Technica')).toBe(true);
    });

    it('品牌 + 通用词（耳机）也能搜到', () => {
        expect(searchAutoEq('小米 耳机', 100)).toEqual(searchAutoEq('小米', 100));
    });

    it('设备名能精确匹配对应型号', () => {
        const result = recommendAutoEq('Sony WH-1000XM5', 5).map(item => item.name);
        expect(result).toContain('WH-1000XM5');
        const huawei = recommendAutoEq('HUAWEI FreeBuds 5', 5).map(item => item.name);
        expect(huawei).toContain('Freebuds 5');
    });

    it('不靠通用词乱推荐（Buds / Pro / Speaker 不作为命中依据）', () => {
        expect(recommendAutoEq('Buds', 5)).toEqual([]);
        expect(recommendAutoEq('Buds Pro', 5)).toEqual([]);
        expect(recommendAutoEq('Bluetooth Speaker', 5)).toEqual([]);
        expect(recommendAutoEq('Xiaomi Buds 5', 5)).toEqual([]);
        expect(recommendAutoEq('Xiaomi Speaker-8084', 5)).toEqual([]);
    });

    it('中文设备名先转英文品牌再匹配', () => {
        expect(recommendAutoEq('小米蓝牙音频', 5).length).toBeGreaterThan(0);
    });
});
