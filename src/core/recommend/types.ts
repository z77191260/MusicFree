import type { MusicItem, PlaylistGroup, PlaylistItemBase } from '@/types';

/** 播放反馈事件：由播放器事件跟踪器写入，用于负反馈与正反馈加权 */
export interface FeedbackEvent {
    /** mediaKey */
    key: string;
    kind: 'play' | 'skip';
    /** 毫秒时间戳 */
    at: number;
    /** 实际收听秒数 */
    seconds: number;
    /** 离开该曲时的听完比例 [0,1]（拿不到时长时缺省，走旧规则） */
    ratio?: number;
    /** 曲目时长（秒） */
    duration?: number;
    /** 是否播到了结尾（ratio ≥ 0.9） */
    completed?: boolean;
}

/** 听歌统计里与长期偏好相关的曲目累计（由 app/container 从 core/playStats 适配，推荐侧不直接依赖统计模块） */
export interface PlayStatTrack {
    item: MusicItem;
    /** 保留期内累计播放次数 */
    plays: number;
    /** 保留期内累计收听秒数 */
    seconds: number;
    /** 最近一次播放时间（毫秒时间戳） */
    lastAt: number;
}

/** 候选曲目的来源标签 */
export type CandidateOrigin =
    | 'history'
    | 'favorite'
    | 'local'
    | 'playlist'
    | 'topList'
    | 'recommend';

/** 候选来源元信息：歌单 / 榜单的身份与风格标签 */
export interface CandidateSource {
    id: string;
    kind: CandidateOrigin;
    platform: string;
    /** 平台给出的风格/场景标签（推荐歌单的 tag 名，如「华语流行」「摇滚」） */
    tags?: string[];
    /** 来源标题（歌单名 / 榜单名），仅作展示与弱语境 */
    title?: string;
    /**
     * 聚合插件内部的子平台 / 分组标识（榜单或推荐分类的 group 标题，缺省为 group-序号）
     * 单平台插件通常只有一组；聚合多平台插件靠它识别「同一插件下不同平台」做均衡
     */
    group?: string;
}

/** 历史「歌曲→标签」字典查询：由推荐单例注入，算法层保持纯函数（无字典时传 undefined） */
export type StoredTagLookup = (
    item: MusicItem,
) => ReadonlyMap<string, number> | undefined;

/** 推荐候选池条目 */
export interface Candidate {
    item: MusicItem;
    origin: CandidateOrigin;
    /** 来自哪个歌单 / 榜单（用于共现图与来源多样性） */
    sourceId?: string;
    /** 该曲出现过的所有来源 id（同一首歌可能在多个歌单 / 榜单里） */
    sourceIds?: string[];
    /** 榜单位次或来源序号（0 起，越小越靠前） */
    rank?: number;
    /** 在多少个来源中重复出现（热度代理） */
    occurrences: number;
    /** 所属子平台 / 分组（来自来源分组；本地条目缺省） */
    group?: string;
}

/** 单曲在用户画像中的权重 */
export interface ProfileEntry {
    item: MusicItem;
    weight: number;
    /** 最近一次正反馈时间（毫秒） */
    lastAt: number;
}

/** 用户画像：完全由本机数据构建，不联网、不上传 */
export interface UserProfile {
    /** 正反馈曲目（历史 / 收藏 / 本地歌单 / 完整播放） */
    positive: Map<string, ProfileEntry>;
    /** 歌手权重（正反馈汇总减去跳过惩罚） */
    artistWeights: Map<string, number>;
    /** 专辑权重 */
    albumWeights: Map<string, number>;
    /** 会话切分：相邻 30 分钟内播放的曲归为一次听歌会话，newest-first */
    sessions: MusicItem[][];
    /** 最近听过的曲目（newest-first，用于会话序列打分） */
    recent: MusicItem[];
    /** 跳过次数（按 mediaKey） */
    skipCounts: Map<string, number>;
    /** 跳过过的歌手（用于歌手级降权；单次切歌不升级到这里） */
    skippedArtists: Map<string, number>;
    /** 近期低比例跳过的曲目 key（用于类型级负反馈统计） */
    dislikedKeys: Set<string>;
    /** 用户手动标记「不喜欢」的曲目（跨平台同曲身份；不参与口味计算且推荐直接排除） */
    dislikedIds: Set<string>;
    /** 已听过的曲目 key（推荐结果默认排除，冷启动候选不足时再放宽） */
    heardKeys: Set<string>;
    /** 反馈事件总数 */
    feedbackCount: number;
}

