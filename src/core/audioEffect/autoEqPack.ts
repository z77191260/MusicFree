/**
 * AutoEq 曲线包：把全部耳机均衡曲线（内置 3915 条 + 用户导入的额外曲线）导出为单个 JSON 文件，
 * 也能从同格式文件导入到本机并持久化（MMKV，不进备份）
 *
 * 文件格式（UTF-8 JSON）：{ format: 'starlisle-autoeq-pack', version: 1, name?, exportedAt?, curves: [...] }
 * 每条 curve = { id, brand?, name, curve: [10 个 dB] }，与内置 spec/autoEq 的模型一致
 * 这是轻量的 JSON 交换格式；App 原生「导入音效包」用的 .mfeffect 大包由 spec/autoEq 的曲线库另行生成
 */
import { useSyncExternalStore } from 'react';

import { autoEqLibrary, setAutoEqUserCurves } from './spec/autoEq';
import { GRAPHIC_EQ, ID_MAX, ID_PATTERN, TEXT_MAX } from './spec/limits';

import type { AutoEqCurve, AutoEqPreset } from './spec/autoEq';

export const AUTOEQ_PACK_FORMAT = 'starlisle-autoeq-pack';
export const AUTOEQ_PACK_VERSION = 1;
/** 建议扩展名（Android 文件选择器按 MIME / 任意文件都认得出） */
export const AUTOEQ_PACK_FILE_NAME = 'StarIsle-AutoEq-Curves.starlisle-eq.json';
export const AUTOEQ_PACK_STORE_ID = 'music.AutoEqPack';
export const AUTOEQ_PACK_KEY = 'curves';
export const AUTOEQ_PACK_DATA_VERSION = 1;
/** 单份曲线包上限：全库约 400KB，留足余量仍挡住误选的大文件 */
export const MAX_AUTOEQ_PACK_BYTES = 8 * 1024 * 1024;
/** 一个包 / 本机保存的额外曲线条数上限：正常全库 4000 条上下 */
export const MAX_AUTOEQ_PACK_CURVES = 20000;

export type AutoEqPackFailure = 'format' | 'version' | 'empty' | 'invalid' | 'storage';

export type AutoEqPackImportResult =
    | { ok: true; imported: number; total: number }
    | { ok: false; reason: AutoEqPackFailure };

interface StoredPack {
    version: number;
    curves: readonly AutoEqPreset[];
}

/** 懒加载存储模块：避免仅导入本模块的测试（未 mock RNFS）在模块初始化时失败 */
function storage(): typeof import('@/infra/storage') {
    return require('@/infra/storage');
}

/** 校验单条曲线（来自文件或本机存储）；不合法返回 undefined */
function normalizeCurve(raw: unknown): AutoEqPreset | undefined {
    if (typeof raw !== 'object' || raw === null) {
        return undefined;
    }
    const item = raw as Record<string, unknown>;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const name = typeof item.name === 'string' ? item.name.trim() : '';
    const brand =
        typeof item.brand === 'string' && item.brand.trim()
            ? item.brand.trim()
            : undefined;
    if (
        !id ||
        id.length > ID_MAX ||
        !ID_PATTERN.test(id) ||
        !name ||
        name.length > TEXT_MAX.name ||
        (brand !== undefined && brand.length > TEXT_MAX.name) ||
        !Array.isArray(item.curve) ||
        item.curve.length !== GRAPHIC_EQ.freqs.length
    ) {
        return undefined;
    }
    const numbers: number[] = [];
    for (const value of item.curve) {
        if (
            typeof value !== 'number' ||
            !Number.isFinite(value) ||
            value < GRAPHIC_EQ.minGain - 12 ||
            value > GRAPHIC_EQ.maxGain
        ) {
            return undefined;
        }
        numbers.push(Math.round(value * 100) / 100);
    }
    const preset: AutoEqPreset = {
        id,
        name,
        curve: numbers as unknown as AutoEqCurve,
    };
    if (brand !== undefined) {
        preset.brand = brand;
    }
    return preset;
}

/** 把全部曲线序列化成曲线包文本（紧凑 JSON，全库约 400KB） */
function serializeAutoEqPack(curves: readonly AutoEqPreset[]): string {
    return JSON.stringify({
        format: AUTOEQ_PACK_FORMAT,
        version: AUTOEQ_PACK_VERSION,
        name: 'StarIsle AutoEq Headphone Curves',
        exportedAt: new Date().toISOString(),
        curves: curves.map(preset => ({
            id: preset.id,
            ...(preset.brand !== undefined ? { brand: preset.brand } : {}),
            name: preset.name,
            curve: preset.curve,
        })),
    });
}

