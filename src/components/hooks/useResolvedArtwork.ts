/**
 * 需鉴权封面的解析 hook：登记的封面 URL 先经 JS 侧带请求头下载到本地缓存，
 * 完成后返回本地 file:// 地址（不再需要请求头）；普通 URL 原样透传。
 * 解析期间调用方可暂缓加载（pending），避免原生请求先失败触发「无封面」兜底。
 */
import { useEffect, useState } from 'react';

import { cachedArtworkUri, resolveArtworkFile } from '@/utils/artworkCache';
import { artworkHeadersOf } from '@/utils/artworkHeaders';

export interface ResolvedArtwork {
    /** 交给图片组件的 uri：解析完成是本地文件，未完成 / 失败是原 URL */
    uri?: string;
    /** 仍走原 URL 时需要附带的请求头；本地文件阶段为 undefined */
    headers?: Record<string, string>;
    /** 正在等本地缓存文件：此时原 URL 的加载失败不应被当作最终失败 */
    pending: boolean;
    /** 本地解析失败（调用方可让图片层按原 URL 再试 / 走兜底图标） */
    failed: boolean;
}

/** 解析需鉴权封面；普通 URL / 无 URL 不触发任何异步工作 */
export function useResolvedArtwork(url: string | undefined): ResolvedArtwork {
    const headers = url ? artworkHeadersOf(url) : undefined;
    const needsResolve = !!url && !!headers;

    const [trackedUrl, setTrackedUrl] = useState(url);
    // 命中内存表时直接以本地文件起步：列表回收回来 / 二次挂载不再闪一帧空白
    const [localUri, setLocalUri] = useState<string | undefined>(() =>
        needsResolve ? cachedArtworkUri(url) : undefined,
    );
    const [failedUrl, setFailedUrl] = useState<string | undefined>(undefined);

    // URL 变了（列表回收 / 切歌）：立即重置本条的状态，不沿用上一张的解析结果
    if (trackedUrl !== url) {
        setTrackedUrl(url);
        setLocalUri(needsResolve ? cachedArtworkUri(url) : undefined);
        setFailedUrl(undefined);
    }

    useEffect(() => {
        if (!needsResolve || !url || localUri) {
            return;
        }
        let alive = true;
        resolveArtworkFile(url).then(file => {
            if (!alive) {
                return;
            }
            if (file) {
                setLocalUri(file);
            } else {
                setFailedUrl(url);
            }
        });
        return () => {
            alive = false;
        };
    }, [needsResolve, url, localUri]);

    if (!url) {
        return { pending: false, failed: false };
    }
    if (!needsResolve) {
        return { uri: url, pending: false, failed: false };
    }
    if (localUri) {
        return { uri: localUri, pending: false, failed: false };
    }
    if (failedUrl === url) {
        return { uri: url, headers, pending: false, failed: true };
    }
    return { uri: url, headers, pending: true, failed: false };
}
