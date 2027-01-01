/**
 * 配置项 schema：扁平点分 key → 值类型
 * key 名与 JSON 序列化是持久化 wire 契约（沿用 legacy `App.config` store），冻结不可改
 * 各 key 由其归属功能轮按需新增；legacy 键沿用其冻结点分名，新键自首次发布起同样冻结
 */
import {
    integerInRange,
    isBoolean,
    isFiniteNumber,
    isNonEmptyString,
    isRecord,
    isString,
    numberInRange,
    oneOf,
    stringMatching,
} from '@/utils/guards';
import {
    DEFAULT_HEADSET_KEY_CONFIG,
    isHeadsetKeyConfig,
} from '@/utils/headsetKeys';
import { isQualityKey } from '@/utils/media';
import {
    isSmartListRule,
    SMART_LIST_RULES_MAX,
} from '@/utils/smartListRules';

import type { Locale } from '@/i18n';
import type { FloatingLyricMode, HomeTemplate, QualityKey } from '@/types';
import type { HeadsetKeyConfig } from '@/utils/headsetKeys';
import type { SmartListRule } from '@/utils/smartListRules';

export interface ConfigSchema {
    /** 界面语言；未设 = 跟随 i18n 默认（zh-CN） */
    'app.language': Locale;
    /** 插件订阅源列表（干净数组存储；读时兼容 legacy 双重编码字符串，见 core/plugin getSubscriptions） */
    'plugin.subscribeUrl': { name: string; url: string }[];
    /** 允许旧版本插件覆盖新版本插件（关 = 已装版本更新时拒装）；legacy 冻结键，其原意即此 */
    'basic.notCheckPluginVersion': boolean;
    /** 忽略插件声明的 appVersion 范围：与当前 App 不匹配时仍安装并启用 */
    'plugin.ignoreAppVersion': boolean;
    /** 启动时自动更新已装插件 */
    'basic.autoUpdatePlugin': boolean;
    /** 播放：使用移动网络播放（关则流量下拦截联网播放）；legacy 拼写 Celluar 冻结 */
    'basic.useCelluarNetworkPlay': boolean;
    /** 播放：启动时自动播放「猜你喜欢」歌单（不恢复上次队列；关闭则仅载入上次会话且不自动出声） */
    'basic.autoPlayWhenAppStart': boolean;
    'basic.notInterrupt': boolean;
    /** 播放：播放失败时自动停止（关则自动跳下一首） */
    'basic.autoStopWhenError': boolean;
    /** 播放：默认播放音质 */
    'basic.defaultPlayQuality': QualityKey;
    /** 播放：默认音质缺失时的回退方向（asc=往更高、desc=往更低） */
    'basic.playQualityOrder': 'asc' | 'desc';
    /** 播放：播放失败时尝试更换音源（跨插件找相似歌） */
    'basic.tryChangeSourceWhenPlayFail': boolean;
    /** 播放：音频缓存上限（字节；= 边下边播缓存） */
    'basic.maxCacheSize': number;
    /** 历史：最近播放记录上限（条，1–1000） */
    'basic.maxHistoryLen': number;
    /** Local playlist：新建歌单的默认曲目排序；值域与 core/playlist 的 PlaylistMusicSortMode 同源 */
    'playlist.defaultMusicSortMode':
        | 'manual'
        | 'title'
        | 'titleDesc'
        | 'artist'
        | 'artistDesc'
        | 'album'
        | 'albumDesc'
        | 'addedAt'
        | 'addedAtDesc';
    /** 搜索：点单曲的行为——playMusic=仅播放该曲；playMusicAndReplace=用当前来源结果替换队列并播放（legacy wire 冻结） */
    'basic.clickMusicInSearch': 'playMusic' | 'playMusicAndReplace';
    /** 界面：停留在正在播放页时保持屏幕常亮 */
    'basic.musicDetailAwake': boolean;
    /** 正在播放页：每次进入时先显示哪一屏 */
    'musicDetail.defaultView': 'cover' | 'lyric';
    /** 界面：首页模板（入口区与推荐卡片排布）；空串 = 未手动指定，跟随当前主题绑定的模板 */
    'appearance.homeTemplate': HomeTemplate | '';
    /** 界面：自定义首页入口卡（顺序 / 尺寸 / 显隐），形状见 pages/home/lib/homeCards */
    'appearance.homeCards': unknown[];
    /** 界面：本地音乐「全部」曲目视图模式（列表 / 封面网格） */
    'localMusic.viewMode': 'list' | 'grid';

