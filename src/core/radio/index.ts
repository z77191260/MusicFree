/**
 * 网络电台：用户收藏的 HTTP 电台 / 流地址（独立 MMKV 持久化，不进备份）
 * 电台条目转成 MusicItem（platform=网络电台，url=流地址）后走播放器内嵌直链兜底播放
 */
import { useSyncExternalStore } from 'react';

import { STREAM_MEDIA_PLATFORM } from '@/utils/media';

import type { MusicItem } from '@/types';

export const RADIO_STORE_ID = 'music.Radio';
export const RADIO_KEY = 'radio';
export const RADIO_DATA_VERSION = 1;
export const MAX_RADIO_STATIONS = 200;
export const RADIO_NAME_MAX_LENGTH = 80;
export const RADIO_NOTE_MAX_LENGTH = 120;

export interface RadioStation {
    id: string;
    name: string;
    /** http(s) 流地址（直链音频 / .m3u8 HLS） */
    url: string;
    /** 备注 / 分类（可选） */
    note?: string;
    createdAt: number;
}

export type RadioAddFailure = 'invalidName' | 'invalidUrl' | 'duplicate' | 'limit';

export type RadioAddResult =
    | { ok: true; station: RadioStation }
    | { ok: false; reason: RadioAddFailure };

interface RadioData {
    version: number;
    stations: RadioStation[];
}

/** 懒加载存储模块：避免仅导入本模块的测试（未 mock RNFS）在模块初始化时失败 */
function storage(): typeof import('@/infra/storage') {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('@/infra/storage');
}

/** 流地址只接受 http/https 且不含空白（空白会被原生 URL 解析截断） */
export function isValidStationUrl(value: string): boolean {
    const trimmed = value.trim();
    return trimmed.length > 0 && !/\s/.test(trimmed) && /^https?:\/\/.+/i.test(trimmed);
}

function isValidStation(value: unknown): value is RadioStation {
    if (typeof value !== 'object' || value === null) {
        return false;
    }
    const station = value as Partial<RadioStation>;
    return (
        typeof station.id === 'string' &&
        station.id.length > 0 &&
        typeof station.name === 'string' &&
        station.name.trim().length > 0 &&
        typeof station.url === 'string' &&
        isValidStationUrl(station.url) &&
        (station.note === undefined || typeof station.note === 'string') &&
        typeof station.createdAt === 'number' &&
        Number.isFinite(station.createdAt)
    );
}

let state: readonly RadioStation[] | null = null;
const listeners = new Set<() => void>();

function load(): readonly RadioStation[] {
    try {
        const store = storage();
        const raw = store.getObject<unknown>(
            store.getOrCreateMMKV(RADIO_STORE_ID),
            RADIO_KEY,
        );
        if (typeof raw !== 'object' || raw === null) {
            return [];
        }
        const data = raw as Partial<RadioData>;
        if (data.version !== RADIO_DATA_VERSION || !Array.isArray(data.stations)) {
            return [];
        }
        return data.stations.filter(isValidStation);
    } catch {
        return [];
    }
}

function ensure(): readonly RadioStation[] {
    if (state === null) {
        state = load();
    }
    return state;
}

function commit(next: readonly RadioStation[]): void {
    state = next;
    try {
        const store = storage();
        store.setObject(
            store.getOrCreateMMKV(RADIO_STORE_ID),
            RADIO_KEY,
            {
                version: RADIO_DATA_VERSION,
                stations: [...next],
            } satisfies RadioData,
        );
    } catch {
        // best-effort：写盘失败仅退化为会话内有效
    }
    listeners.forEach(cb => cb());
}

let idCounter = 0;

function nextStationId(existing: readonly RadioStation[]): string {
    const used = new Set(existing.map(station => station.id));
    let id: string;
    do {
        idCounter += 1;
        id = `radio-${Date.now().toString(36)}-${idCounter.toString(36)}`;
    } while (used.has(id));
    return id;
}

/** 当前电台列表（只读快照） */
export function getRadioStations(): readonly RadioStation[] {
    return ensure();
}

/** 新增电台：校验名称 / 地址、按地址去重、限制总数 */
export function addRadioStation(input: {
    name: string;
    url: string;
    note?: string;
}): RadioAddResult {
    const name = input.name.trim().slice(0, RADIO_NAME_MAX_LENGTH);
    const url = input.url.trim();
    const note = input.note?.trim().slice(0, RADIO_NOTE_MAX_LENGTH);
    if (!name) {
        return { ok: false, reason: 'invalidName' };
    }
    if (!isValidStationUrl(url)) {
        return { ok: false, reason: 'invalidUrl' };
    }
    const current = ensure();
    if (current.some(station => station.url === url)) {
        return { ok: false, reason: 'duplicate' };
    }
    if (current.length >= MAX_RADIO_STATIONS) {
        return { ok: false, reason: 'limit' };
    }
    const station: RadioStation = {
        id: nextStationId(current),
        name,
        url,
        createdAt: Date.now(),
        ...(note ? { note } : {}),
    };
    commit([...current, station]);
    return { ok: true, station };
}

/** 修改电台名称 / 地址 / 备注；字段不合法或改到已有地址时保持原样并返回 false */
export function updateRadioStation(
    id: string,
    patch: { name?: string; url?: string; note?: string | null },
): boolean {
    const current = ensure();
    const target = current.find(station => station.id === id);
    if (!target) {
        return false;
    }
    const name =
        patch.name === undefined
            ? target.name
            : patch.name.trim().slice(0, RADIO_NAME_MAX_LENGTH);
    const url = patch.url === undefined ? target.url : patch.url.trim();
    if (!name || !isValidStationUrl(url)) {
        return false;
    }
    if (
        url !== target.url &&
        current.some(station => station.id !== id && station.url === url)
    ) {
        return false;
    }
    let note = target.note;
    if (patch.note !== undefined) {
        const trimmed = patch.note === null ? '' : patch.note.trim();
        note = trimmed ? trimmed.slice(0, RADIO_NOTE_MAX_LENGTH) : undefined;
    }
    const next: RadioStation = {
        id: target.id,
        name,
        url,
        createdAt: target.createdAt,
        ...(note ? { note } : {}),
    };
    commit(current.map(station => (station.id === id ? next : station)));
    return true;
}

/** 删除电台；不存在返回 false */
export function removeRadioStation(id: string): boolean {
    const current = ensure();
    if (!current.some(station => station.id === id)) {
        return false;
    }
    commit(current.filter(station => station.id !== id));
    return true;
}

function subscribe(cb: () => void): () => void {
    listeners.add(cb);
    return () => {
        listeners.delete(cb);
    };
}

/** React 订阅：电台列表 */
export function useRadioStations(): readonly RadioStation[] {
    return useSyncExternalStore(subscribe, ensure, ensure);
}

/** 电台 → 播放器曲目：platform=网络电台，播放器按 item.url 走直链 */
export function stationToMusicItem(station: RadioStation): MusicItem {
    return {
        platform: STREAM_MEDIA_PLATFORM,
        id: station.id,
        title: station.name,
        artist: station.note ?? '',
        album: '',
        artwork: '',
        duration: 0,
        url: station.url,
    };
}
