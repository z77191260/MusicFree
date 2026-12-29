import type { HomeTemplate } from '@/types';

/** 全部首页模板 id；顺序即外观页里的展示顺序 */
const HOME_TEMPLATE_IDS: readonly HomeTemplate[] = [
    'classic',
    'compact',
    'discover',
];

/**
 * 生效的首页模板：主题包绑定优先，其次全局设置，最后回退经典（现状）
 * 主题包里 null 表示不指定、跟随全局
 */
function resolveHomeTemplate(
    packTemplate: HomeTemplate | null | undefined,
    globalTemplate: HomeTemplate | null | undefined,
): HomeTemplate {
    return packTemplate ?? globalTemplate ?? 'classic';
}

export { HOME_TEMPLATE_IDS, resolveHomeTemplate };