    // —— 播放增强（响度 / 过渡 / 续播 / 车机自动化）——
    /** 响度对齐（ReplayGain）：读本地文件内嵌 ReplayGain 标签，或插件的积分响度，按增益缩放播放音量 */
    'playback.replayGain': boolean;
    /** 响度对齐取曲目增益还是专辑增益 */
    'playback.replayGainMode': 'track' | 'album';
    /** 响度对齐预放大（dB，-12 ~ +12）；正增益受播放器音量上限 1 截断 */
    'playback.replayGainPreamp': number;
    /** 响度对齐防削波：峰值过载时把增益压到不削波 */
    'playback.replayGainPreventClip': boolean;
    /** 交叉淡入淡出时长（秒，0 = 关闭/无缝切换；0.5 ~ 12） */
    'playback.crossfadeSeconds': number;
    /** 记住每首歌的播放位置，再次播放时从上次位置继续 */
    'playback.rememberPosition': boolean;
    /** 蓝牙 / 耳机断开时自动暂停（Android） */
    'playback.autoPauseOnDisconnect': boolean;
    /** 车机 / 车机版启动时自动进入正在播放页（Android） */
    'playback.carOpenPlayer': boolean;
    /** 跳过歌曲中的长静音段（Android，Media3 静音跳过） */
    'playback.skipSilence': boolean;
    /** 蓝牙设备连上时自动恢复播放（连接前在播 / 刚因断开暂停；Android） */
    'playback.autoResumeBluetooth': boolean;
    /** 有线耳机 / USB 设备连上时自动恢复播放（同上；Android） */
    'playback.autoResumeWired': boolean;

    // —— 下载 ——
    /** 下载：最大并发下载数（1–5） */
    'basic.maxDownload': number;
    /** 下载：一条完成后到下一条开始的冷却毫秒（0=无冷却） */
    'basic.downloadInterval': number;
    /** 下载：默认下载音质（独立于播放音质） */
    'basic.defaultDownloadQuality': QualityKey;
    /** 下载：默认音质缺失时的回退方向（asc=往更高、desc=往更低） */
    'basic.downloadQualityOrder': 'asc' | 'desc';
    /** 下载：使用移动网络下载（关则仅 Wi-Fi，移动网络下暂停等 Wi-Fi）；对齐 useCelluarNetworkPlay 的冻结拼写 Celluar */
    'basic.useCelluarNetworkDownload': boolean;
    /**
     * 下载：落盘目录绝对路径；空串 = app 私有默认目录（`infra/paths` 的 defaultDownloadDir）
     * 设备本地事实（换机后路径未必存在），故**不进备份白名单**
     * 有效目录由 `core/download` 解析（resolveDownloadDir），别在别处自己拼
     */
    'basic.downloadPath': string;

    // —— 歌词 ——
    /** 当前歌曲所属插件无歌词时，自动从其它已启用插件搜索 */
    'lyric.autoSearchLyric': boolean;
    /** 歌词画布字号档位：small=16 / standard=18 / large=22 / xlarge=28（dp） */
    'lyric.fontSize': 'small' | 'standard' | 'large' | 'xlarge';
    /** 显示译文；歌词画布与悬浮歌词共用同一真相，由歌词页的「翻译」开关写入 */
    'lyric.showTranslation': boolean;
    /** 显示音译（歌词画布的原文上方）；由歌词页的「音译」开关写入 */
    'lyric.showRomanization': boolean;
    /** 歌词普通文字颜色（#RRGGBB / #RRGGBBAA）；空串 = 跟随主题（coverTextSecondary）。播放页与歌词页共用 */
    'lyric.textColor': string;
    /** 歌词当前高亮行颜色；空串 = 跟随主题主色（coverAccent）。播放页与歌词页共用 */
    'lyric.activeColor': string;

