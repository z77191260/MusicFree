/**
 * 歌词字体目录
 *
 * 每项给预览样句（中文 / 拉丁字体各自用看得出的文字）、在线下载地址（多镜像按序回退）
 * 与许可证说明；安装状态 / 当前选中由 core/lyricFont 的 store 持有
 * 字体均为开源字体（SIL Open Font License 1.1），按需下载，不预置进安装包
 */
export const SYSTEM_FONT_ID = 'system';

/** 与原生文件名校验同一族约束：字体族 id 直接用做文件名 */
const FONT_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

export function isValidLyricFontId(id: unknown): id is string {
    return (
        typeof id === 'string' && FONT_ID_PATTERN.test(id) && !id.includes('..')
    );
}

export interface LyricFontDef {
    readonly id: string;
    /** 展示名（字体专名，各语言共用） */
    readonly name: string;
    /** 预览卡三行样句 */
    readonly sample: readonly [string, string, string];
    /** 在线下载地址（按序尝试）；内置系统字体为空 */
    readonly urls?: readonly string[];
    /** 字体许可证（页脚说明用） */
    readonly license?: string;
}

const CJK_SAMPLE = [
    '星海之间，听见你的歌',
    '让每一句歌词都闪耀',
    '星屿音乐',
] as const;

const LATIN_SAMPLE = [
    'My music, my way',
    'Connect music, listen freely',
    'Let every lyric shine',
] as const;

/** 本地导入字体未知脚本时的默认样句（中文三行） */
export const DEFAULT_LYRIC_FONT_SAMPLE = CJK_SAMPLE;

/** 同一份字体文件的多个下载源：主 CDN 不通时顺序回退 */
function mirrors(path: string): readonly string[] {
    return [
        `https://cdn.jsdelivr.net/gh/google/fonts@main/${path}`,
        `https://fastly.jsdelivr.net/gh/google/fonts@main/${path}`,
        `https://raw.githubusercontent.com/google/fonts/main/${path}`,
    ];
}

export const LYRIC_FONT_CATALOG: readonly LyricFontDef[] = [
    {
        id: SYSTEM_FONT_ID,
        name: '系统默认',
        sample: CJK_SAMPLE,
    },
    {
        id: 'zcool-xiaowei',
        name: '站酷小薇体',
        sample: CJK_SAMPLE,
        urls: mirrors('ofl/zcoolxiaowei/ZCOOLXiaoWei-Regular.ttf'),
        license: 'SIL OFL 1.1',
    },
    {
        id: 'pacifico',
        name: 'Pacifico',
        sample: LATIN_SAMPLE,
        urls: mirrors('ofl/pacifico/Pacifico-Regular.ttf'),
        license: 'SIL OFL 1.1',
    },
    {
        id: 'caveat',
        name: 'Caveat',
        sample: LATIN_SAMPLE,
        urls: mirrors('ofl/caveat/Caveat%5Bwght%5D.ttf'),
        license: 'SIL OFL 1.1',
    },
    {
        id: 'mashanzheng',
        name: '马善政毛笔楷书',
        sample: CJK_SAMPLE,
        urls: mirrors('ofl/mashanzheng/MaShanZheng-Regular.ttf'),
        license: 'SIL OFL 1.1',
    },
    {
        id: 'zcool-kuaile',
        name: '站酷快乐体',
        sample: CJK_SAMPLE,
        urls: mirrors('ofl/zcoolkuaile/ZCOOLKuaiLe-Regular.ttf'),
        license: 'SIL OFL 1.1',
    },
    {
        id: 'longcang',
        name: '龙藏体',
        sample: CJK_SAMPLE,
        urls: mirrors('ofl/longcang/LongCang-Regular.ttf'),
        license: 'SIL OFL 1.1',
    },
];

export function lyricFontDef(id: string): LyricFontDef | undefined {
    return LYRIC_FONT_CATALOG.find(font => font.id === id);
}
