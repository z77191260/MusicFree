/**
 * 封面请求头登记表的落盘适配器（infra 层）：
 * MMKV 存 URL → 请求头，写入去抖（连续规范化一批条目只序列化落盘一次）。
 * 工具层只认注入的接口，不反向依赖 infra；由 bootstrap 在首屏渲染前装配。
 */
import { getObject, getOrCreateMMKV, setObject } from '@/infra/storage';
import { setArtworkHeadersPersistence } from '@/utils/artworkHeaders';

const STORE_ID = 'artworkHeaders';
const STORE_KEY = 'byUrl.v1';
/** 落盘去抖：连续规范化一批条目只序列化写入一次 */
const PERSIST_DEBOUNCE_MS = 400;

/** 装配落盘适配器（幂等：重复调用覆盖同一份适配器，不影响已登记的内存表） */
export function installArtworkHeadersPersistence(): void {
    let mmkv: ReturnType<typeof getOrCreateMMKV> | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let queued: readonly (readonly [string, Record<string, string>])[] | null =
        null;

    const store = () => {
        mmkv ??= getOrCreateMMKV(STORE_ID);
        return mmkv;
    };

    const flush = () => {
        timer = null;
        const entries = queued;
        queued = null;
        if (!entries) {
            return;
        }
        try {
            setObject(store(), STORE_KEY, entries);
        } catch {
            // 落盘失败只影响下次启动复用，不影响当前会话
        }
    };

    setArtworkHeadersPersistence({
        load() {
            try {
                const raw = getObject<unknown>(store(), STORE_KEY);
                return Array.isArray(raw) ? raw : [];
            } catch {
                return [];
            }
        },
        save(entries) {
            queued = entries;
            if (timer !== null) {
                return;
            }
            timer = setTimeout(flush, PERSIST_DEBOUNCE_MS);
        },
    });
}