    // —— 悬浮歌词（Android 悬浮窗）——
    // 两种形态互斥单选：桌面歌词卡（可交互）与状态栏条（纯展示）
    // 形态无关项留在 floatingLyric.*，形态私有项进 floatingLyric.<mode>.*（值域与默认值按形态各不相同）
    /** 总开关；持久化，重启后按此 + 悬浮窗权限恢复显示 */
    'floatingLyric.enabled': boolean;
    /** 当前呈现形态 */
    'floatingLyric.mode': FloatingLyricMode;
    /** 文字色：`#RRGGBB` 或 `#RRGGBBAA`（CSS 顺序，colord 序列化）；原生桥转 Android ARGB。两形态共用，属用户偏好非主题 token */
    'floatingLyric.textColor': string;
    /** 桌面歌词卡：字号 sp（取自 core 的档位表 14–24） */
    'floatingLyric.desktop.fontSize': number;
    /** 桌面歌词卡：底色浓度 0–0.9（黑底；仅未锁定且刚操作过时绘制，静置即淡出） */
    'floatingLyric.desktop.backgroundOpacity': number;
    /** 桌面歌词卡：归一化纵向锚点 0–1（按安全区内的可移动范围）；拖动松手写入 */
    'floatingLyric.desktop.positionY': number;
    /** 桌面歌词卡：锁定态，完全点击穿透、只展示不响应 */
    'floatingLyric.desktop.locked': boolean;
    /** 状态栏条：字号 sp（取自 core 的档位表 12–18） */
    'floatingLyric.statusBar.fontSize': number;
    /** 状态栏条：底色浓度 0–0.9（黑底，跟随文字宽度不铺满）；默认 0 = 纯文字 */
    'floatingLyric.statusBar.backgroundOpacity': number;
    /** 状态栏条：归一化纵向锚点 0–1；此形态不可拖，由设置面板写入 */
    'floatingLyric.statusBar.positionY': number;
    /** 状态栏条：归一化横向位置 0–1（按文字可移动的范围）；0.5 = 居中 */
    'floatingLyric.statusBar.positionX': number;
    /** 状态栏条：文字阴影；浅色背景配深色字时可关 */
    'floatingLyric.statusBar.textShadow': boolean;

    // —— 车机与蓝牙（Android）——
    /** 把当前句写进媒体会话元数据，供车机 / 蓝牙设备显示（锁屏与通知标题随之变为歌词） */
    'sessionLyric.enabled': boolean;
    /** 是否响应耳机 / 蓝牙媒体按键（关 = 吞掉媒体键，不播放 / 暂停 / 切歌） */
    'headset.respondToMediaKeys': boolean;
    /** 耳机按键动作映射：单击 / 双击 / 三击 / 长按；'default' = 沿用系统默认 */
    'headset.keyActions': HeadsetKeyConfig;

    // —— 音效 / 均衡器（Android 系统 EQ；原生不持久，启动后由 core/audioEffect 重放）——
    /** 均衡器开关；关 = 旁路（增益保留） */
    'audioEffect.eqEnabled': boolean;
    /** 各频段增益（millibel，按频段序号顺序）；重放真相源。段数由设备定，不匹配则回落拉平 */
    'audioEffect.eqGains': number[];
    /** 选中的系统预设英文原名；缺省（未设）= 自定义（手动调过增益） */
    'audioEffect.eqPreset': string;
    /** 自定义槽：套预设前快照的自定义曲线；切回自定义时恢复，缺省 / 段数不符则全 0 */
    'audioEffect.eqCustomGains': number[];
    // 以上四个是旧系统均衡器的键：保留不删（wire 冻结），由 core/audioEffect 的 legacyEq 一次性迁移后不再读

