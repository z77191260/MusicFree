/**
 * 参数均衡（任意段：滤波器类型 / 频率 / Q / 增益）的纯变换与控制器
 * 纯函数只产出新的 EqState（非法输入返回 undefined，调用方保持原选择不变）；
 * 控制器把它们接到宿主的可用性检查、落库与链同步上，宿主（AudioEffect）只做一行委托
 */
import { defaultParametricBands } from './spec/compose';
import { EQ_BAND_RANGE, EQ_FILTERS, MAX_EQ_BANDS } from './spec/limits';

import type { EqState, ParamEqBand } from './types';

function clamp(value: number, min: number, max: number): number {
    return value < min ? min : value > max ? max : value;
}

/** 启用参数均衡：保留当前图形曲线，装入起始三段（已是参数模式则不动） */
function enableParametric(eq: EqState): EqState | undefined {
    if (eq.parametric !== undefined && eq.parametric.length > 0) {
        return undefined;
    }
    const next: EqState = {
        gains: [...eq.gains],
        parametric: defaultParametricBands(),
    };
    // 只切换模式，不改曲线身份：预设名（presetId）与自定义快照都保留
    if (eq.presetId !== undefined) {
        next.presetId = eq.presetId;
    }
    if (eq.customGains !== undefined) {
        next.customGains = [...eq.customGains];
    }
    return next;
}

/** 退出参数均衡，回到图形曲线（原本不是参数模式则不动） */
function disableParametric(eq: EqState): EqState | undefined {
    if (eq.parametric === undefined || eq.parametric.length === 0) {
        return undefined;
    }
    const next: EqState = { gains: [...eq.gains] };
    if (eq.presetId !== undefined) {
        next.presetId = eq.presetId;
    }
    if (eq.customGains !== undefined) {
        next.customGains = [...eq.customGains];
    }
    return next;
}

/** 改一段：类型必须已知，数值夹到合法范围；索引越界 / 字段非法返回 undefined */
function patchParamBand(
    eq: EqState,
    index: number,
    patch: Partial<ParamEqBand>,
): EqState | undefined {
    const bands = eq.parametric;
    if (!bands || !Number.isInteger(index) || index < 0 || index >= bands.length) {
        return undefined;
    }
    const next: ParamEqBand = { ...bands[index]! };
    if (patch.filter !== undefined) {
        if (!(EQ_FILTERS as readonly string[]).includes(patch.filter)) {
            return undefined;
        }
        next.filter = patch.filter;
    }
    if (patch.freq !== undefined) {
        if (!Number.isFinite(patch.freq)) {
            return undefined;
        }
        next.freq = clamp(
            patch.freq,
            EQ_BAND_RANGE.freq.min,
            EQ_BAND_RANGE.freq.max,
        );
    }
    if (patch.q !== undefined) {
        if (!Number.isFinite(patch.q)) {
            return undefined;
        }
        next.q = clamp(patch.q, EQ_BAND_RANGE.q.min, EQ_BAND_RANGE.q.max);
    }
    if (patch.gain !== undefined) {
        if (!Number.isFinite(patch.gain)) {
            return undefined;
        }
        next.gain = clamp(
            patch.gain,
            EQ_BAND_RANGE.gain.min,
            EQ_BAND_RANGE.gain.max,
        );
    }
    return { ...eq, parametric: bands.map((b, i) => (i === index ? next : b)) };
}

/** 追加一段：未启用时从起始三段起；到段数上限返回 undefined */
function addParamBandTo(eq: EqState): EqState | undefined {
    const bands =
        eq.parametric !== undefined && eq.parametric.length > 0
            ? eq.parametric
            : defaultParametricBands();
    if (bands.length >= MAX_EQ_BANDS) {
        return undefined;
    }
    // 新段落在还没被占用的常用频点（都占了就 1 kHz）：拖频率立刻有地方去
    const grid = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
    const freq =
        grid.find(
            f => !bands.some(b => f >= b.freq * 0.8 && f <= b.freq * 1.25),
        ) ?? 1000;
    return {
        ...eq,
        parametric: [...bands, { filter: 'peaking', freq, q: 1, gain: 0 }],
    };
}

/** 删一段：至少保留一段（要退回图形模式请用 disableParametric） */
function removeParamBandFrom(
    eq: EqState,
    index: number,
): EqState | undefined {
    const bands = eq.parametric;
    if (
        !bands ||
        bands.length <= 1 ||
        !Number.isInteger(index) ||
        index < 0 ||
        index >= bands.length
    ) {
        return undefined;
    }
    return { ...eq, parametric: bands.filter((_, i) => i !== index) };
}

/** 宿主提供的读写与同步钩子 */
interface ParamEqHost {
    available(): boolean;
    getEq(): EqState;
    setEq(eq: EqState): void;
    /** 落库并整链同步 */
    commit(): void;
    /** 拖动中只同步链，不落库 */
    preview(): void;
}

class ParamEqController {
    readonly #host: ParamEqHost;

    constructor(host: ParamEqHost) {
        this.#host = host;
    }

    enable(): void {
        this.#apply(enableParametric, true);
    }

    disable(): void {
        this.#apply(disableParametric, true);
    }

    previewBand(index: number, patch: Partial<ParamEqBand>): void {
        this.#apply(eq => patchParamBand(eq, index, patch), false);
    }

    commitBand(index: number, patch: Partial<ParamEqBand>): void {
        this.#apply(eq => patchParamBand(eq, index, patch), true);
    }

    add(): void {
        this.#apply(addParamBandTo, true);
    }

    remove(index: number): void {
        this.#apply(eq => removeParamBandFrom(eq, index), true);
    }

    #apply(
        change: (eq: EqState) => EqState | undefined,
        commit: boolean,
    ): void {
        if (!this.#host.available()) {
            return;
        }
        const next = change(this.#host.getEq());
        if (!next) {
            return;
        }
        this.#host.setEq(next);
        if (commit) {
            this.#host.commit();
        } else {
            this.#host.preview();
        }
    }
}

/**
 * 给 AudioEffect 用的混入基类：对外暴露参数均衡的 6 个命令，向子类要读写与同步
 * 单独成类是为了把这块从 AudioEffect（受 600 行上限约束）里挪出来
 */
abstract class ParamEqSupport {
    readonly #param = new ParamEqController({
        available: () => this.paramEqAvailable(),
        getEq: () => this.paramEqState(),
        setEq: eq => this.paramEqSet(eq),
        commit: () => this.paramEqCommit(),
        preview: () => this.paramEqPreview(),
    });

    protected abstract paramEqAvailable(): boolean;
    protected abstract paramEqState(): EqState;
    protected abstract paramEqSet(eq: EqState): void;
    protected abstract paramEqCommit(): void;
    protected abstract paramEqPreview(): void;

    enableParametricEq(): void {
        this.#param.enable();
    }

    disableParametricEq(): void {
        this.#param.disable();
    }

    previewParamBand(index: number, patch: Partial<ParamEqBand>): void {
        this.#param.previewBand(index, patch);
    }

    commitParamBand(index: number, patch: Partial<ParamEqBand>): void {
        this.#param.commitBand(index, patch);
    }

    addParamBand(): void {
        this.#param.add();
    }

    removeParamBand(index: number): void {
        this.#param.remove(index);
    }
}

export {
    addParamBandTo,
    disableParametric,
    enableParametric,
    ParamEqController,
    ParamEqSupport,
    patchParamBand,
    removeParamBandFrom,
};
export type { ParamEqHost };
