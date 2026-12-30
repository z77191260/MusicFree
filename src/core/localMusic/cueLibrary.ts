/**
 * CUE 分轨曲库：扫本地库各目录下的 .cue 文件 → 解析分轨 → 生成虚拟曲目（platform=本地）
 * 结果缓存在独立 MMKV（music.CueLibrary），供自动分类页「CUE 分轨」直接列出并播放。
 * 播放由 Player 识别 cue: 前缀的 id，播放时跳到区间起点、到区间终点自动下一首。
 */
import { exists, readDir, readFile } from '@dr.pogodin/react-native-fs';
import { useEffect, useState } from 'react';

import { localMusic } from '@/core/localMusic';
import { readTags } from '@/infra/audioTags';
import { getObject, getOrCreateMMKV, setObject } from '@/infra/storage';
import { LOCAL_MEDIA_PLATFORM, localPathToUri } from '@/utils/media';

import { parseCueSheet } from './cue';
import { encodeCueId } from './cueItem';

import type { MusicItem } from '@/types';

const STORE_ID = 'music.CueLibrary';
const CACHE_KEY = 'tracks';
const CACHE_VERSION = 1;
const CACHE_TTL_MS = 10 * 60 * 1000;

interface CueCache {
    v: number;
    folders: string[];
    tracks: MusicItem[];
    at: number;
}

let cache: CueCache | null = null;
let loaded = false;

function loadCache(): CueCache | null {
    if (loaded) {
        return cache;
    }
    loaded = true;
    try {
        const raw = getObject<unknown>(getOrCreateMMKV(STORE_ID), CACHE_KEY);
        if (
            raw &&
            typeof raw === 'object' &&
            (raw as CueCache).v === CACHE_VERSION &&
            Array.isArray((raw as CueCache).tracks) &&
            Array.isArray((raw as CueCache).folders)
        ) {
            cache = raw as CueCache;
        }
    } catch {
        cache = null;
    }
    return cache;
}

function persistCache(next: CueCache): void {
    cache = next;
    loaded = true;
    try {
        setObject(getOrCreateMMKV(STORE_ID), CACHE_KEY, next);
    } catch {
        // best-effort
    }
}

function joinPath(folder: string, file: string): string {
    const normalized = file.replace(/\\/g, '/').replace(/^\.\//, '');
    if (normalized.startsWith('/')) {
        return normalized;
    }
    return `${folder.replace(/\/+$/, '')}/${normalized}`;
}

async function readDurationMs(audioPath: string): Promise<number | null> {
    try {
        const snapshot = await readTags(localPathToUri(audioPath));
        return snapshot.durationMs > 0 ? snapshot.durationMs : null;
    } catch {
        return null;
    }
}

/** 扫描给定目录（不传则取本地库的文件夹集合），返回 CUE 分轨虚拟曲目；带缓存 */
export async function syncCueLibrary(
    foldersOverride?: readonly string[],
    force = false,
): Promise<MusicItem[]> {
    const folders = [
        ...(foldersOverride ??
            localMusic
                .getCollections('folders')
                .flatMap(collection =>
                    collection.kind === 'folder' ? [collection.path] : [],
                )),
    ].sort();
    const cached = loadCache();
    if (
        !force &&
        cached &&
        cached.folders.length === folders.length &&
        cached.folders.every((folder, index) => folder === folders[index]) &&
        Date.now() - cached.at < CACHE_TTL_MS
    ) {
        return cached.tracks;
    }

    const tracks: MusicItem[] = [];
    const durationByPath = new Map<string, number | null>();
    for (const folder of folders) {
        let entries: Awaited<ReturnType<typeof readDir>> = [];
        try {
            entries = await readDir(folder);
        } catch {
            continue;
        }
        const cueFiles = entries
            .map(entry => entry.name)
            .filter(name => name.toLowerCase().endsWith('.cue'));
        for (const cueName of cueFiles) {
            const cuePath = joinPath(folder, cueName);
            let text: string;
            try {
                text = await readFile(cuePath, 'utf8');
            } catch {
                continue;
            }
            const sheet = parseCueSheet(text);
            if (!sheet) {
                continue;
            }
            for (const cueTrack of sheet.tracks) {
                const audioPath = joinPath(folder, cueTrack.file);
                if (!(await exists(audioPath).catch(() => false))) {
                    continue;
                }
                let fileDuration = durationByPath.get(audioPath);
                if (fileDuration === undefined) {
                    fileDuration = await readDurationMs(audioPath);
                    durationByPath.set(audioPath, fileDuration);
                }
                const startMs = cueTrack.startMs;
                const endMs =
                    cueTrack.endMs ??
                    fileDuration ??
                    startMs + 1;
                if (endMs <= startMs) {
                    continue;
                }
                const durationSec = (endMs - startMs) / 1000;
                tracks.push({
                    platform: LOCAL_MEDIA_PLATFORM,
                    id: encodeCueId({
                        path: audioPath,
                        startMs,
                        endMs,
                    }),
                    title: cueTrack.title || `Track ${cueTrack.number}`,
                    artist:
                        cueTrack.performer ||
                        sheet.performer ||
                        '未知艺术家',
                    album: sheet.album || cueName.replace(/\.cue$/i, ''),
                    artwork: '',
                    duration: durationSec,
                    url: localPathToUri(audioPath),
                });
            }
        }
    }
    persistCache({
        v: CACHE_VERSION,
        folders,
        tracks,
        at: Date.now(),
    });
    return tracks;
}

/** React 订阅：CUE 分轨曲线（挂载时后台刷新） */
export function useCueLibrary(): {
    tracks: readonly MusicItem[];
    loading: boolean;
} {
    const [state, setState] = useState<{
        tracks: MusicItem[];
        loading: boolean;
    }>(() => ({
        tracks: loadCache()?.tracks ?? [],
        loading: true,
    }));
    useEffect(() => {
        let alive = true;
        syncCueLibrary()
            .then(tracks => {
                if (alive) {
                    setState({ tracks, loading: false });
                }
            })
            .catch(() => {
                if (alive) {
                    setState(previous => ({ ...previous, loading: false }));
                }
            });
        return () => {
            alive = false;
        };
    }, []);
    return state;
}
