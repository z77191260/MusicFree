/**
 * 均衡预设的可选项（预设条与全部预设网格共用，两处顺序必须一致）
 * 顺序：原声、其余内置预设、音效包里的均衡预设、自定义（最后）；包内预设只写预设名，不带包名
 */
import {
    AUTOEQ_CURVE_PACK_ID,
    AUTOEQ_PARAMETRIC_PACK_ID,
    FLAT_EQ_PRESET_ID,
    useEqPresets,
} from '@/core/audioEffect';
import { useT } from '@/i18n';

import { usePresetLabel } from './usePresetLabel';

interface EqPresetOption {
    /** 预设完整 id；null = 自定义 */
    presetId: string | null;
    label: string;
}

/** 内置 AutoEq 耳机预设 id 前缀：默认不进均衡器顶部预设条（由「均衡预设」面板的曲线库 / 搜索选择） */
const AUTOEQ_BUILTIN_PREFIX = 'builtin/autoeq-';

/**
 * @param includeAutoEq 是否包含内置 AutoEq 耳机曲线预设
 * @param includeParametricPack 是否包含 AutoEq 参数版音效包预设（默认不含：几千条不能进预设条）
 */
function useEqPresetOptions(
    includeAutoEq = true,
    includeParametricPack = false,
): readonly EqPresetOption[] {
    const t = useT();
    const presetLabel = usePresetLabel();
    const presets = useEqPresets();
    // 十来项，每次渲染现算即可；目录里内置在前、音效包在后，只需把原声提到最前
    const flat = presets.filter(p => p.id === FLAT_EQ_PRESET_ID);
    // 官方 AutoEq 曲线包里的预设有几千条，跟内置曲线库一一重复：不进预设条 / 全部预设；
    // 参数版音效包同理（几千条），只在「均衡预设」面板的搜索里出现，避免几千个 chip 卡死界面
    const rest = presets.filter(
        p =>
            p.id !== FLAT_EQ_PRESET_ID &&
            p.packId !== AUTOEQ_CURVE_PACK_ID &&
            (includeParametricPack ||
                p.packId !== AUTOEQ_PARAMETRIC_PACK_ID) &&
            (includeAutoEq || !p.id.startsWith(AUTOEQ_BUILTIN_PREFIX)),
    );
    return [
        ...[...flat, ...rest].map(p => ({
            presetId: p.id,
            label: presetLabel(p),
        })),
        { presetId: null, label: t('media.audioEffect.custom') },
    ];
}

export { useEqPresetOptions };
export type { EqPresetOption };
