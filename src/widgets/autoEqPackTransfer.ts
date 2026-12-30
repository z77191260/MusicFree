/**
 * AutoEq 曲线包文件导入导出：系统选择器读 JSON 曲线包 → 校验并持久化（立即生效）；
 * 导出当前全部曲线（内置 + 已导入）为 JSON 并走系统分享
 * 解析 / 校验 / 持久化在 core/audioEffect/autoEqPack，这里只管文件 IO 与提示
 */
import { CachesDirectoryPath, writeFile } from '@dr.pogodin/react-native-fs';

import { showToast } from '@/components/overlay';
import {
    AUTOEQ_PACK_FILE_NAME,
    exportAutoEqPackText,
    importAutoEqPackText,
    MAX_AUTOEQ_PACK_BYTES,
} from '@/core/audioEffect';
import { t } from '@/i18n';
import { pickTextFile } from '@/infra/documentPicker';
import { shareFile } from '@/infra/share';

/** 从文件导入曲线包；用户取消不提示 */
export async function importAutoEqPackFromFile(): Promise<void> {
    let picked: Awaited<ReturnType<typeof pickTextFile>>;
    try {
        picked = await pickTextFile({
            types: ['*/*'],
            maxBytes: MAX_AUTOEQ_PACK_BYTES,
        });
    } catch {
        showToast(t('eqPresetPanel.packImportFailed'), { type: 'error' });
        return;
    }
    if (!picked) {
        return;
    }
    const result = importAutoEqPackText(picked.text);
    if (!result.ok) {
        showToast(t('eqPresetPanel.packImportFailed'), { type: 'error' });
        return;
    }
    showToast(
        t('eqPresetPanel.packImported', {
            count: result.imported,
            total: result.total,
        }),
        { type: 'success' },
    );
}

/** 导出全部曲线并打开系统分享面板 */
export async function exportAutoEqPackToFile(): Promise<void> {
    const path = `${CachesDirectoryPath}/${AUTOEQ_PACK_FILE_NAME}`;
    try {
        await writeFile(path, exportAutoEqPackText(), 'utf8');
    } catch {
        showToast(t('eqPresetPanel.packExportFailed'), { type: 'error' });
        return;
    }
    try {
        await shareFile(
            path,
            'application/json',
            t('eqPresetPanel.packExportTitle'),
        );
    } catch {
        showToast(t('eqPresetPanel.packExportFailed'), { type: 'error' });
    }
}
