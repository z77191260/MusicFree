import { useAtomValue } from 'jotai';

import { useConfig } from '@/core/config';
import { activePackAtom } from '@/design';

import { resolveHomeTemplate } from './lib/homeTemplate';

import type { HomeTemplate } from '@/types';

/**
 * 当前生效的首页模板：外观页手动选定的模板优先；
 * 未手动指定（空串）时跟随正在生效主题（含主题编辑器预览）绑定的模板，再回退经典
 */
function useHomeTemplate(): HomeTemplate {
    const pack = useAtomValue(activePackAtom);
    const globalTemplate = useConfig('appearance.homeTemplate');
    return resolveHomeTemplate(pack.homeTemplate, globalTemplate);
}

export { useHomeTemplate };
