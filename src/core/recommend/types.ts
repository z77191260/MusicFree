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
}

/** 候选曲目的来源标签 */
export type CandidateOrigin =
    | 'history'
    | 'favorite'
    | 'local'
    | 'playlist'
    | 'topList'
    | 'recommend';

/** 推荐候选池条目 */
export interface Candidate {
    item: MusicItem;
    origin: CandidateOrigin;
    /** 来自哪个歌单 / 榜单（用于共现图与来源多样性） */
    sourceId?: string;
    /** 榜单位次或来源序号（0 起，越小越靠前） */
    rank?: number;
    /** 在多少个来源中重复出现（热度代理） */
    occurrences: number;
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
    /** 跳过过的歌手（用于歌手级降权） */
    skippedArtists: Map<string, number>;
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
    | 'hot';

/** 打分拆解，便于调试与透明展示 */
export interface ScoreBreakdown {
    cf: number;
    content: number;
    session: number;
    affinity: number;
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
    loadLocalPlaylist(id: string): Promise<{ musicList: readonly MusicItem[] } | null>;
    getEnabledPlugins(): readonly PluginPort[];
    subscribePlaybackStarted(cb: (item: MusicItem) => void): () => void;
    subscribeCurrentMusic(cb: (item: MusicItem | null) => void): () => void;
    subscribePlaybackState(cb: (state: string) => void): () => void;
    subscribeProgress(cb: (position: number, duration: number) => void): () => void;
    now(): number;
}

/** 仅暴露推荐引擎用到的插件能力 */
export interface PluginPort {
    platform: string;
    supportedMethods: ReadonlySet<string>;
    methods: {
        getTopLists(): Promise<readonly PlaylistGroup[]>;
        getTopListDetail(item: PlaylistItemBase, page: number): Promise<{
            musicList?: MusicItem[];
        } | null>;
        getRecommendPlaylistTags(): Promise<{
            pinned?: { id: string; title?: string }[];
            data?: { data?: { id: string; title?: string }[] }[];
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
