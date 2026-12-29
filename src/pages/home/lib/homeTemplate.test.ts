import { resolveHomeTemplate } from './homeTemplate';

describe('resolveHomeTemplate：首页模板优先级', () => {
    it('全局手动选定优先于主题包绑定（外观页点了什么就是什么）', () => {
        expect(resolveHomeTemplate('compact', 'classic')).toBe('classic');
        expect(resolveHomeTemplate('discover', 'classic')).toBe('classic');
        expect(resolveHomeTemplate('classic', 'compact')).toBe('compact');
    });

    it('全局未手动指定（空串）时跟随主题包绑定', () => {
        expect(resolveHomeTemplate('compact', '')).toBe('compact');
        expect(resolveHomeTemplate('discover', null)).toBe('discover');
        expect(resolveHomeTemplate(undefined, '')).toBe('classic');
    });

    it('都没有时回退经典（保持现状）', () => {
        expect(resolveHomeTemplate(null, undefined)).toBe('classic');
        expect(resolveHomeTemplate(null, null)).toBe('classic');
        expect(resolveHomeTemplate(undefined, undefined)).toBe('classic');
    });
});