    // —— 音效（自研音效链；读回由 core/audioEffect 再做一遍细校验）——
    /** 均衡器：10 段增益（dB）、选中的均衡预设（缺省 = 自定义）、切到预设前的自定义曲线快照 */
    'audioEffect.eq': {
        gains: number[];
        presetId?: string;
        customGains?: number[];
        /** 参数均衡：存在且非空即启用参数模式（图形增益保留在 gains 里，供切回时恢复） */
        parametric?: ParametricBandConfig[];
    };
    /** 音效：选中的音效（缺省 = 无）、各预设的旋钮值（presetId → knobId → 0..1） */
    'audioEffect.effect': {
        presetId?: string;
        knobs?: Record<string, Record<string, number>>;
    };
    /** 全局默认均衡：没有命中设备 / 歌曲绑定时使用；形状同 audioEffect.eq */
    'audioEffect.defaultEq': {
        gains: number[];
        presetId?: string;
        customGains?: number[];
        parametric?: ParametricBandConfig[];
    };
    /** 全局默认音效：没有命中设备 / 歌曲绑定时使用；形状同 audioEffect.effect */
    'audioEffect.defaultEffect': {
        presetId?: string;
        knobs?: Record<string, Record<string, number>>;
    };
    /** 按输出设备 / 歌曲绑定的 EQ + 音效（形状见 core/audioEffect 的 EqBinding）；不进备份 */
    'audioEffect.bindings': unknown[];
    /** 音量提升（dB，0 = 关闭）；不进备份：合适的值取决于设备和耳机，恢复到别的设备上可能突然变响 */
    'audioEffect.boost': number;
    /**
     * 已安装音效包索引（缓存，可由 fx/packs/ 原文件重建）；形状见 core/audioEffect 的 InstalledPack
     * 不进备份：包的 IR 原文件不随设置走（设计 §6.4 知情欠账）
     */
    'audioEffect.packs': unknown[];

    // —— 定时关闭（倒计时本身不持久化：进程没了播放也没了，恢复反而是惊吓）——
    /** 到点时若正在播歌，等它放完再停（默认开） */
    'sleepTimer.waitForCurrentEnd': boolean;
    /** 上次自定义时长（分钟，1–720）；自定义输入的预填值 */
    'sleepTimer.lastCustomMinutes': number;

    // —— 自动分类 / 智能歌单 ——
    /** 低评分分类的星级上限（1–4；评分 ≤ 该值归入「低评分」） */
    'smartLists.lowRatingThreshold': number;
    /** 长曲目分类的时长下限（秒，60–7200） */
    'smartLists.longTrackSeconds': number;
    /** 每个自动分类最多展示的曲目数（10–500） */
    'smartLists.maxItems': number;
    /** 自定义规则智能歌单（顺序即展示顺序；上限 SMART_LIST_RULES_MAX 条） */
    'smartLists.custom': SmartListRule[];

    // —— 投放（设备绑定，不进备份）——
    /** 上次稳定投放过的设备与它可用的推流格式；面板只据此标「上次使用」，不自动连接 */
    'cast.lastDevice': {
        udn: string;
        name: string;
        format: 'flac' | 'wav' | 'l16' | null;
    } | null;

    // —— WebDAV 备份（键名沿用 legacy，升级用户设置直接对上）——
    // 凭据不入备份文件（协议约定），故这三项永不进 core/backup 的 settings 白名单
    /** 服务器地址，含 scheme 与可选子路径 */
    'webdav.url': string;
    'webdav.username': string;
    'webdav.password': string;
}

export type ConfigKey = keyof ConfigSchema;

