import {
    BUILTIN_DARK_PACK_ID,
    BUILTIN_FOREST_PACK_ID,
    BUILTIN_INK_PACK_ID,
    BUILTIN_LAVENDER_PACK_ID,
    BUILTIN_LIGHT_PACK_ID,
    BUILTIN_MINT_PACK_ID,
    BUILTIN_OCEAN_PACK_ID,
    BUILTIN_PAPER_PACK_ID,
    BUILTIN_SAKURA_PACK_ID,
    BUILTIN_SUNSET_PACK_ID,
} from '@/core/theme';

import type { ThemePack } from '@/core/theme';
import type { t } from '@/i18n';

type ThemeNameKey =
    | 'appearance.theme.builtinLight'
    | 'appearance.theme.builtinDark'
    | 'appearance.theme.builtinOcean'
    | 'appearance.theme.builtinLavender'
    | 'appearance.theme.builtinForest'
    | 'appearance.theme.builtinSunset'
    | 'appearance.theme.builtinSakura'
    | 'appearance.theme.builtinPaper'
    | 'appearance.theme.builtinMint'
    | 'appearance.theme.builtinInk';

/** 内置主题 id → i18n 文案键；未收录的内置 id 按用户主题用自身命名 */
const BUILTIN_NAME_KEYS: Readonly<Record<string, ThemeNameKey>> = {
    [BUILTIN_LIGHT_PACK_ID]: 'appearance.theme.builtinLight',
    [BUILTIN_DARK_PACK_ID]: 'appearance.theme.builtinDark',
    [BUILTIN_OCEAN_PACK_ID]: 'appearance.theme.builtinOcean',
    [BUILTIN_LAVENDER_PACK_ID]: 'appearance.theme.builtinLavender',
    [BUILTIN_FOREST_PACK_ID]: 'appearance.theme.builtinForest',
    [BUILTIN_SUNSET_PACK_ID]: 'appearance.theme.builtinSunset',
    [BUILTIN_SAKURA_PACK_ID]: 'appearance.theme.builtinSakura',
    [BUILTIN_PAPER_PACK_ID]: 'appearance.theme.builtinPaper',
    [BUILTIN_MINT_PACK_ID]: 'appearance.theme.builtinMint',
    [BUILTIN_INK_PACK_ID]: 'appearance.theme.builtinInk',
};

/** 主题显示名：内置主题的名字来自 i18n（core 不持文案），用户主题用自己的命名 */
function themePackName(pack: ThemePack, translate: typeof t): string {
    const key = BUILTIN_NAME_KEYS[pack.id];
    if (key) {
        return translate(key);
    }
    return pack.name;
}

export { themePackName };
