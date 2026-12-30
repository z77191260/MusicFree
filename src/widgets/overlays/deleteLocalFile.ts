/**
 * 删除本地文件流程（确认 → 写权限 → 删除 → 回执）
 *
 * 单曲「更多」面板与播放页合并后的「更多」面板共用：两处删的是同一份文件，
 * 确认强度、权限引导与失败措辞必须一致，不各写一份
 */
import { showToast } from '@/components/overlay';
import { localMusic } from '@/core/localMusic';
import { player } from '@/core/player';
import { showConfirmDialog } from '@/widgets/overlays/ConfirmDialog';

import type { useT } from '@/i18n';
import type { MusicItem } from '@/types';

type Translate = ReturnType<typeof useT>;

interface DeleteLocalFileArgs {
    item: MusicItem;
    /** 确认框展示的歌名（已兜底「未知歌曲」） */
    title: string;
    /** 身份字段是不是本地平台（是的话删完文件歌就不存在了，要从队列移出） */
    isLocal: boolean;
    /**
     * 从下载页进入时代表下载记录里的那个文件；其它入口走本地库反查
     * （与调用方从哪个集合点进来有关，见面板内注释）
     */
    downloadedPath?: string;
    t: Translate;
}

/** 确认并删除本地文件；用户取消或权限未授予时静默返回 */
export async function deleteLocalFileWithConfirm({
    item,
    title,
    isLocal,
    downloadedPath,
    t,
}: DeleteLocalFileArgs): Promise<void> {
    const ok = await showConfirmDialog({
        title: t('musicItemOptionsPanel.deleteFileConfirm.title'),
        message: t('musicItemOptionsPanel.deleteFileConfirm.message', {
            title,
        }),
        confirmText: t('musicItemOptionsPanel.actions.deleteFile'),
        danger: true,
    });
    if (!ok) {
        return;
    }
    const ref = { platform: item.platform, id: item.id };
    try {
        // 删原文件需写权限：≤10 请求 WRITE（同 READ 组通常静默 granted）；R+ 复用全文件访问
        const perm = await localMusic.requestFileWriteAccess();
        if (perm !== 'granted') {
            if (perm === 'blocked') {
                const go = await showConfirmDialog({
                    title: t('musicItemOptionsPanel.writePermission.title'),
                    message: t(
                        'musicItemOptionsPanel.writePermission.message',
                    ),
                    confirmText: t(
                        'musicItemOptionsPanel.writePermission.openSettings',
                    ),
                });
                if (go) {
                    await localMusic.openPermissionSettings().catch(() => {});
                }
            } else {
                showToast(t('musicItemOptionsPanel.writePermission.denied'), {
                    type: 'info',
                });
            }
            return;
        }
        // 删哪一份文件取决于用户是从哪个集合点进来的：
        // 下载页「已完成」那一行代表的是**下载记录里的那个文件**；而按 ref 让本地库反查
        // 给的是「代表文件」（同身份多副本里体积最大那份）——用户若把下载好的文件复制过
        // 别处，两者就不是同一个，照 ref 删会删掉他自己那份副本
        const report = downloadedPath
            ? await localMusic.deleteFilesAt([downloadedPath])
            : await localMusic.deleteFiles([ref]);
        if (report.deleted > 0) {
            showToast(t('musicItemOptionsPanel.fileDeleted'), {
                type: 'success',
            });
            // 只有本地歌才移出队列：文件即歌曲本体，删了这首歌就不存在了。
            // 插件歌的下载副本删掉后歌还在（锚点已清，播放侧会重解析、尝试回退远程源），
            // 移出队列会误跳下一首。队列同步 best-effort，失败不改删除结论
            if (isLocal) {
                await player.removeFromQueue(ref).catch(() => {});
            }
        } else {
            const code = report.failures[0]?.code ?? 'unknown';
            showToast(t(`musicItemOptionsPanel.deleteFailed.${code}`), {
                type: 'error',
            });
        }
    } catch {
        showToast(t('musicItemOptionsPanel.deleteFailed.unknown'), {
            type: 'error',
        });
    }
}
