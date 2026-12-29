import { resolveHomeTemplate } from './homeTemplate';

describe('resolveHomeTemplate：首页模板优先级', () => {
    it('主题包绑定优先于全局设置', () => {
        expect(resolveHomeTemplate('compact', 'discover')).toBe('compact');
        expect(resolveHomeTemplate('discover', 'classic')).toBe('discover');
        expect(resolveHomeTemplate('classic', 'compact')).toBe('classic');
    });

    it('主题未指定时跟随全局设置', () => {
        expect(resolveHomeTemplate(null, 'discover')).toBe('discover');
        expect(resolveHomeTemplate(undefined, 'compact')).toBe('compact');
    });

    it('都没有时回退经典（保持现状）', () => {
        expect(resolveHomeTemplate(null, undefined)).toBe('classic');
        expect(resolveHomeTemplate(null, null)).toBe('classic');
        expect(resolveHomeTemplate(undefined, undefined)).toBe('classic');
    });
});