/** 推荐理由：UI 据此显示「因为你听过…」等文案 */
export type RecommendReason =
    | 'coplay'
    | 'similar'
    | 'artist'
    | 'session'
    | 'favorite'
    | 'hot'
    | 'explore';

/** 打分拆解，便于调试与透明展示 */
export interface ScoreBreakdown {
    /** 与喜欢曲目的综合类型相似度（tag/artist/artistCo/coplay/album/lang/text 合成） */
    type: number;
    /** 同风格标签（平台歌单 tag + 歌单标题弱标签 + 同曲风歌手传播） */
    tag: number;
    /** 同歌手 */
    artist: number;
    /** 歌手共现（常一起被喜欢的歌手） */
    artistCo: number;
    /** 同专辑 */
    album: number;
    /** 共听共现（一起听过 / 同一歌单，含二跳传递） */
    coplay: number;
    /** 语言一致（中文/英文/日文/韩文…） */
    lang: number;
    /** 歌名 / 别名文本相似（仅弱佐证） */
    text: number;
    /** 最近在听的延续度 */
    session: number;
    /** 全画像的歌手 / 专辑亲和度 */
    affinity: number;
    /** 类型级负反馈降权（同一曲风下多首被跳过才生效） */
    tagPenalty: number;
    popularity: number;
    penalty: number;
    diversity: number;
}

/** 一条推荐结果 */
export interface Recommendation {
    item: MusicItem;
    score: number;
    reason: RecommendReason;
    /** 触发本条推荐的锚点歌名（如「因为你听过《七里香》」） */
    anchor?: string;
    breakdown: ScoreBreakdown;
}

/** 推荐生成结果的缓存快照 */
export interface RecommendSnapshot {
    items: Recommendation[];
    generatedAt: number;
    candidateCount: number;
    sourceCount: number;
    /** 是否冷启动（画像为空，暂时只能推热门） */
    coldStart: boolean;
}

/** 候选抓取的统计 */
export interface CandidateStats {
    candidateCount: number;
    sourceCount: number;
    /** 参与抓取的启用插件数 */
    pluginCount: number;
}

/** 外部依赖端口：只读取现有 core 单例，不改插件协议 */
export interface RecommendDeps {
    getHistory(): readonly MusicItem[];
    getFavorite(): readonly MusicItem[];
    getLocalPlaylists(): readonly { id: string; title: string }[];
    loadLocalPlaylist(
        id: string,
    ): Promise<{ musicList: readonly MusicItem[] } | null>;
    getEnabledPlugins(): readonly PluginPort[];
    subscribePlaybackStarted(cb: (item: MusicItem) => void): () => void;
    subscribeCurrentMusic(cb: (item: MusicItem | null) => void): () => void;
    subscribePlaybackState(cb: (state: string) => void): () => void;
    subscribeProgress(
        cb: (position: number, duration: number) => void,
    ): () => void;
    /** 听歌统计的曲目累计（可选：未接统计时推荐只吃历史 / 收藏 / 反馈） */
    getPlayStats?(): readonly PlayStatTrack[];
    now(): number;
}

/** 仅暴露推荐引擎用到的插件能力 */
export interface PluginPort {
    platform: string;
    supportedMethods: ReadonlySet<string>;
    methods: {
        getTopLists(): Promise<readonly PlaylistGroup[]>;
        getTopListDetail(
            item: PlaylistItemBase,
            page: number,
        ): Promise<{
            musicList?: MusicItem[];
        } | null>;
        getRecommendPlaylistTags(): Promise<{
            pinned?: { id: string; title?: string }[];
            data?: {
                title?: string;
                data?: { id: string; title?: string }[];
            }[];
        }>;
        getRecommendPlaylistsByTag(
            tag: { id: string; title?: string },
            page?: number,
        ): Promise<{ data?: PlaylistItemBase[] }>;
        getPlaylistInfo(
            item: PlaylistItemBase,
            page: number,
        ): Promise<{ musicList?: MusicItem[] } | null>;
    };
}
