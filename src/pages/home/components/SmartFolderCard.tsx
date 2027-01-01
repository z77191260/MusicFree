import { useMemo } from 'react';

import { buildSmartListItems, type SmartListCategory } from '@/core/smartLists';
import {
    useCustomSmartLists,
    useSmartListSettings,
    useSmartListSources,
} from '@/hooks/useSmartLists';
import { useT } from '@/i18n';
import { firstNonBlank } from '@/utils/text';

import { CustomCoverCard } from './CustomCoverCard';

import type { HomeCardSize } from '../lib/homeCards';
import type { IconName } from '@/components/ui/icons.generated';

const CATEGORY_ICONS: Record<SmartListCategory, IconName> = {
    recentAdded: 'plus',
    mostPlayed: 'flame',
    topRated: 'star',
    lowRated: 'heart-off',
    longTracks: 'timer',
    recentPlayed: 'history',
    bookmarks: 'bookmark',
    cue: 'disc-3',
};

interface SmartFolderCardProps {
    category: SmartListCategory;
    size: HomeCardSize;
    width: number;
    onPress(): void;
    onLongPress(): void;
}

/**
 * 自动分类拆分出来的独立文件夹卡：只取该分类里第一首有封面的歌显示一张图 + 分类名
 * 与自定义首页其他卡共用同一个 CustomCoverCard（四档尺寸、图片 4/5 + 文字 1/5）
 */
export function SmartFolderCard({
    category,
    size,
    width,
    onPress,
    onLongPress,
}: SmartFolderCardProps) {
    const t = useT();
    const settings = useSmartListSettings();
    const rules = useCustomSmartLists();
    const sources = useSmartListSources();

    const items = useMemo(
        () =>
            buildSmartListItems(
                category,
                sources,
                rules,
                settings,
                Date.now(),
            ),
        [category, sources, rules, settings],
    );
    // 单张封面：取分类内第一首真有封面的歌（首条可能缺图，不能直接拿 items[0]）
    const cover = useMemo(
        () =>
            items.find(item => firstNonBlank(item.artwork))?.artwork ?? undefined,
        [items],
    );
    const label = t(`smartLists.${category}`);
    const subtitle = items.length
        ? t('media.songCount', { count: items.length })
        : t('smartLists.empty');

    return (
        <CustomCoverCard
            size={size}
            width={width}
            cover={cover}
            fallbackIcon={CATEGORY_ICONS[category]}
            title={label}
            subtitle={subtitle}
            a11yLabel={`${label} · ${subtitle}`}
            onPress={onPress}
            onLongPress={onLongPress}
        />
    );
}
