/**
 * 推荐队列滑动窗口宿主：挂在导航容器外常驻，
 * 无论当前停留在哪个页面（推荐页 / 播放页 / 列表页），猜你喜欢队列临近末尾都会自动补歌并保持 10 首
 */
import { useQueueAutoExtend } from '@/pages/musicDetail/hooks/useQueueAutoExtend';

export function RecommendQueueHost() {
    useQueueAutoExtend(true);
    return null;
}
