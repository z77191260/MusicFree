/**
 * 首页（音乐库）· 横屏宽屏两栏（平板横屏 / 车机横屏）
 *
 * 参考主流音乐 App 的大屏排版（Apple Music / QQ 音乐 HD / 网易云 HD 车机版）：
 * - 左栏：三张通栏入口卡（每日推荐 / 猜你喜欢 / 最近播放）竖排 + 类型入口 2×2 网格，
 *   窄高窗口里可纵向滚动
 * - 右栏：歌单区（Tabs + 新建 / 菜单 + 歌单列表），由调用方作为 children 传入，吃满余宽
 * 竖屏结构一行不改：本组件只由 HomeScreen 在 isWideHomeLayout 为真时挂载
 */
import { type ReactNode } from 'react';
import {
    ScrollView,
    StyleSheet,
    useWindowDimensions,
    View,
} from 'react-native';

import { space } from '@/design';

import { HOME_WIDE_TILE_GAP, homeWideMetricsFor } from '../lib/wideHome';

import { DailyRecommendEntryCard } from './DailyRecommendEntryCard';
import { EntryTile } from './EntryTile';
import { GuessYouLikeEntryCard } from './GuessYouLikeEntryCard';
import { HistoryEntryCard } from './HistoryEntryCard';
import { HomeCompactEntries } from './HomeCompactEntries';
import { HomeCustomEntries } from './HomeCustomEntries';
import { HomeDiscoverEntries } from './HomeDiscoverEntries';
import { useHomeEntryItems } from './HomeEntries';
import { HomeSmartLists } from './HomeSmartLists';

import type { HomeTemplate } from '@/types';

interface HomeWideProps {
    /** 右栏：歌单区（PlaylistTabs + 歌单列表），整块由调用方组装 */
    children: ReactNode;
    /** 首页模板：决定左栏入口区的排布（经典 = 现状） */
    template: HomeTemplate;
}

export function HomeWide({ children, template }: HomeWideProps) {
    const { width } = useWindowDimensions();
    const metrics = homeWideMetricsFor(width);
    const items = useHomeEntryItems();
    return (
        <View
            style={[
                styles.columns,
                {
                    paddingHorizontal: metrics.outerGutter,
                    gap: metrics.columnGap,
                },
            ]}
        >
            <ScrollView
                style={[styles.lead, { width: metrics.leadWidth }]}
                contentContainerStyle={styles.leadContent}
                showsVerticalScrollIndicator={false}
            >
                {template === 'custom' ? (
                    <HomeCustomEntries
                        flush
                        availableWidth={metrics.leadWidth - space.md * 2}
                    />
                ) : template === 'compact' ? (
                    <HomeCompactEntries flush />
                ) : template === 'discover' ? (
                    <HomeDiscoverEntries flush />
                ) : (
                    <>
                        <View style={styles.featured}>
                            <DailyRecommendEntryCard />
                            <GuessYouLikeEntryCard />
                            <HistoryEntryCard />
                        </View>
                        <View style={styles.tiles}>
                            {items.map(item => (
                                <EntryTile
                                    key={item.key}
                                    item={item}
                                    width={metrics.tileWidth}
                                />
                            ))}
                        </View>
                        <HomeSmartLists />
                    </>
                )}
            </ScrollView>
            <View style={styles.playlists}>{children}</View>
        </View>
    );
}

const styles = StyleSheet.create({
    columns: {
        flex: 1,
        flexDirection: 'row',
    },
    /** 宽由 metrics.leadWidth 定，不参与横向伸缩（ScrollView 自带 flexShrink:1，要盖掉） */
    lead: {
        flexGrow: 0,
        flexShrink: 0,
    },
    leadContent: {
        paddingTop: space.md,
        paddingBottom: space.xl,
        gap: space.xl,
    },
    featured: {
        gap: space.md,
    },
    tiles: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: HOME_WIDE_TILE_GAP,
    },
    playlists: {
        flex: 1,
        minWidth: 0,
    },
});
