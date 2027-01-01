/**
 * 首页类型入口卡的封面：本地音乐 / 下载管理取本地数据，榜单 / 推荐歌单取首个可用插件首项的封面
 * 只用于首页文件夹卡展示，缺数据（没歌 / 没装对应插件 / 网络失败）回退到分类图标；
 * 查询结果缓存 10 分钟、失败静默不重试，避免首页每次进入都打插件请求
 */
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';

import { useDownloadedList } from '@/core/download';
import { useLocalMusicList } from '@/core/localMusic';
import {
    defaultRecommendTagOf,
    pluginQueryKey,
    usePluginsWithMethods,
} from '@/core/plugin';
import { firstNonBlank } from '@/utils/text';

import type { Plugin, PluginMethodName } from '@/core/plugin';
import type { PlaylistGroup, PlaylistItemBase } from '@/types';

const TOPLIST_METHODS: readonly PluginMethodName[] = ['getTopLists'];
const RECOMMEND_METHODS: readonly PluginMethodName[] = [
    'getRecommendPlaylistsByTag',
];
/** 封面缓存 10 分钟：榜单 / 推荐内容变化慢，不必每次回首页都重拉 */
const COVER_STALE_MS = 10 * 60 * 1000;
const COVER_GC_MS = 30 * 60 * 1000;

function firstArtwork(
    list: readonly PlaylistItemBase[] | undefined,
): string | undefined {
    return list?.find(item => firstNonBlank(item.artwork))?.artwork;
}

/** 取首个可用插件的榜首歌单 / 首个推荐歌单的封面 */
function usePluginCover(
    plugins: readonly Plugin[],
    kind: 'topList' | 'recommend',
): string | undefined {
    const plugin = plugins[0];
    const query = useQuery<string | undefined>({
        queryKey: pluginQueryKey(
            plugin?.platform,
            'homeEntryCover',
            kind,
            plugin?.hash,
        ),
        enabled: plugin != null,
        staleTime: COVER_STALE_MS,
        gcTime: COVER_GC_MS,
        retry: false,
        queryFn: async () => {
            if (!plugin) {
                return undefined;
            }
            if (kind === 'topList') {
                const groups: PlaylistGroup[] =
                    (await plugin.methods.getTopLists()) ?? [];
                for (const group of groups) {
                    const hit = firstArtwork(group?.data);
                    if (hit) {
                        return hit;
                    }
                }
                return undefined;
            }
            let tag = defaultRecommendTagOf(plugin);
            if (!tag && plugin.supportedMethods.has('getRecommendPlaylistTags')) {
                const tags = await plugin.methods.getRecommendPlaylistTags();
                tag = tags?.pinned?.[0] ?? tags?.data?.[0]?.data?.[0];
            }
            if (!tag) {
                return undefined;
            }
            const page = await plugin.methods.getRecommendPlaylistsByTag(
                tag,
                1,
            );
            return firstArtwork(page?.data);
        },
    });
    return query.data;
}

export interface HomeEntryCovers {
    localMusic?: string;
    downloadManager?: string;
    topList?: string;
    recommend?: string;
}

/** 首页四张类型入口卡的封面（缺图时调用方用语义图标兜底） */
export function useHomeEntryCovers(): HomeEntryCovers {
    const localSongs = useLocalMusicList();
    const downloaded = useDownloadedList();
    const topListPlugins = usePluginsWithMethods(TOPLIST_METHODS);
    const recommendPlugins = usePluginsWithMethods(RECOMMEND_METHODS);
    const topListCover = usePluginCover(topListPlugins, 'topList');
    const recommendCover = usePluginCover(recommendPlugins, 'recommend');
    return useMemo<HomeEntryCovers>(
        () => ({
            localMusic: localSongs.find(item => firstNonBlank(item.artwork))
                ?.artwork,
            downloadManager: downloaded.find(entry =>
                firstNonBlank(entry.item.artwork),
            )?.item.artwork,
            topList: topListCover,
            recommend: recommendCover,
        }),
        [localSongs, downloaded, topListCover, recommendCover],
    );
}
