import { useAtomValue } from 'jotai';

import { useConfig } from '@/core/config';
import { activePackAtom } from '@/design';

import { resolveHomeTemplate } from './lib/homeTemplate';

import type { HomeTemplate } from '@/types';

/**
 * 当前生效的首页模板：优先取正在生效主题（含主题编辑器预览）绑定的模板，
 * 未绑定时跟随全局「外观与主题 → 主页模板」设置
 */
function useHomeTemplate(): HomeTemplate {
    const pack = useAtomValue(activePackAtom);
    const globalTemplate = useConfig('appearance.homeTemplate');
    return resolveHomeTemplate(pack.homeTemplate, globalTemplate);
}

export { useHomeTemplate };
