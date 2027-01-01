import type { HomeTemplate } from '@/types';

/** 全部首页模板 id；顺序即外观页里的展示顺序 */
const HOME_TEMPLATE_IDS: readonly HomeTemplate[] = [
    'classic',
    'compact',
    'discover',
    'custom',
];

/**
 * 生效的首页模板：外观页手动选定优先（全局设置），其次主题包绑定，最后回退经典
 * 全局为空串（未手动指定）时跟随当前主题自带的模板，主题包里也 null 则回退经典
 * ——这样用户点选模板永远立即生效，不会被当前主题的绑定“吃掉”
 */
function resolveHomeTemplate(
    packTemplate: HomeTemplate | null | undefined,
    globalTemplate: HomeTemplate | '' | null | undefined,
): HomeTemplate {
    return globalTemplate || packTemplate || 'classic';
}

export { HOME_TEMPLATE_IDS, resolveHomeTemplate };
