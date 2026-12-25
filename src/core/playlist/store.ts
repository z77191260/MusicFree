/**
 * Local + Starred playlists 的 client state（jotai）
 * Playlist（命令式）经 setter 整表替换，React 侧订阅；变更一律新数组/新值，不原地 mutate
 *
 * 发布与读取走 `uiMirror`：通知栏 / 小部件在后台收藏歌曲同样写这两张表，
 * 后台直写 atom 会攒下 React 提交；读改写走 readLatest，程序读不落后于暂存值
 */
import { atom } from 'jotai';

import { publishToUi, readLatest } from '@/infra/uiMirror';

import type {
    LocalPlaylist,
    LocalPlaylistDetail,
    PlaylistStatus,
    StarredPlaylist,
} from './types';

/** Local playlist 摘要列表（favorite 恒居首） */
export const localPlaylistsAtom = atom<readonly LocalPlaylist[]>([]);
/** 存储健康状态 */
export const playlistStatusAtom = atom<PlaylistStatus>('ready');
/** favorite 成员键集，供 O(1) 响应式 isFavorite */
export const favoriteKeysAtom = atom<ReadonlySet<string>>(new Set<string>());
/** 已加载歌单详情（含 favorite），供详情视图响应式订阅 */
export const loadedDetailsAtom = atom<ReadonlyMap<string, LocalPlaylistDetail>>(
    new Map(),
);

/** Starred（收藏的远程歌单）快照列表 */
export const starredPlaylistsAtom = atom<readonly StarredPlaylist[]>([]);
/** starred 成员键集，供 O(1) 响应式 isPlaylistStarred */
export const starredKeysAtom = atom<ReadonlySet<string>>(new Set<string>());

export function getLocalPlaylists(): readonly LocalPlaylist[] {
    return readLatest(localPlaylistsAtom);
}

export function getStarredPlaylists(): readonly StarredPlaylist[] {
    return readLatest(starredPlaylistsAtom);
}

export function setLocalPlaylists(next: readonly LocalPlaylist[]): void {
    publishToUi(localPlaylistsAtom, next);
}

export function setPlaylistStatus(next: PlaylistStatus): void {
    publishToUi(playlistStatusAtom, next);
}

export function setFavoriteKeys(next: ReadonlySet<string>): void {
    publishToUi(favoriteKeysAtom, next);
}

export function setStarredPlaylists(next: readonly StarredPlaylist[]): void {
    publishToUi(starredPlaylistsAtom, next);
}

export function setStarredKeys(next: ReadonlySet<string>): void {
    publishToUi(starredKeysAtom, next);
}

export function setLoadedDetail(id: string, detail: LocalPlaylistDetail): void {
    const next = new Map(readLatest(loadedDetailsAtom));
    next.set(id, detail);
    publishToUi(loadedDetailsAtom, next);
}

export function removeLoadedDetails(ids: readonly string[]): void {
    const current = readLatest(loadedDetailsAtom);
    let next: Map<string, LocalPlaylistDetail> | undefined;
    for (const id of ids) {
        if (current.has(id)) {
            next ??= new Map(current);
            next.delete(id);
        }
    }
    if (next) {
        publishToUi(loadedDetailsAtom, next);
    }
}

export function clearLoadedDetails(): void {
    publishToUi(loadedDetailsAtom, new Map<string, LocalPlaylistDetail>());
}
