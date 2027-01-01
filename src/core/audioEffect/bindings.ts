/**
 * 按输出设备 / 歌曲绑定均衡预设与音效（Poweramp 式三级绑定）
 * 作用域三类：输出类型（外放 / 有线 / 蓝牙 / USB）、具体设备名（蓝牙 / USB 产品名）、单曲（歌名 + 歌手）
 * 匹配优先级：单曲 > 具体设备 > 输出类型 > 全局默认；同级唯一，同级内按更新时间覆盖
 * 命中绑定时 EQ 与音效一起切换；旧绑定只有 eq、没有 effect，保持只锁 EQ 的兼容行为
 * 纯逻辑、零副作用：校验读回、解析、增删都在这里；运行时切换由 AudioEffect 负责
 */
import { readEffectState, readEqState } from './persisted';

import type { BindingScope, EffectState, EqState, OutputKind } from './types';

interface EqBinding {
    scope: BindingScope;
    /** 绑定生效时应用的均衡（与 audioEffect.eq 同形） */
    eq: EqState;
    /** 绑定生效时应用的音效（与 audioEffect.effect 同形；缺省 = 旧绑定，不动音效） */
    effect?: EffectState;
    /** 展示名（设备名 / 歌名 — 歌手）；不参与匹配 */
    label?: string;
    /** 最近一次保存 / 更新时间（ms） */
    updatedAt: number;
}

interface BindingContext {
    /** 当前输出类别 */
    output: OutputKind;
    /** 当前设备原始名（内部归一后匹配；空 = 无设备名） */
    device?: string;
    /** 当前歌曲键（trackKeyOf 的结果） */
    track?: string;
}

const MAX_BINDINGS = 64;
const LABEL_MAX = 80;
const OUTPUT_KINDS: readonly OutputKind[] = [
    'speaker',
    'wired',
    'bluetooth',
    'usb',
    'other',
];

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isOutputKind(value: unknown): value is OutputKind {
    return (
        typeof value === 'string' &&
        (OUTPUT_KINDS as readonly string[]).includes(value)
    );
}

