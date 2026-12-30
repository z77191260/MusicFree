/**
 * 耳机 / 蓝牙媒体按键的配置模型（叶子模块：core/config 与 core/headset 共用）
 * 动作名与原生 `HeadsetKeys.kt` 的字符串常量一一对应，持久化 wire 自首次发布起冻结
 */

/** 耳机按键动作：default=沿用系统默认；none=吞掉事件不做事 */
export const HEADSET_ACTIONS = [
    'default',
    'togglePlay',
    'play',
    'pause',
    'next',
    'prev',
    'stop',
    'none',
] as const;

export type HeadsetAction = (typeof HEADSET_ACTIONS)[number];

/** 按键槽位：单击 / 双击 / 三击 / 长按（顺序即序列化给原生的顺序） */
export const HEADSET_KEY_SLOTS = [
    'click',
    'doubleClick',
    'tripleClick',
    'longPress',
] as const;

export type HeadsetKeySlot = (typeof HEADSET_KEY_SLOTS)[number];

/** 四个槽位的动作映射 */
export type HeadsetKeyConfig = Record<HeadsetKeySlot, HeadsetAction>;

/** 默认全为「沿用系统默认」：原生据此完全不拦截媒体键 */
export const DEFAULT_HEADSET_KEY_CONFIG: HeadsetKeyConfig = {
    click: 'default',
    doubleClick: 'default',
    tripleClick: 'default',
    longPress: 'default',
};

export function isHeadsetAction(value: unknown): value is HeadsetAction {
    return (
        typeof value === 'string' &&
        (HEADSET_ACTIONS as readonly string[]).includes(value)
    );
}

/** 四个槽位齐全且动作名合法（用于 config 值域校验） */
export function isHeadsetKeyConfig(value: unknown): value is HeadsetKeyConfig {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return false;
    }
    const record = value as Record<string, unknown>;
    return HEADSET_KEY_SLOTS.every(slot => isHeadsetAction(record[slot]));
}

/** 宽松规整：缺失 / 非法槽位回落 default，总是返回完整对象 */
export function normalizeHeadsetKeyConfig(input: unknown): HeadsetKeyConfig {
    const record =
        typeof input === 'object' && input !== null && !Array.isArray(input)
            ? (input as Record<string, unknown>)
            : {};
    const out = { ...DEFAULT_HEADSET_KEY_CONFIG };
    for (const slot of HEADSET_KEY_SLOTS) {
        const raw = record[slot];
        if (isHeadsetAction(raw)) {
            out[slot] = raw;
        }
    }
    return out;
}

/** 序列化成原生约定的 `click|doubleClick|tripleClick|longPress` 串 */
export function serializeHeadsetKeyConfig(config: HeadsetKeyConfig): string {
    const safe = normalizeHeadsetKeyConfig(config);
    return HEADSET_KEY_SLOTS.map(slot => safe[slot]).join('|');
}
