import { MediaCover } from '@/components/ui/MediaCover';
import { radius } from '@/design';

import type { IconName } from '@/components/ui/icons.generated';
/** 首页通栏卡左侧封面位边长（dp）：80 = 原 40 的两倍宽，封面按正方形等比放大 */
export const ENTRY_COVER_SIZE = 80;

interface EntryCoverProps {
    /** 封面 uri（取自对应歌单第一首 / 正在播放曲）；空或加载失败回退语义图标 */
    source?: string;
    fallbackIcon: IconName;
}

/** 首页通栏入口封面位：圆角方形专辑图，缺图时回退到原语义图标 */
export function EntryCover({ source, fallbackIcon }: EntryCoverProps) {
    return (
        <MediaCover
            source={source}
            fallbackIcon={fallbackIcon}
            size={ENTRY_COVER_SIZE}
            radius={radius.lg}
        />
    );
}