/** 配置端口：UX / 其他 core 经此读写（DI 注入 IConfig） */
export interface IConfig {
    /**
     * 读配置；未设或存量值不合值域（旧版本遗留、误写）时回中央默认（configDefaults），仍无则 undefined
     * 与 useConfig 同一语义
     */
    get<K extends ConfigKey>(key: K): ConfigSchema[K] | undefined;
    /**
     * 读原始持久值，不回落默认、不校验值域；未设即 undefined
     * 用于判定用户是否显式设过该项，以及需要自行兼容旧格式的读取方
     */
    getStored<K extends ConfigKey>(key: K): ConfigSchema[K] | undefined;
    /** 写配置；value 为 undefined 时清除该项 */
    set<K extends ConfigKey>(key: K, value?: ConfigSchema[K]): void;
    /**
     * 值是否落在该 key 的值域（枚举 / 范围 / 格式）
     * 供备份恢复等**不可信输入**在写入前自检；set 本身不做校验，既有调用方行为不变
     */
    isValid<K extends ConfigKey>(
        key: K,
        value: unknown,
    ): value is ConfigSchema[K];
    /** 订阅指定 key 的变更（只通知、不回放当前值），返回退订；供非 React 的 core 用 */
    subscribe(keys: readonly ConfigKey[], cb: () => void): () => void;
}

/**
 * 中央默认表：未显式设置时的回退值（单一真相源，取代散落的 ?? 默认）
 * 无合理默认的项（如 plugin.subscribeUrl）不列，读时回 undefined
 */
export const configDefaults: Partial<ConfigSchema> = {
    'basic.autoUpdatePlugin': false,
    'basic.notCheckPluginVersion': false,
    'plugin.ignoreAppVersion': false,
    'basic.useCelluarNetworkPlay': false,
    'basic.autoPlayWhenAppStart': true,
    'basic.notInterrupt': false,
    'basic.autoStopWhenError': false,
    'basic.defaultPlayQuality': 'standard',
    'basic.playQualityOrder': 'asc',
    'basic.tryChangeSourceWhenPlayFail': false,
    'basic.maxCacheSize': 512 * 1024 * 1024,
    'playback.replayGain': false,
    'playback.replayGainMode': 'track',
    'playback.replayGainPreamp': 0,
    'playback.replayGainPreventClip': true,
    'playback.crossfadeSeconds': 0,
    'playback.rememberPosition': true,
    'playback.autoPauseOnDisconnect': true,
    'playback.carOpenPlayer': false,
    'playback.skipSilence': false,
    'playback.autoResumeBluetooth': false,
    'playback.autoResumeWired': false,
    'basic.maxHistoryLen': 50,
    /** 歌单默认按加入时间倒序：第一首=最近加入、封面随之 */
    'playlist.defaultMusicSortMode': 'addedAtDesc',
    'basic.clickMusicInSearch': 'playMusic',
    'basic.musicDetailAwake': false,
    'musicDetail.defaultView': 'cover',
    'appearance.homeTemplate': '',
    'localMusic.viewMode': 'list',
    'basic.maxDownload': 3,
    'basic.downloadInterval': 0,
    'basic.defaultDownloadQuality': 'standard',
    'basic.downloadQualityOrder': 'asc',
    'basic.useCelluarNetworkDownload': false,
    'basic.downloadPath': '',
    'lyric.autoSearchLyric': false,
    'lyric.fontSize': 'standard',
    'lyric.showTranslation': false,
    'lyric.showRomanization': false,
    'lyric.textColor': '',
    'lyric.activeColor': '',
    'floatingLyric.enabled': false,
    'floatingLyric.mode': 'desktop',
    'floatingLyric.textColor': '#FFFFFF',
    'floatingLyric.desktop.fontSize': 18,
    'floatingLyric.desktop.backgroundOpacity': 0.55,
    // 可移动范围（安全区高 − 卡片高）的 18%：上半屏靠上，避开状态栏与底部手势区
    'floatingLyric.desktop.positionY': 0.18,
    'floatingLyric.desktop.locked': false,
    'floatingLyric.statusBar.fontSize': 14,
    'floatingLyric.statusBar.backgroundOpacity': 0,
    'floatingLyric.statusBar.positionY': 0,
    'floatingLyric.statusBar.positionX': 0.5,
    'floatingLyric.statusBar.textShadow': true,
    'sessionLyric.enabled': false,
    'headset.respondToMediaKeys': true,
    'headset.keyActions': DEFAULT_HEADSET_KEY_CONFIG,
    // audioEffect.eqEnabled 默认关； eqGains/eqPreset 不列默认 → 读回 undefined，setup 按设备段数拉平并落库
    'audioEffect.eqEnabled': false,
    // audioEffect.eq / effect / boost / packs 不列默认：读回 undefined 时由 core/audioEffect 回落平直 / 无 / 0 / 重建
    // 睡眠场景里几分钟误差无代价、被切醒有，故默认不中断歌曲
    // lastCustomMinutes 不列默认 → 未用过自定义时读回 undefined，面板不显示「上次」
    'sleepTimer.waitForCurrentEnd': true,
    'smartLists.lowRatingThreshold': 2,
    'smartLists.longTrackSeconds': 600,
    'smartLists.maxItems': 100,
    'cast.lastDevice': null,
};

