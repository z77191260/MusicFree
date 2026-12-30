/**
 * 在线封面获取：MusicBrainz 按「专辑 + 艺术家」找发行版 → Cover Art Archive 下载正面封面到缓存
 * 免费接口、无需密钥；失败 / 无结果一律返回 null（不抛出，UI 按「未找到」提示）
 */
import { CachesDirectoryPath, downloadFile } from '@dr.pogodin/react-native-fs';

const USER_AGENT = 'MusicFree/1.0 (https://github.com/musicfree)';
/** 在线封面缓存（每次下载覆盖同一路径，选完立刻写入标签） */
const DOWNLOAD_PATH = `${CachesDirectoryPath}/coverFetch.jpg`;

interface MusicBrainzRelease {
    id?: string;
}

async function fetchJson(url: string): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
        const response = await fetch(url, {
            headers: {
                Accept: 'application/json',
                'User-Agent': USER_AGENT,
            },
            signal: controller.signal,
        });
        if (!response.ok) {
            return null;
        }
        return await response.json();
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

/**
 * 按专辑 / 艺术家在线查找并下载封面；成功返回本地图片路径（已写入缓存），失败返回 null
 */
export async function fetchAlbumCover(
    artist: string,
    album: string,
): Promise<string | null> {
    const cleanAlbum = album.trim();
    const cleanArtist = artist.trim();
    if (!cleanAlbum) {
        return null;
    }
    const query = cleanArtist
        ? `release:"${cleanAlbum}" AND artist:"${cleanArtist}"`
        : `release:"${cleanAlbum}"`;
    const data = await fetchJson(
        `https://musicbrainz.org/ws/2/release/?query=${encodeURIComponent(
            query,
        )}&fmt=json&limit=1`,
    );
    const releases = (data as { releases?: MusicBrainzRelease[] } | null)
        ?.releases;
    const releaseId = releases?.[0]?.id;
    if (!releaseId) {
        return null;
    }
    try {
        const result = await downloadFile({
            fromUrl: `https://coverartarchive.org/release/${releaseId}/front-500`,
            toFile: DOWNLOAD_PATH,
        }).promise;
        if (result.statusCode >= 200 && result.statusCode < 300) {
            return DOWNLOAD_PATH;
        }
    } catch {
        // 网络 / 磁盘失败按未找到处理
    }
    return null;
}
