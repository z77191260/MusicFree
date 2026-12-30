import type {
    EffectPreset,
    PackErrorCode,
    PresetDropReason,
    PresetKind,
} from './spec/types';
import type { IConfig } from '@/core/config';

/** 输出设备类别（与 native/audioOutput 的 AudioOutputKind 同值） */
type OutputKind = 'speaker' | 'wired' | 'bluetooth' | 'usb' | 'other';

/** 均衡绑定的作用域（按设备自动切 EQ）：输出类别 / 具体设备名 / 单曲 */
type BindingScope =
    | { type: 'output'; output: OutputKind }
    | { type: 'device'; device: string }
    | { type: 'track'; track: string };

/** 参数均衡允许的滤波器类型（与 spec/limits 的 EQ_FILTERS 同值） */
type ParamEqFilter =
    | 'peaking'
    | 'lowshelf'
    | 'highshelf'
    | 'lowpass'
    | 'highpass'
    | 'notch';

/** 参数均衡的一段：类型 / 频率 / Q / 增益 */
interface ParamEqBand {
    filter: ParamEqFilter;
    /** Hz，20–20000 */
    freq: number;
    /** Q 0.1–10（shelf 同为 Q 形式） */
    q: number;
    /** dB，-24–+12（仅 peaking / shelf 生效） */
    gain: number;
}

/** 均衡器槽的用户选择（持久化 audioEffect.eq 的校验后形态） */
interface EqState {
    /** 10 段图形均衡增益（dB，31 Hz … 16 kHz） */
    gains: number[];
    /** 选中的均衡预设完整 id；缺省 = 自定义曲线 */
    presetId?: string;
    /** 从自定义切到预设前的曲线快照；切回自定义时恢复 */
    customGains?: number[];
    /** 参数均衡：存在即参数模式，数组至少一段；缺省 = 图形模式 */
    parametric?: ParamEqBand[];
}

/** 音效槽的用户选择（持久化 audioEffect.effect 的校验后形态） */
interface EffectState {
    /** 选中的音效完整 id；缺省 = 无 */
    presetId?: string;
    /** presetId → knobId → 0..1；没存过的旋钮用预设默认值 */
    knobs: Record<string, Record<string, number>>;
}

/**
 * 已安装音效包的索引项（持久化 audioEffect.packs，只是缓存，可由 fx/packs/ 原文件重建）
 * presets 里 convolver.ir 存的是 `<sha1>.wav`（相对 fx/ir/），用时再拼成 file:// 绝对路径
 */
interface InstalledPack {
    id: string;
    name: string;
    author?: string;
    description?: string;
    license?: string;
    homepage?: string;
    /** 包内 id（不含 pack.id 前缀） */
    presets: EffectPreset[];
    /** 导入时间（ms） */
    installedAt: number;
}

/** 列表里的一个预设（给界面用） */
interface PresetSummary {
    /** 完整 id：内置 `builtin/pop`，音效包 `<pack.id>/<preset.id>` */
    id: string;
    kind: PresetKind;
    /** 内置：name 是 i18n 短 id（如 pop），按它查文案；音效包：name 是原文 */
    builtin: boolean;
    name: string;
    /** 所属音效包（内置预设没有） */
    packId?: string;
    packName?: string;
}

/** 当前音效的一个旋钮（给界面用） */
interface KnobView {
    id: string;
    /** 内置：i18n 短 id（如 intensity）；音效包：原文 */
    label: string;
    builtinLabel: boolean;
    /** 当前值 0..1（滑块位置） */
    value: number;
    /**
     * 内置音效的旋钮：引擎给的实际范围与步进（step 0 = 连续），界面可据此显示实际数值
     * 实际值 = min + value × (max − min)；音效包的旋钮没有
     */
    range?: { min: number; max: number; step: number };
}

/** 当前选中的音效（给界面用） */
interface CurrentEffect {
    preset: PresetSummary;
    knobs: KnobView[];
}

