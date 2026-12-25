/**
 * 需鉴权封面的解析 hook：登记的封面 URL 先经 JS 侧带请求头下载到本地缓存，
 * 完成后返回本地 file:// 地址（不再需要请求头）；普通 URL 原样透传。
 * 解析期间调用方可暂缓加载（pending），避免原生请求先失败触发「无封面」兜底。
 * 订阅请求头表：令牌刷新换了请求头、或条目身份才补齐时，失败 / 待解析的封面自动重新解析。
 */
import { useEffect, useState, useSyncExternalStore } from 'react';

import { cachedArtworkUri, resolveArtworkFile } from '@/utils/artworkCache';
import {
    artworkHeadersOf,
    artworkOwnerOf,
    getArtworkHeadersVersion,
    subscribeArtworkHeaders,
} from '@/utils/artworkHeaders';

import type { ArtworkOwner } from '@/utils/artworkHeaders';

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

interface FailedResolution {
    url: string;
    headers: Record<string, string>;
    owner: ArtworkOwner | undefined;
}

function sameFailure(
    failed: FailedResolution | undefined,
    url: string | undefined,
    headers: Record<string, string> | undefined,
    owner: ArtworkOwner | undefined,
): boolean {
    return (
        !!failed &&
        !!url &&
        failed.url === url &&
        failed.headers === headers &&
        failed.owner === owner
    );
}

/** 解析需鉴权封面；普通 URL / 无 URL 不触发任何异步工作 */
export function useResolvedArtwork(url: string | undefined): ResolvedArtwork {
    // 请求头表变化时重渲染（表内无关条目变化的通知不会改变本次解析的依赖引用）
    useSyncExternalStore(
        subscribeArtworkHeaders,
        getArtworkHeadersVersion,
        getArtworkHeadersVersion,
    );
    const headers = url ? artworkHeadersOf(url) : undefined;
    const owner = url ? artworkOwnerOf(url) : undefined;
    const needsResolve = !!url && !!headers;

    const [trackedUrl, setTrackedUrl] = useState(url);
    // 命中内存表时直接以本地文件起步：列表回收回来 / 二次挂载不再闪一帧空白
    const [localUri, setLocalUri] = useState<string | undefined>(() =>
        needsResolve ? cachedArtworkUri(url) : undefined,
    );
    // 失败按「URL + 所用请求头对象 + 条目身份」记：换头 / 身份补齐后旧失败自然失效并重试
    const [failed, setFailed] = useState<FailedResolution | undefined>(
        undefined,
    );

    // URL 变了（列表回收 / 切歌）：立即重置本条的状态，不沿用上一张的解析结果
    if (trackedUrl !== url) {
        setTrackedUrl(url);
        setLocalUri(needsResolve ? cachedArtworkUri(url) : undefined);
        setFailed(undefined);
    }

    useEffect(() => {
        if (!needsResolve || !url || localUri) {
            return;
        }
        if (sameFailure(failed, url, headers, owner)) {
            return;
        }
        let alive = true;
        resolveArtworkFile(url).then(file => {
            if (!alive) {
                return;
            }
            if (file) {
                setLocalUri(file);
                setFailed(undefined);
            } else if (headers) {
                setFailed({ url, headers, owner });
            }
        });
        return () => {
            alive = false;
        };
    }, [needsResolve, url, localUri, headers, owner, failed]);

    if (!url) {
        return { pending: false, failed: false };
    }
    if (!needsResolve) {
        return { uri: url, pending: false, failed: false };
    }
    if (localUri) {
        return { uri: localUri, pending: false, failed: false };
    }
    if (sameFailure(failed, url, headers, owner)) {
        return { uri: url, headers, pending: false, failed: true };
    }
    return { uri: url, headers, pending: true, failed: false };
}
