/**
 * 标签编辑页的封面编辑状态：选图 / 移除 / 生成 writeTags 的 cover 补丁
 * 单独成 hook 是为了让页面文件保持在 600 行上限内
 */
import { useCallback, useState } from 'react';

import { showToast } from '@/components/overlay';
import { useT } from '@/i18n';
import { pickFile } from '@/infra/documentPicker';
import { localPathToUri, uriToLocalPath } from '@/utils/media';

export type CoverPatch =
    | { op: 'remove' }
    | { op: 'replace'; imagePath: string };

export function useCoverEdit() {
    const t = useT();
    const [preview, setPreview] = useState<string | null>(null);
    const [action, setAction] = useState<'unchanged' | 'remove' | 'replace'>(
        'unchanged',
    );
    const [imagePath, setImagePath] = useState<string | null>(null);

    /** 载入已有封面预览（不改变待写入动作） */
    const showExisting = useCallback((uri: string | null) => {
        setPreview(uri);
    }, []);

    const pick = useCallback(async () => {
        try {
            const picked = await pickFile({ types: ['image/*'] });
            if (!picked) {
                return;
            }
            const local = uriToLocalPath(picked.uri);
            if (!local || !local.startsWith('/')) {
                showToast(t('tagEditor.saveFailed'), { type: 'error' });
                return;
            }
            setImagePath(local);
            setPreview(picked.uri);
            setAction('replace');
            showToast(t('tagEditor.coverPicked'), { type: 'info' });
        } catch {
            showToast(t('tagEditor.saveFailed'), { type: 'error' });
        }
    }, [t]);

    /** 取回在线 / 外部封面（已是本地文件）→ 作为待写入替换图 */
    const applyLocal = useCallback(
        (localPath: string) => {
            setImagePath(localPath);
            setPreview(localPathToUri(localPath));
            setAction('replace');
            showToast(t('tagEditor.coverFetched'), { type: 'info' });
        },
        [t],
    );

    const remove = useCallback(() => {
        setImagePath(null);
        setPreview(null);
        setAction('remove');
        showToast(t('tagEditor.coverRemoved'), { type: 'info' });
    }, [t]);

    const patch: CoverPatch | undefined =
        action === 'remove'
            ? { op: 'remove' }
            : action === 'replace' && imagePath
            ? { op: 'replace', imagePath }
            : undefined;

    return {
        preview,
        action,
        patch,
        hasChange: action !== 'unchanged',
        showExisting,
        pick,
        applyLocal,
        remove,
    };
}
