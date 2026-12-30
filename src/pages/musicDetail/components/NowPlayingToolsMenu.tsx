/**
 * 播放页的工具入口：顶栏右侧「收藏 + 更多」（短窗口分栏形态用）与底部 Dock / 宽屏的「更多」键
 *
 * 「更多」打开的是合并后的播放页菜单（见 widgets/overlays/NowPlayingMenuPanel）：
 * 原动作表与单曲「更多」子页面已合到一张表，收藏 / 评论 / 下载等与封面按键重复的项不再列出；
 * 这里只负责打开面板，并把首页实例专属的 extraItems（换一批）递进去
 */
import { memo } from 'react';
import { StyleSheet, View } from 'react-native';

import { showToast } from '@/components/overlay';
import { IconButton } from '@/components/ui/IconButton';
import { useCurrentMusic } from '@/core/player';
import { playlist, useIsFavorite } from '@/core/playlist';
import { space } from '@/design';
import { useT } from '@/i18n';
import { showNowPlayingMenuPanel } from '@/widgets/overlays/NowPlayingMenuPanel';

import { PLAYER_TOOLS_MENU_WIDTH } from '../lib/layout';

import type { ActionSheetItem } from '@/widgets/overlays/ActionSheetPanel';

/** currentMusic 为空时的占位 ref：查无 → false（hook 需无条件调用） */
const NO_REF = { platform: '', id: '' };

/**
 * 顶栏右侧那两键恒定，元素提到模块级共用：渲染里不造新 element，
 * NowPlayingNav 的 memo 才生效（分栏形态用这一个）
 */
export const NOW_PLAYING_TOOLS_MENU = <NowPlayingToolsMenuElement />;

function NowPlayingToolsMenuElement() {
    return <NowPlayingToolsMenu />;
}

/** 分栏形态顶栏右侧：收藏 + 更多 */
export const NowPlayingToolsMenu = memo(function NowPlayingToolsMenuBase() {
    const t = useT();
    const currentMusic = useCurrentMusic();
    const isFavorited = useIsFavorite(currentMusic ?? NO_REF);
    const toggleFavorite = () => {
        if (!currentMusic) {
            return;
        }
        playlist
            .toggleFavorite(currentMusic)
            .catch(() =>
                showToast(t('feedback.operationFailed'), { type: 'error' }),
            );
    };
    return (
        <View style={styles.row}>
            {/* checked 才有 toggle 语义：读屏据此报「已选中」，与竖屏工具行口径一致 */}
            <IconButton
                icon={isFavorited ? 'heart-filled' : 'heart'}
                tone={isFavorited ? 'coverAccent' : 'coverText'}
                checked={isFavorited}
                accessibilityLabel={t('musicDetail.tools.favorite')}
                onPress={toggleFavorite}
            />
            {/* 不加 edgeAlign：顶栏容器已按贴边图标收过内距，两处补偿会叠成 8dp 越界 */}
            <IconButton
                icon="ellipsis-vertical"
                tone="coverText"
                accessibilityLabel={t('common.more')}
                onPress={() => showNowPlayingMenuPanel({})}
            />
        </View>
    );
});

/** 统一播放页「更多」：单键打开合并后的播放页菜单；extraItems 可把首页的「换一批」排在最前 */
export function NowPlayingMoreButton({
    extraItems,
    size = 'md',
}: {
    extraItems?: readonly ActionSheetItem[];
    size?: 'md' | 'lg';
}) {
    const t = useT();
    return (
        <IconButton
            icon="ellipsis-vertical"
            size={size}
            tone="coverText"
            accessibilityLabel={t('common.more')}
            onPress={() =>
                showNowPlayingMenuPanel(extraItems ? { extraItems } : {})
            }
        />
    );
}

const styles = StyleSheet.create({
    // 外宽钉死在 lib/layout 的 PLAYER_TOOLS_MENU_WIDTH：顶栏拿那个数算首部占位，
    // 靠注释约定会漂（再加一个键就静默失配），故直接写成宽度
    row: {
        width: PLAYER_TOOLS_MENU_WIDTH,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'flex-end',
        gap: space.xs,
    },
});
