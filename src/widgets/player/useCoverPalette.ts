/**
 * 封面调色板 hook：按封面 URI 采样取色并缓存，产出一条可直接渲染的氛围底渐变
 *
 * - 模块级 LRU 缓存（含失败结果）：同一封面反复挂载（翻页 / 回到播放页）只采样一次；
 * - 切歌未命中缓存时先沿用上一张的色板，新封面采样完成再切，避免先闪一帧无色中性底；
 * - 采样永远异步、失败只是退回中性渐变，绝不让播放页报错或等待。
 */
import { useEffect, useMemo, useRef, useState } from 'react';

import { buildCoverGradient, type BackdropGradient } from '@/design';
import { sampleCoverPalette } from '@/infra/sampleCoverPalette';

import type { PaletteColors } from '@/utils/sampleColors';

/** 缓存的封面数上限：只留最近看过的几张，不随播放历史无限增长 */
const MAX_CACHE = 48;

const cache = new Map<string, PaletteColors | null>();
const inflight = new Map<string, Promise<PaletteColors | null>>();

/** 读缓存（undefined = 未缓存）；命中时挪到队尾维持 LRU 顺序 */
function peekPalette(key: string): PaletteColors | null | undefined {
    if (!cache.has(key)) {
        return undefined;
    }
    const value = cache.get(key) ?? null;
    cache.delete(key);
    cache.set(key, value);
    return value;
}

function rememberPalette(key: string, value: PaletteColors | null): void {
    cache.delete(key);
    cache.set(key, value);
    while (cache.size > MAX_CACHE) {
        const oldest = cache.keys().next().value;
        if (oldest === undefined) {
            break;
        }
        cache.delete(oldest);
    }
}

/** 采样一张封面（同一 URI 并发只发一次） */
function loadPalette(key: string): Promise<PaletteColors | null> {
    const running = inflight.get(key);
    if (running) {
        return running;
    }
    const task = sampleCoverPalette(key)
        .then(result => {
            rememberPalette(key, result);
            return result;
        })
        .catch(() => null)
        .finally(() => {
            inflight.delete(key);
        });
    inflight.set(key, task);
    return task;
}

/**
 * 按封面 URI 取氛围底渐变
 * 返回始终是可用渐变：取到色是封面配色版，取不到（灰封面 / 采样中 / 失败）是中性墨蓝版
 */
export function useCoverPalette(
    sourceUri: string | undefined,
): BackdropGradient {
    const [palette, setPalette] = useState<PaletteColors | null>(() =>
        sourceUri ? peekPalette(sourceUri) ?? null : null,
    );
    const lastUri = useRef(sourceUri);

    // URI 变化时同步切换（渲染期更新）：命中缓存立即换色；未命中先沿用上一张，等采样回来再换
    if (lastUri.current !== sourceUri) {
        lastUri.current = sourceUri;
        if (!sourceUri) {
            setPalette(null);
        } else {
            const cached = peekPalette(sourceUri);
            if (cached !== undefined) {
                setPalette(cached);
            }
        }
    }

    useEffect(() => {
        if (!sourceUri) {
            return;
        }
        const cached = peekPalette(sourceUri);
        if (cached !== undefined) {
            setPalette(cached);
            return;
        }
        let alive = true;
        loadPalette(sourceUri).then(result => {
            if (alive) {
                setPalette(result);
            }
        });
        return () => {
            alive = false;
        };
    }, [sourceUri]);

    return useMemo(() => buildCoverGradient(palette), [palette]);
}