/** 当前选中的音效与旋钮定义，不含旋钮当前值（拖旋钮时不变；值用 useKnobValue 逐个订阅） */
interface CurrentEffectPreset {
    preset: PresetSummary;
    knobs: Omit<KnobView, 'value'>[];
}

/**
 * 音效包的来源（由包 id 前缀派生，不落库）：导入 APO 参数文本、单个 wav 时 id 分别是 `apo-` / `wav-` 开头
 * pack = .mfeffect 音效包（含导出的包）
 */
type PackSource = 'pack' | 'apo' | 'impulse';

/** 已安装音效包（给界面用） */
interface InstalledPackSummary {
    id: string;
    /** 来源：界面据此选图标和副标题 */
    source: PackSource;
    name: string;
    author?: string;
    description?: string;
    license?: string;
    homepage?: string;
    presets: PresetSummary[];
    installedAt: number;
}

/**
 * 导入失败的原因
 * - invalid / maybeNeedsUpdate / tooLarge / missingIr / irTooLong：同契约 §5.2（maybeNeedsUpdate 的措辞必须是「可能」需要更新）
 * - network：深链下载失败
 * - failed：读写文件出错等意外
 * - unsupported：当前平台不支持音效（iOS）
 * - engineUnavailable：当前安装包不支持音效（非官方签名 / 缺原生库，见 EngineStatus）；深链不会下载
 */
type ImportErrorCode =
    | PackErrorCode
    | 'network'
    | 'failed'
    | 'unsupported'
    | 'engineUnavailable';

/** 导入确认要展示的摘要 */
interface ImportPreview {
    /** 交给 confirmImport / cancelImport */
    token: string;
    pack: {
        id: string;
        /** 来源：界面据此选图标 */
        source: PackSource;
        name: string;
        author?: string;
        description?: string;
        license?: string;
        homepage?: string;
    };
    /** 将导入的预设 */
    presets: { id: string; name: string; kind: PresetKind }[];
    /** 被丢弃的预设：名字取不到时 name 缺省，界面可显示「第 n 个预设」（index 从 0 起，-1 = 未知） */
    dropped: {
        index: number;
        id?: string;
        name?: string;
        reason: PresetDropReason;
    }[];
    /** 已安装同 id 的包：确认后将覆盖 */
    overwrites: boolean;
}

type PrepareImportResult =
    | { ok: true; preview: ImportPreview }
    | { ok: false; error: ImportErrorCode };

/** expired：token 已确认 / 取消过或不存在；failed：落盘出错（已安装的包不受影响） */
type ConfirmImportResult =
    | { ok: true; packId: string }
    | { ok: false; error: 'expired' | 'failed' };

/**
 * 链接导入的进行态：界面据此显示下载进度、弹出确认 / 提示失败，处理完调 dismissPendingImport
 * downloading：id 标识这次下载（每个链接不同，整次下载不变，供 dismissPendingImport 指名取消）；
 * fileName 是链接末段（展示用）；received 已下载字节（单调递增，约 100 ms 更新一次）；
 * total 是响应头声明的总大小，服务器没给时缺省（界面显示不定进度）
 */
type PendingImport =
    | {
          status: 'downloading';
          id: number;
          url: string;
          fileName?: string;
          received: number;
          total?: number;
      }
    | { status: 'ready'; preview: ImportPreview }
    | { status: 'failed'; error: ImportErrorCode };

/**
 * 原生引擎状态
 * - pending：启动探测还没结束（界面别当成不支持；一般在打开音效页前就已落定）
 * - ready：可用
 * - unlicensed：非官方签名的安装包，引擎永久直通（fxSetChain 以 E_FX_UNLICENSED 拒绝）
 * - missing：缺原生库 / 引擎不可用
 * 后两种不再给原生发链，播放照常；用户的选择照样可改、照样落库
 */
type EngineStatus = 'pending' | 'ready' | 'unlicensed' | 'missing';