function isCastLastDevice(
    value: unknown,
): value is ConfigSchema['cast.lastDevice'] {
    return (
        value === null ||
        (isRecord(value) &&
            isNonEmptyString(value.udn) &&
            isString(value.name) &&
            (value.format === null ||
                value.format === 'flac' ||
                value.format === 'wav' ||
                value.format === 'l16'))
    );
}

/** 音效的 10 段图形均衡曲线：10 个有限数（值域由 core/audioEffect 读回时夹紧） */
function isGraphicGains(value: unknown): value is number[] {
    return (
        Array.isArray(value) &&
        value.length === 10 &&
        value.every(isFiniteNumber)
    );
}

/** 参数均衡的一段（落库形态；值域由 core/audioEffect 读回时再夹紧） */
interface ParametricBandConfig {
    filter: string;
    freq: number;
    q: number;
    gain: number;
}

function isParametricBand(value: unknown): value is ParametricBandConfig {
    return (
        isRecord(value) &&
        isNonEmptyString(value.filter) &&
        isFiniteNumber(value.freq) &&
        isFiniteNumber(value.q) &&
        isFiniteNumber(value.gain)
    );
}

/** audioEffect.eq / defaultEq 的落库形态：10 段曲线 + 可选预设 id、自定义快照与参数均衡段 */
function isEqStateLike(value: unknown): value is {
    gains: number[];
    presetId?: string;
    customGains?: number[];
    parametric?: ParametricBandConfig[];
} {
    return (
        isRecord(value) &&
        isGraphicGains(value.gains) &&
        (value.presetId === undefined || isNonEmptyString(value.presetId)) &&
        (value.customGains === undefined || isGraphicGains(value.customGains)) &&
        (value.parametric === undefined ||
            (Array.isArray(value.parametric) &&
                value.parametric.length <= 20 &&
                value.parametric.every(isParametricBand)))
    );
}

/** audioEffect.effect / defaultEffect 的落库形态：音效预设 id + 旋钮值 */
function isEffectStateLike(value: unknown): value is {
    presetId?: string;
    knobs?: Record<string, Record<string, number>>;
} {
    return (
        isRecord(value) &&
        (value.presetId === undefined || isNonEmptyString(value.presetId)) &&
        (value.knobs === undefined ||
            (isRecord(value.knobs) &&
                Object.values(value.knobs).every(
                    knobs =>
                        isRecord(knobs) &&
                        Object.values(knobs).every(isFiniteNumber),
                )))
    );
}

/** 0–1 比例的归一化坐标 */
const isUnitInterval = numberInRange(0, 1);