/** 设备名归一：小写 + 首尾去空白 + 连续空白压成一个（蓝牙名带尾空格、大小写差异很常见） */
function normalizeDeviceName(name: string): string {
    return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** 曲目文本归一：用于歌名 / 歌手匹配（与设备名同规则） */
function normalizeTrackText(text: string): string {
    return normalizeDeviceName(text);
}

/** 单曲键：归一后的「歌名|歌手」；歌名为空返回 undefined（不绑定） */
function trackKeyOf(item: {
    title?: string | null;
    artist?: string | null;
}): string | undefined {
    const title = normalizeTrackText(
        typeof item.title === 'string' ? item.title : '',
    );
    if (!title) {
        return undefined;
    }
    const artist = normalizeTrackText(
        typeof item.artist === 'string' ? item.artist : '',
    );
    return `${title}|${artist}`;
}

/** 绑定的展示名：歌名 — 歌手（原样保留大小写与空格） */
function trackLabelOf(item: {
    title?: string | null;
    artist?: string | null;
}): string {
    const title = (item.title ?? '').trim();
    const artist = (item.artist ?? '').trim();
    return artist ? `${title} — ${artist}` : title;
}

function normalizeLabel(value: unknown): string | undefined {
    if (typeof value !== 'string') {
        return undefined;
    }
    const label = value.trim();
    return label ? label.slice(0, LABEL_MAX) : undefined;
}

/** 作用域的唯一键：同键即同一绑定 */
function scopeKey(scope: BindingScope): string {
    switch (scope.type) {
        case 'output':
            return `output:${scope.output}`;
        case 'device':
            return `device:${scope.device}`;
        case 'track':
            return `track:${scope.track}`;
    }
}

/** 校验并规整一个作用域（来自不可信来源时必须先过这里） */
function normalizeScope(raw: unknown): BindingScope | undefined {
    if (!isRecord(raw)) {
        return undefined;
    }
    if (raw.type === 'output' && isOutputKind(raw.output)) {
        return { type: 'output', output: raw.output };
    }
    if (raw.type === 'device' && typeof raw.device === 'string') {
        const device = normalizeDeviceName(raw.device);
        return device ? { type: 'device', device } : undefined;
    }
    if (raw.type === 'track' && typeof raw.track === 'string') {
        const track = raw.track.trim();
        return track ? { type: 'track', track } : undefined;
    }
    return undefined;
}

function cloneEq(eq: EqState): EqState {
    const out: EqState = { gains: [...eq.gains] };
    if (eq.presetId !== undefined) {
        out.presetId = eq.presetId;
    }
    if (eq.customGains !== undefined) {
        out.customGains = [...eq.customGains];
    }
    if (eq.parametric !== undefined) {
        out.parametric = eq.parametric.map(band => ({ ...band }));
    }
    return out;
}

function eqStateEqual(a: EqState, b: EqState): boolean {
    if (a.presetId !== b.presetId) {
        return false;
    }
    if (
        a.gains.length !== b.gains.length ||
        a.gains.some((v, i) => v !== b.gains[i])
    ) {
        return false;
    }
    const ac = a.customGains;
    const bc = b.customGains;
    if ((ac === undefined) !== (bc === undefined)) {
        return false;
    }
    if (ac && bc) {
        if (ac.length !== bc.length || ac.some((v, i) => v !== bc[i])) {
            return false;
        }
    }
    const ap = a.parametric;
    const bp = b.parametric;
    if ((ap === undefined) !== (bp === undefined)) {
        return false;
    }
    if (ap && bp) {
        if (ap.length !== bp.length) {
            return false;
        }
        for (let i = 0; i < ap.length; i += 1) {
            const x = ap[i]!;
            const y = bp[i]!;
            if (
                x.filter !== y.filter ||
                x.freq !== y.freq ||
                x.q !== y.q ||
                x.gain !== y.gain
            ) {
                return false;
            }
        }
    }
    return true;
}

function cloneEffect(effect: EffectState): EffectState {
    const knobs: Record<string, Record<string, number>> = {};
    for (const [presetId, values] of Object.entries(effect.knobs)) {
        knobs[presetId] = { ...values };
    }
    return effect.presetId === undefined
        ? { knobs }
        : { presetId: effect.presetId, knobs };
}

function effectStateEqual(a: EffectState, b: EffectState): boolean {
    if (a.presetId !== b.presetId) {
        return false;
    }
    const aKeys = Object.keys(a.knobs);
    const bKeys = Object.keys(b.knobs);
    if (aKeys.length !== bKeys.length) {
        return false;
    }
    for (const presetId of aKeys) {
        const x = a.knobs[presetId];
        const y = b.knobs[presetId];
        if (!x || !y) {
            return false;
        }
        const xEntries = Object.entries(x);
        if (
            xEntries.length !== Object.keys(y).length ||
            xEntries.some(([knobId, value]) => y[knobId] !== value)
        ) {
            return false;
        }
    }
    return true;
}

/**
 * 读回持久化的绑定表（不可信来源）：坏项丢弃、同键后者覆盖、超上限截断
 * eq 必须带 10 段曲线，否则整条丢弃（不像 audioEffect.eq 那样回落平直：绑定坏了宁可不要）
 * effect 可选：新版绑定一起锁音效，旧绑定（无 effect）保持只锁 EQ
 */
function readBindings(raw: unknown): EqBinding[] {
    try {
        if (!Array.isArray(raw)) {
            return [];
        }
        const byKey = new Map<string, EqBinding>();
        for (const item of raw) {
            if (byKey.size >= MAX_BINDINGS) {
                break;
            }
            if (!isRecord(item)) {
                continue;
            }
            const scope = normalizeScope(item.scope);
            const eqRaw = item.eq;
            if (
                !scope ||
                !isRecord(eqRaw) ||
                !Array.isArray(eqRaw.gains) ||
                eqRaw.gains.length !== 10
            ) {
                continue;
            }
            const eq = readEqState(eqRaw);
            const binding: EqBinding = {
                scope,
                eq,
                updatedAt:
                    typeof item.updatedAt === 'number' &&
                    Number.isFinite(item.updatedAt)
                        ? item.updatedAt
                        : 0,
            };
            if (isRecord(item.effect)) {
                binding.effect = readEffectState(item.effect);
            }
            const label = normalizeLabel(item.label);
            if (label) {
                binding.label = label;
            }
            byKey.set(scopeKey(scope), binding);
        }
        return [...byKey.values()];
    } catch {
        return [];
    }
}

/** 解析当前上下文命中的绑定：单曲 > 具体设备 > 输出类型 */
function resolveBinding(
    bindings: readonly EqBinding[],
    ctx: BindingContext,
): EqBinding | undefined {
    const track = ctx.track?.trim();
    if (track) {
        const hit = bindings.find(
            b => b.scope.type === 'track' && b.scope.track === track,
        );
        if (hit) {
            return hit;
        }
    }
    const device = normalizeDeviceName(ctx.device ?? '');
    if (device) {
        const hit = bindings.find(
            b => b.scope.type === 'device' && b.scope.device === device,
        );
        if (hit) {
            return hit;
        }
    }
    return bindings.find(
        b => b.scope.type === 'output' && b.scope.output === ctx.output,
    );
}

/** 新增或覆盖一条绑定（返回新数组）；达到上限时先丢掉最久没更新的那条 */
function upsertBinding(
    bindings: readonly EqBinding[],
    scope: BindingScope,
    eq: EqState,
    now: number,
    label?: string,
    effect?: EffectState,
): EqBinding[] {
    // 作用域可能由调用方直接给出（未归一）：统一在这里归一，避免同键的大小写 / 空白差异存成两条
    const target = normalizeScope(scope) ?? scope;
    const key = scopeKey(target);
    const next: EqBinding = {
        scope: { ...target },
        eq: cloneEq(eq),
        updatedAt: now,
    };
    if (effect !== undefined) {
        next.effect = cloneEffect(effect);
    }
    const cleanLabel = normalizeLabel(label);
    if (cleanLabel) {
        next.label = cleanLabel;
    }
    const rest = bindings.filter(b => scopeKey(b.scope) !== key);
    if (rest.length >= MAX_BINDINGS) {
        let oldest = 0;
        for (let i = 1; i < rest.length; i++) {
            if (rest[i]!.updatedAt < rest[oldest]!.updatedAt) {
                oldest = i;
            }
        }
        rest.splice(oldest, 1);
    }
    return [...rest, next];
}

function removeBinding(
    bindings: readonly EqBinding[],
    key: string,
): EqBinding[] {
    return bindings.filter(b => scopeKey(b.scope) !== key);
}

export {
    MAX_BINDINGS,
    OUTPUT_KINDS,
    cloneEq,
    cloneEffect,
    effectStateEqual,
    eqStateEqual,
    isOutputKind,
    normalizeDeviceName,
    normalizeScope,
    readBindings,
    removeBinding,
    resolveBinding,
    scopeKey,
    trackKeyOf,
    trackLabelOf,
    upsertBinding,
};
export type { BindingContext, BindingScope, EqBinding, OutputKind };