/** 解析并校验曲线包文本；失败返回 reason */
function parseAutoEqPack(
    text: string,
): { ok: true; curves: AutoEqPreset[] } | { ok: false; reason: AutoEqPackFailure } {
    let data: unknown;
    try {
        data = JSON.parse(text);
    } catch {
        return { ok: false, reason: 'format' };
    }
    if (typeof data !== 'object' || data === null) {
        return { ok: false, reason: 'format' };
    }
    const pack = data as Record<string, unknown>;
    if (pack.format !== AUTOEQ_PACK_FORMAT) {
        return { ok: false, reason: 'format' };
    }
    if (pack.version !== AUTOEQ_PACK_VERSION) {
        return { ok: false, reason: 'version' };
    }
    if (!Array.isArray(pack.curves)) {
        return { ok: false, reason: 'format' };
    }
    if (pack.curves.length === 0) {
        return { ok: false, reason: 'empty' };
    }
    if (pack.curves.length > MAX_AUTOEQ_PACK_CURVES) {
        return { ok: false, reason: 'invalid' };
    }
    const curves: AutoEqPreset[] = [];
    for (const raw of pack.curves) {
        const curve = normalizeCurve(raw);
        if (curve) {
            curves.push(curve);
        }
    }
    if (curves.length !== pack.curves.length) {
        return { ok: false, reason: 'invalid' };
    }
    return { ok: true, curves };
}

let loaded = false;
let userCurves: readonly AutoEqPreset[] = [];
let version = 0;
const listeners = new Set<() => void>();

function notify(): void {
    version += 1;
    for (const listener of listeners) {
        listener();
    }
}

/** 读回本机持久化的用户曲线；失败按空处理，不阻塞启动 */
function loadStoredCurves(): readonly AutoEqPreset[] {
    try {
        const store = storage();
        const raw = store.getObject<unknown>(
            store.getOrCreateMMKV(AUTOEQ_PACK_STORE_ID),
            AUTOEQ_PACK_KEY,
        );
        if (typeof raw !== 'object' || raw === null) {
            return [];
        }
        const data = raw as Partial<StoredPack>;
        if (
            data.version !== AUTOEQ_PACK_DATA_VERSION ||
            !Array.isArray(data.curves)
        ) {
            return [];
        }
        const curves: AutoEqPreset[] = [];
        for (const item of data.curves) {
            const curve = normalizeCurve(item);
            if (curve) {
                curves.push(curve);
            }
        }
        return curves;
    } catch {
        return [];
    }
}

/** 惰性读回并注入 spec 库（幂等）；catalog 解析 AutoEq 预设前 / 界面读取前调用 */
function ensureAutoEqUserLoaded(): void {
    if (loaded) {
        return;
    }
    loaded = true;
    userCurves = loadStoredCurves();
    setAutoEqUserCurves(userCurves);
}

function persistCurves(curves: readonly AutoEqPreset[]): boolean {
    try {
        const store = storage();
        return store.setObject(
            store.getOrCreateMMKV(AUTOEQ_PACK_STORE_ID),
            AUTOEQ_PACK_KEY,
            { version: AUTOEQ_PACK_DATA_VERSION, curves } satisfies StoredPack,
        );
    } catch {
        return false;
    }
}

/** 导出当前全部曲线（内置 + 用户导入）为曲线包文本 */
function exportAutoEqPackText(): string {
    ensureAutoEqUserLoaded();
    return serializeAutoEqPack(autoEqLibrary());
}

/** 从曲线包文本导入：与已有用户曲线按 id 合并（新包覆盖旧条目），持久化后立即生效 */
function importAutoEqPackText(text: string): AutoEqPackImportResult {
    ensureAutoEqUserLoaded();
    const parsed = parseAutoEqPack(text);
    if (!parsed.ok) {
        return parsed;
    }
    const merged = new Map<string, AutoEqPreset>(
        userCurves.map(curve => [curve.id, curve]),
    );
    for (const curve of parsed.curves) {
        merged.set(curve.id, curve);
    }
    const next = [...merged.values()];
    if (!persistCurves(next)) {
        return { ok: false, reason: 'storage' };
    }
    userCurves = next;
    setAutoEqUserCurves(next);
    notify();
    return { ok: true, imported: parsed.curves.length, total: autoEqLibrary().length };
}

/** 清空本机导入的曲线（回到仅内置库） */
function clearAutoEqPack(): boolean {
    ensureAutoEqUserLoaded();
    if (!persistCurves([])) {
        return false;
    }
    userCurves = [];
    setAutoEqUserCurves([]);
    notify();
    return true;
}

function subscribeAutoEqPack(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

/** 用户曲线版本号：导入 / 清空后递增，界面 useMemo 以它作为重算依赖 */
function useAutoEqLibraryVersion(): number {
    ensureAutoEqUserLoaded();
    return useSyncExternalStore(
        subscribeAutoEqPack,
        () => version,
        () => version,
    );
}

/** 合并后的全量库（导入 / 清空后自动刷新；未变更时快照引用稳定，不触发重渲染） */
function useAutoEqLibrary(): readonly AutoEqPreset[] {
    ensureAutoEqUserLoaded();
    return useSyncExternalStore(
        subscribeAutoEqPack,
        autoEqLibrary,
        autoEqLibrary,
    );
}

export {
    clearAutoEqPack,
    ensureAutoEqUserLoaded,
    exportAutoEqPackText,
    importAutoEqPackText,
    parseAutoEqPack,
    serializeAutoEqPack,
    subscribeAutoEqPack,
    useAutoEqLibrary,
    useAutoEqLibraryVersion,
};
