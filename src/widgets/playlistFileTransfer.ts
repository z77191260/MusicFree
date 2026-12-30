/**
 * 歌单文件导入导出：系统选择器读 M3U/M3U8/PLS/WPL → 对本地库 / 远端流 → 新建本地歌单；
 * 本地歌单导出为 UTF-8 扩展 M3U（.m3u8）并走系统分享
 * 解析 / 匹配 / 序列化纯函数在 utils/playlistFile
 */
import { CachesDirectoryPath, writeFile } from '@dr.pogodin/react-native-fs';

import { showToast } from '@/components/overlay';
import { localMusic } from '@/core/localMusic';
import { LOCAL_PLAYLIST_TITLE_MAX_LENGTH, playlist } from '@/core/playlist';
import { t } from '@/i18n';
import { pickTextFile } from '@/infra/documentPicker';
import { shareFile } from '@/infra/share';
import { LOCAL_MEDIA_PLATFORM, uriToLocalPath } from '@/utils/media';
import {
    buildM3u8,
    detectPlaylistFormat,
    parsePlaylistFile,
    resolvePlaylistEntries,
} from '@/utils/playlistFile';

import type { MusicItem } from '@/types';
import type { PlaylistExportEntry } from '@/utils/playlistFile';

/** 单份歌单文件上限：正常歌单文本远小于此，防误选大文件 */
const MAX_PLAYLIST_FILE_BYTES = 2 * 1024 * 1024;

/** 从文件导入：新建本地歌单（同名文件多次导入会生成多个同名歌单） */
export async function importPlaylistFromFile(): Promise<void> {
    let picked: Awaited<ReturnType<typeof pickTextFile>>;
    try {
        picked = await pickTextFile({
            types: ['*/*'],
            maxBytes: MAX_PLAYLIST_FILE_BYTES,
        });
    } catch {
        showToast(t('playlistFile.importFailed'), { type: 'error' });
        return;
    }
    if (!picked) {
        return;
    }
    const format = detectPlaylistFormat(picked.name, picked.text);
    if (!format) {
        showToast(t('playlistFile.unsupported'), { type: 'error' });
        return;
    }
    const entries = parsePlaylistFile(format, picked.text);
    if (entries.length === 0) {
        showToast(t('playlistFile.empty'), { type: 'info' });
        return;
    }
    let resolved: ReturnType<typeof resolvePlaylistEntries>;
    try {
        resolved = resolvePlaylistEntries(
            entries,
            localMusic.getMusicList(),
        );
    } catch {
        showToast(t('playlistFile.importFailed'), { type: 'error' });
        return;
    }
    if (resolved.items.length === 0) {
        showToast(t('playlistFile.noMatch'), { type: 'info' });
        return;
    }
    const baseTitle =
        picked.name.replace(/\.(m3u8?|pls|wpl)$/i, '').trim() ||
        t('playlistFile.defaultName');
    const title = baseTitle.slice(0, LOCAL_PLAYLIST_TITLE_MAX_LENGTH);
    try {
        const id = await playlist.createLocalPlaylist({ title });
        await playlist.setLocalPlaylistMusic(id, resolved.items);
    } catch {
        showToast(t('playlistFile.importFailed'), { type: 'error' });
        return;
    }
    showToast(
        t('playlistFile.imported', {
            count: resolved.items.length,
            missing: resolved.missing,
            streams: resolved.streams,
        }),
        { type: 'success' },
    );
}

/** 取一条曲目的可导出位置：本地文件裸路径，或 http(s) 直链；都没有返回 undefined */
function exportLocationOf(item: MusicItem): string | undefined {
    if (item.platform === LOCAL_MEDIA_PLATFORM) {
        return item.url ? uriToLocalPath(item.url) : undefined;
    }
    if (item.url && /^https?:\/\//i.test(item.url)) {
        return item.url;
    }
    for (const quality of ['super', 'high', 'standard', 'low'] as const) {
        const url = item.source?.[quality]?.url;
        if (url && /^https?:\/\//i.test(url)) {
            return url;
        }
        const qualityUrl = item.qualities?.[quality]?.url;
        if (typeof qualityUrl === 'string') {
            return qualityUrl;
        }
    }
    return item.url;
}

/** 导出本地歌单为 M3U8 并调起系统分享；无法导出的曲目（无路径 / 无直链）跳过 */
export async function exportPlaylistToFile(
    id: string,
    fallbackTitle: string,
): Promise<void> {
    let detail: Awaited<ReturnType<typeof playlist.loadLocalPlaylist>>;
    try {
        detail = await playlist.loadLocalPlaylist(id);
    } catch {
        showToast(t('playlistFile.exportFailed'), { type: 'error' });
        return;
    }
    if (!detail) {
        showToast(t('playlistFile.exportFailed'), { type: 'error' });
        return;
    }
    const title = detail.title.trim() || fallbackTitle;
    const entries: PlaylistExportEntry[] = [];
    let skipped = 0;
    for (const item of detail.musicList) {
        const location = exportLocationOf(item);
        if (!location) {
            skipped += 1;
            continue;
        }
        entries.push({
            location,
            title: item.title,
            artist: item.artist,
            duration: item.duration,
        });
    }
    if (entries.length === 0) {
        showToast(t('playlistFile.exportEmpty'), { type: 'info' });
        return;
    }
    const path = `${CachesDirectoryPath}/playlist_export_${Date.now().toString(36)}.m3u8`;
    try {
        await writeFile(path, buildM3u8(entries), 'utf8');
    } catch {
        showToast(t('playlistFile.exportFailed'), { type: 'error' });
        return;
    }
    if (skipped > 0) {
        showToast(
            t('playlistFile.exportSkipped', { count: skipped }),
            { type: 'info' },
        );
    }
    try {
        await shareFile(path, 'audio/x-mpegurl', title);
    } catch {
        showToast(t('playlistFile.exportFailed'), { type: 'error' });
    }
}