/** 诊断统计（fxGetStats 透传） */
interface AudioEffectStats {
    active: boolean;
    sampleRate: number;
    channels: number;
    framesProcessed: number;
    inputPeak: number;
    outputPeak: number;
    inputRms: number;
    outputRms: number;
}

/** 音效模块端口：UX 经此读写；由 app/container 注入实现 */
interface IAudioEffect {
    /**
     * 启动：一次性迁移旧均衡器配置、读回持久化选择与已安装包、探测引擎、把链同步给原生
     * 迁移与读回选择在调用时同步做完；包索引与引擎探测并行、异步完成（返回的 Promise 等它们），
     * 调用方不必 await，不拖其他模块启动
     * 须在 player.setup() 之后调；幂等，重复调用共享同一次；iOS 上只把 available 置 false
     */
    setup(): Promise<void>;

    /** 拖动均衡器某段（0..9，dB，夹到 ±12）：实时生效、不落库；在预设上拖动会先转成自定义 */
    previewEqBand(index: number, db: number): void;
    /** 拖动结束：落库并整链同步（增益余量随之重算）；也结束 beginEqGesture 开始的手势 */
    commitEqBand(index: number, db: number): void;
    /** 均衡器拖动手势开始：记下当前的均衡选择，供 cancelEqGesture 恢复 */
    beginEqGesture(): void;
    /** 手势被取消（系统打断 / 被父级滚动抢走）：恢复手势开始前的均衡选择并整链同步；拖动中被别的落库写进去的预览值也一并写回 */
    cancelEqGesture(): void;
    /** 选均衡预设（完整 id，kind 必须是 eq）；从自定义切过去时先快照当前曲线 */
    selectEqPreset(presetId: string): void;
    /** 切回自定义：恢复切到预设前的曲线快照（同时退出参数均衡） */
    selectEqCustom(): void;

    /** 进入参数均衡模式：默认给出低架 / 峰值 / 高架三段（全 0 dB），图形曲线保留 */
    enableParametricEq(): void;
    /** 退出参数均衡模式，回到图形曲线 */
    disableParametricEq(): void;
    /** 拖动参数均衡某段：实时生效、不落库 */
    previewParamBand(index: number, patch: Partial<ParamEqBand>): void;
    /** 提交参数均衡某段（松手 / 切换滤波类型等）：落库并整链同步 */
    commitParamBand(index: number, patch: Partial<ParamEqBand>): void;
    /** 新增一段默认峰值滤波（1 kHz / Q 1 / 0 dB）；已到段数上限则忽略 */
    addParamBand(): void;
    /** 删除第 index 段；至少保留一段 */
    removeParamBand(index: number): void;

    /**
     * 把当前生效的均衡保存为绑定（输出类型 / 具体设备 / 单曲）并立即生效
     * 绑定命中时后续调整均衡会写回该绑定；没命中时调整写回全局默认
     */
    saveBinding(scope: BindingScope, label?: string): void;
    /** 删除一条绑定（scopeKey）；若删的是当前生效绑定，立刻按优先级回退到下一个命中项或全局默认 */
    removeBinding(key: string): void;
    /** 恢复全局默认：有生效绑定则删除它；没有则把当前均衡记为全局默认 */
    useGlobalEq(): void;

    /** 选音效（完整 id，kind 必须是 effect）；null = 无 */
    selectEffect(presetId: string | null): void;
    /** 拖动当前音效的旋钮（0..1）：实时生效、不落库 */
    previewKnob(knobId: string, value: number): void;
    /** 拖动结束：落库并整链同步 */
    commitKnob(knobId: string, value: number): void;
    /** 当前音效的旋钮恢复默认 */
    resetKnobs(): void;
    /** 响度对齐正增益（dB，0..12）= 并进音效链增益余量节点；0 = 关闭。运行时态，不落库 */
    setReplayGainDb(db: number): void;

    /** 拖动音量提升（dB，夹到 VOLUME_BOOST、取整）：实时生效、不落库 */
    previewVolumeBoost(db: number): void;
    /** 拖动结束：落库 */
    commitVolumeBoost(db: number): void;

