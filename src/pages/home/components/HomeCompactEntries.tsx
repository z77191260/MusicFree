import { CompactEntryTiles } from './CompactEntryTiles';
import { HomeQuickEntries } from './HomeQuickEntries';
import { HomeSmartLists } from './HomeSmartLists';
import { HomeTemplateFrame } from './HomeTemplateFrame';

/**
 * 紧凑模板：三张通栏大卡压成一排小卡，类型入口收成一排图标格
 * 首页头部高度大约减半，歌单列表首屏多露出 2~3 行
 */
export function HomeCompactEntries({ flush = false }: { flush?: boolean }) {
    return (
        <HomeTemplateFrame flush={flush}>
            <HomeQuickEntries />
            <CompactEntryTiles />
            <HomeSmartLists />
        </HomeTemplateFrame>
    );
}
