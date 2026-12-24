import { useEffectLinkImport } from '@/widgets/hooks/useEffectLinkImport';

/**
 * 非关键的一次性初始化统一入口；内部任务不向组合根暴露
 *
 * 不再做启动自动检查更新：原更新清单属于上游项目，提示的新版本与本应用无关
 */
export function DeferredInit() {
    // 音效包深链：下载 / 解析结果到了就弹提示或确认（从任何页面都能弹）
    useEffectLinkImport();

    return null;
}