    /**
     * 导入第一步：解析文件（.mfeffect，或 Equalizer APO 参数文本），返回待确认的摘要；不改动已安装的包
     * @param uri file:// / content:// / 裸路径
     * @param fileName 原始文件名：APO 文本用它作包名；缺省取 uri 末段
     */
    prepareImport(uri: string, fileName?: string): Promise<PrepareImportResult>;
    /** 打开系统文件选择器再 prepareImport；用户取消返回 undefined */
    pickAndPrepareImport(): Promise<PrepareImportResult | undefined>;
    /** 导入第二步：落盘并更新索引；同 id 覆盖 */
    confirmImport(token: string): Promise<ConfirmImportResult>;
    /** 放弃导入，清理临时文件 */
    cancelImport(token: string): Promise<void>;
    /**
     * 从链接导入（深链 musicfree://effect/<url>，或音效页「从链接导入」）：下载到缓存（≤ 20 MB）后 prepareImport，
     * 下载进度与结果写进 pendingImport（usePendingImport），界面据此显示进度、弹确认
     */
    importFromLink(url: string): Promise<void>;
    /**
     * 关掉链接导入的进行态：还在下载的中止（取消下载），还在待确认的顺带 cancelImport
     * @param id 只取消这次下载（downloading 的 id）；进行态已不是它（被新链接顶替 / 已下完）时什么都不做
     */
    dismissPendingImport(id?: number): Promise<void>;
    /** 删除已安装的包（连同无人引用的 IR）；正在用的预设回落为「无」/ 自定义 */
    deletePack(packId: string): Promise<void>;

    /**
     * 导出当前均衡器为 .mfeffect，返回内部缓存里的文件路径（分享由界面用 infra/share 的 shareFile 负责）
     * @param name 包名 / 预设名（内置预设请传翻译后的显示名）
     */
    exportEq(name: string): Promise<string>;
    /** 导出某个预设（内置或已安装）；音效的旋钮默认值取当前值 */
    exportPreset(presetId: string, name: string): Promise<string>;

    /** 诊断：原生处理统计（读后清零）；不可用时返回 undefined */
    getStats(): Promise<AudioEffectStats | undefined>;
}

/** 构造注入依赖 */
interface AudioEffectDeps {
    /** 持久化选择与已安装包索引 */
    config: IConfig;
    /** 播放状态是否为 Playing；其他状态下拖动走整链，避免参数积压（见 EngineSync） */
    isPlaying: () => boolean;
    /** 启动时取一次当前输出设备（缺省 / 失败 = 内置输出） */
    getOutput?: () => Promise<OutputDeviceSnapshot | undefined>;
    /** 订阅输出设备变化；返回退订 */
    subscribeOutput?: (cb: (device: OutputDeviceSnapshot) => void) => () => void;
    /** 当前歌曲键（歌名 + 歌手归一）；无当前曲 = undefined */
    getTrack?: () => string | undefined;
    /** 订阅当前歌曲变化 */
    subscribeTrack?: (cb: (track: string | undefined) => void) => () => void;
    /** 当前时间（ms）；测试注入用，缺省 Date.now */
    now?: () => number;
}

/** 输出设备快照（与 native/audioOutput 的 AudioOutputDevice 同形，core 不直接依赖原生类型） */
interface OutputDeviceSnapshot {
    kind: OutputKind;
    name: string;
}

export type {
    AudioEffectDeps,
    AudioEffectStats,
    BindingScope,
    ConfirmImportResult,
    CurrentEffect,
    CurrentEffectPreset,
    EffectState,
    EngineStatus,
    EqState,
    ParamEqBand,
    ParamEqFilter,
    IAudioEffect,
    ImportErrorCode,
    ImportPreview,
    InstalledPack,
    InstalledPackSummary,
    KnobView,
    OutputDeviceSnapshot,
    OutputKind,
    PackSource,
    PendingImport,
    PrepareImportResult,
    PresetSummary,
};
