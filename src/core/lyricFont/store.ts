/**
 * 歌词字体持久化：当前选中 + 已安装字体 id + 本地导入字体元信息
 * store id 与 key 是持久化契约（玩坏顶多回系统默认字体再重装）
 */
import { getObject, getOrCreateMMKV, setObject } from '@/infra/storage';

import { SYSTEM_FONT_ID, isValidLyricFontId } from './catalog';

export interface LocalLyricFont {
    /** 原生字体族 id（local.<时间><随机>） */
    readonly id: string;
    /** 展示名（取自导入文件名） */
    readonly name: string;
}

export interface LyricFontState {
    /** 当前启用的字体 id；system = 系统默认 */
    readonly activeId: string;
    /** 已安装字体 id（含 catalog 在线字体与本地导入字体；不含 system） */
    readonly installed: readonly string[];
    /** 本地导入字体的元信息（展示名） */
    readonly local: readonly LocalLyricFont[];
}

export const DEFAULT_LYRIC_FONT_STATE: LyricFontState = {
    activeId: SYSTEM_FONT_ID,
    installed: [],
    local: [],
};

const store = getOrCreateMMKV('App.lyricFont');
const KEY = 'state.v1';

function stringList(value: unknown): readonly string[] {
    if (!Array.isArray(value)) {
        return [];
    }
    return value.filter(isValidLyricFontId);
}

function localList(value: unknown): readonly LocalLyricFont[] {
    if (!Array.isArray(value)) {
        return [];
    }
    const out: LocalLyricFont[] = [];
    for (const item of value) {
        if (
            item &&
            typeof item === 'object' &&
            isValidLyricFontId((item as { id?: unknown }).id) &&
            typeof (item as { name?: unknown }).name === 'string'
        ) {
            const id = (item as { id: string }).id;
            const name = (item as { name: string }).name.trim().slice(0, 32);
            if (name.length > 0) {
                out.push({ id, name });
            }
        }
    }
    return out;
}

/** 读持久状态；缺失 / 损坏字段按默认回落 */
export function readLyricFontState(): LyricFontState {
    const raw = getObject<unknown>(store, KEY);
    if (!raw || typeof raw !== 'object') {
        return DEFAULT_LYRIC_FONT_STATE;
    }
    const data = raw as {
        activeId?: unknown;
        installed?: unknown;
        local?: unknown;
    };
    const local = localList(data.local);
    const installed = stringList(data.installed);
    const activeId =
        data.activeId === SYSTEM_FONT_ID || isValidLyricFontId(data.activeId)
            ? data.activeId
            : SYSTEM_FONT_ID;
    return { activeId, installed, local };
}

export function writeLyricFontState(state: LyricFontState): void {
    setObject(store, KEY, state);
}
