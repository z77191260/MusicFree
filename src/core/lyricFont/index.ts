/**
 * 歌词字体服务与订阅
 *
 * 真相源：字体文件在原生私有目录（files/lyric-fonts）+ ReactFontManager 注册表；
 * 本模块持一份 MMKV 持久状态与 jotai 镜像，供设置页与歌词渲染订阅
 *
 * - setup：启动时调原生 restoreFonts 重建注册表，并与本地状态对账（文件没了就剔除）
 * - install：按目录里的多个镜像依次尝试下载并注册；成功后标记已安装
 * - importLocal：从系统文件选择器复制的 font URI 导入，注册成 local.<id> 字体
 * - activate / remove：切换当前歌词字体 / 删除已安装字体（正在用的回系统默认）
 */
import { atom, useAtomValue } from 'jotai';

import { lyricFontNative } from '@/native/lyricFont';
import { atomStore } from '@/utils/atomStore';

import {
    LYRIC_FONT_CATALOG,
    SYSTEM_FONT_ID,
    lyricFontDef,
} from './catalog';
import {
    readLyricFontState,
    writeLyricFontState,
    type LocalLyricFont,
    type LyricFontState,
} from './store';

const stateAtom = atom<LyricFontState>(readLyricFontState());

function commit(next: LyricFontState): void {
    writeLyricFontState(next);
    atomStore.set(stateAtom, next);
}

/** 已安装且原生确认可用的字体 id：catalog 在线字体 + 本地导入字体 */
async function syncFromNative(): Promise<void> {
    if (!lyricFontNative.supported) {
        return;
    }
    const ids = await lyricFontNative.restoreFonts();
    const present = new Set(ids);
    const state = atomStore.get(stateAtom);
    const local = state.local.filter(item => present.has(item.id));
    const installed = LYRIC_FONT_CATALOG.filter(
        font => font.id !== SYSTEM_FONT_ID && present.has(font.id),
    ).map(font => font.id);
    for (const item of local) {
        installed.push(item.id);
    }
    const activeId =
        state.activeId !== SYSTEM_FONT_ID && installed.includes(state.activeId)
            ? state.activeId
            : SYSTEM_FONT_ID;
    commit({ activeId, installed, local });
}

function newLocalFontId(): string {
    const stamp = Date.now().toString(36);
    const rand = Math.random().toString(36).slice(2, 6);
    return `local.${stamp}${rand}`;
}

export const lyricFont = {
    /** 启动恢复：原生重建字体注册表并与持久状态对账；失败不抛（保持默认 / 已存状态） */
    setup: (): Promise<void> => syncFromNative().catch(() => undefined),
    /** 重新扫描已安装字体（刷新按钮 / 启动后补一次对账） */
    refresh: (): Promise<void> => syncFromNative(),
    /** 在线安装：逐镜像尝试下载；失败抛最后一个错误，成功后只标记已安装（不自动切换） */
    install: async (id: string): Promise<void> => {
        const def = lyricFontDef(id);
        if (!def || id === SYSTEM_FONT_ID || !def.urls || def.urls.length === 0) {
            throw new Error(`歌词字体不可安装：${id}`);
        }
        let lastError: unknown;
        let installed = false;
        for (const url of def.urls) {
            try {
                await lyricFontNative.installFont(id, url);
                installed = true;
                break;
            } catch (error) {
                lastError = error;
            }
        }
        if (!installed) {
            throw lastError ?? new Error('歌词字体下载失败');
        }
        const state = atomStore.get(stateAtom);
        if (!state.installed.includes(id)) {
            commit({ ...state, installed: [...state.installed, id] });
        }
    },
    /** 导入本地字体（uri 来自系统文件选择器缓存副本）；成功后自动切换并返回元信息 */
    importLocal: async (uri: string, name: string): Promise<LocalLyricFont> => {
        const id = newLocalFontId();
        await lyricFontNative.importFont(id, uri);
        const cleanName = name.trim().slice(0, 32) || '本地字体';
        const entry: LocalLyricFont = { id, name: cleanName };
        const state = atomStore.get(stateAtom);
        commit({
            activeId: id,
            installed: [...state.installed, id],
            local: [...state.local, entry],
        });
        return entry;
    },
    /** 切换当前字体；只能切到系统默认或已安装字体 */
    activate: (id: string): void => {
        const state = atomStore.get(stateAtom);
        if (id !== SYSTEM_FONT_ID && !state.installed.includes(id)) {
            throw new Error(`歌词字体未安装：${id}`);
        }
        if (state.activeId !== id) {
            commit({ ...state, activeId: id });
        }
    },
    /** 删除已安装字体；正在用时回系统默认 */
    remove: async (id: string): Promise<void> => {
        if (id === SYSTEM_FONT_ID) {
            return;
        }
        await lyricFontNative.uninstallFont(id);
        const state = atomStore.get(stateAtom);
        commit({
            activeId: state.activeId === id ? SYSTEM_FONT_ID : state.activeId,
            installed: state.installed.filter(item => item !== id),
            local: state.local.filter(item => item.id !== id),
        });
    },
};

/** 当前歌词字体状态（活跃字体 / 已安装 / 本地字体） */
export function useLyricFontState(): LyricFontState {
    return useAtomValue(stateAtom);
}

/** 当前歌词字体 family；系统默认返回 undefined（交给 RN 默认字体） */
export function useLyricFontFamily(): string | undefined {
    const state = useAtomValue(stateAtom);
    return state.activeId === SYSTEM_FONT_ID ? undefined : state.activeId;
}

/** 非系统字体的展示名（先查 catalog，再查本地导入表）；未知返回 undefined */
export function lyricFontDisplayName(
    id: string,
    state: LyricFontState,
): string | undefined {
    if (id === SYSTEM_FONT_ID) {
        return undefined;
    }
    const def = lyricFontDef(id);
    if (def) {
        return def.name;
    }
    return state.local.find(item => item.id === id)?.name;
}

export {
    DEFAULT_LYRIC_FONT_SAMPLE,
    LYRIC_FONT_CATALOG,
    SYSTEM_FONT_ID,
    lyricFontDef,
} from './catalog';
export type { LyricFontDef } from './catalog';
export type { LocalLyricFont, LyricFontState } from './store';