/**
 * 各 key 的值域规则：判定一个不可信来源的值能否落库
 * 与 configDefaults 同为 schema 元知识，故并列于此；消费方经 IConfig.isValid 调用
 * 末尾 satisfies 保证**每个 key 都有规则**，并挡住比 ConfigSchema 更宽的谓词；
 * 但它管不了「谓词比类型更窄」（如只认 'asc' 会漏掉 'desc'）与具体数值区间——那些由单元测试锁定
 */
export const configRules = {
    'app.language': oneOf('zh-CN', 'zh-TW', 'en-US'),
    'plugin.subscribeUrl': (
        value: unknown,
    ): value is ConfigSchema['plugin.subscribeUrl'] =>
        Array.isArray(value) &&
        value.every(
            item =>
                isRecord(item) &&
                typeof item.name === 'string' &&
                typeof item.url === 'string',
        ),
    'basic.autoUpdatePlugin': isBoolean,
    'basic.notCheckPluginVersion': isBoolean,
    'plugin.ignoreAppVersion': isBoolean,
    'basic.useCelluarNetworkPlay': isBoolean,
    'basic.autoPlayWhenAppStart': isBoolean,
    'basic.notInterrupt': isBoolean,
    'basic.autoStopWhenError': isBoolean,
    'basic.defaultPlayQuality': isQualityKey,
    'basic.playQualityOrder': oneOf('asc', 'desc'),
    'basic.tryChangeSourceWhenPlayFail': isBoolean,
    // 沿用 legacy 设置页的产品区间 100MB–8192MB（落库单位为字节）
    'basic.maxCacheSize': integerInRange(100 * 1024 * 1024, 8192 * 1024 * 1024),
    'playback.replayGain': isBoolean,
    'playback.replayGainMode': oneOf('track', 'album'),
    'playback.replayGainPreamp': numberInRange(-12, 12),
    'playback.replayGainPreventClip': isBoolean,
    'playback.crossfadeSeconds': numberInRange(0, 12),
    'playback.rememberPosition': isBoolean,
    'playback.autoPauseOnDisconnect': isBoolean,
    'playback.carOpenPlayer': isBoolean,
    'playback.skipSilence': isBoolean,
    'playback.autoResumeBluetooth': isBoolean,
    'playback.autoResumeWired': isBoolean,
    // legacy 选项最大 500，此处放宽上限、只挡会撑爆内存的量级
    'basic.maxHistoryLen': integerInRange(1, 1000),
    'playlist.defaultMusicSortMode': oneOf(
        'manual',
        'title',
        'titleDesc',
        'artist',
        'artistDesc',
        'album',
        'albumDesc',
        'addedAt',
        'addedAtDesc',
    ),
    'basic.clickMusicInSearch': oneOf('playMusic', 'playMusicAndReplace'),
    'basic.musicDetailAwake': isBoolean,
    'musicDetail.defaultView': oneOf('cover', 'lyric'),
    'appearance.homeTemplate': oneOf(
        '',
        'classic',
        'compact',
        'discover',
        'custom',
    ),
    'appearance.homeCards': (value: unknown): value is unknown[] =>
        Array.isArray(value),
    'localMusic.viewMode': oneOf('list', 'grid'),
    'basic.maxDownload': integerInRange(1, 5),
    'basic.downloadInterval': integerInRange(0, 60_000),
    'basic.defaultDownloadQuality': isQualityKey,
    'basic.downloadQualityOrder': oneOf('asc', 'desc'),
    'basic.useCelluarNetworkDownload': isBoolean,
    // 空串（用默认目录）或绝对路径。这里只挡明显不成形的值：形态的最终判据是
    // core/download 的 isUsableDownloadDir（写入侧一律经 normalizeDownloadDir，
    // 读出侧非法即回退默认目录），存在性与可写性要碰盘、由落地前的探针管
    'basic.downloadPath': stringMatching(/^(\/.+)?$/),
    'lyric.autoSearchLyric': isBoolean,
    'lyric.fontSize': oneOf('small', 'standard', 'large', 'xlarge'),
    'lyric.showTranslation': isBoolean,
    'lyric.showRomanization': isBoolean,
    'lyric.textColor': stringMatching(/^(#[0-9a-f]{6}([0-9a-f]{2})?)?$/i),
    'lyric.activeColor': stringMatching(/^(#[0-9a-f]{6}([0-9a-f]{2})?)?$/i),
    'floatingLyric.enabled': isBoolean,
    'floatingLyric.mode': oneOf('desktop', 'statusBar'),
    'floatingLyric.textColor': stringMatching(/^#[0-9a-f]{6}([0-9a-f]{2})?$/i),
    // 值域比档位表宽：档位是 UI 的取值手段，能正常渲染的范围由此把关（原生另有 clamp）
    'floatingLyric.desktop.fontSize': numberInRange(12, 32),
    'floatingLyric.desktop.backgroundOpacity': numberInRange(0, 0.9),
    'floatingLyric.desktop.positionY': isUnitInterval,
    'floatingLyric.desktop.locked': isBoolean,
    'floatingLyric.statusBar.fontSize': numberInRange(12, 18),
    'floatingLyric.statusBar.backgroundOpacity': numberInRange(0, 0.9),
    'floatingLyric.statusBar.positionY': isUnitInterval,
    'floatingLyric.statusBar.positionX': isUnitInterval,
    'floatingLyric.statusBar.textShadow': isBoolean,
    'sessionLyric.enabled': isBoolean,
    'headset.respondToMediaKeys': isBoolean,
    'headset.keyActions': (
        value: unknown,
    ): value is HeadsetKeyConfig => isHeadsetKeyConfig(value),
    'audioEffect.eqEnabled': isBoolean,
    'audioEffect.eqGains': (
        value: unknown,
    ): value is ConfigSchema['audioEffect.eqGains'] =>
        Array.isArray(value) && value.every(isFiniteNumber),
    'audioEffect.eqPreset': isNonEmptyString,
    'audioEffect.eqCustomGains': (
        value: unknown,
    ): value is ConfigSchema['audioEffect.eqCustomGains'] =>
        Array.isArray(value) && value.every(isFiniteNumber),
    'audioEffect.eq': (
        value: unknown,
    ): value is ConfigSchema['audioEffect.eq'] => isEqStateLike(value),
    'audioEffect.defaultEq': (
        value: unknown,
    ): value is ConfigSchema['audioEffect.defaultEq'] => isEqStateLike(value),
    'audioEffect.bindings': (
        value: unknown,
    ): value is ConfigSchema['audioEffect.bindings'] => Array.isArray(value),
    'audioEffect.effect': (
        value: unknown,
    ): value is ConfigSchema['audioEffect.effect'] => isEffectStateLike(value),
    'audioEffect.defaultEffect': (
        value: unknown,
    ): value is ConfigSchema['audioEffect.defaultEffect'] =>
        isEffectStateLike(value),
    'audioEffect.boost': isFiniteNumber,
    'audioEffect.packs': (
        value: unknown,
    ): value is ConfigSchema['audioEffect.packs'] => Array.isArray(value),
    'sleepTimer.waitForCurrentEnd': isBoolean,
    'sleepTimer.lastCustomMinutes': integerInRange(1, 720),
    'smartLists.lowRatingThreshold': integerInRange(1, 4),
    'smartLists.longTrackSeconds': integerInRange(60, 7200),
    'smartLists.maxItems': integerInRange(10, 500),
    'smartLists.custom': (
        value: unknown,
    ): value is ConfigSchema['smartLists.custom'] =>
        Array.isArray(value) &&
        value.length <= SMART_LIST_RULES_MAX &&
        value.every(isSmartListRule),
    'cast.lastDevice': isCastLastDevice,
    // 凭据只求「是字符串」：URL 形态由连接时的真实请求判定，用户名密码本就无从校验
    'webdav.url': isNonEmptyString,
    'webdav.username': isString,
    'webdav.password': isString,
} satisfies {
    [K in ConfigKey]: (value: unknown) => value is ConfigSchema[K];
};
