import { useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { MediaCover } from '@/components/ui/MediaCover';
import { Text } from '@/components/ui/Text';
import {
    buildSmartListItems,
    type SmartListCategory,
} from '@/core/smartLists';
import { borderWidth, opacity, radius, space, useColors } from '@/design';
import {
    useCustomSmartLists,
    useSmartListSettings,
    useSmartListSources,
} from '@/hooks/useSmartLists';
import { useT } from '@/i18n';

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

const COVER_COUNT = 4;
const SMALL_COLLAGE = 96;
const WIDE_COLLAGE = 56;
const FULL_COLLAGE = 80;

interface SmartFolderCardProps {
    category: SmartListCategory;
    size: HomeCardSize;
    width: number;
    onPress(): void;
    onLongPress(): void;
}

/**
 * 自动分类拆分出来的独立文件夹卡：2×2 封面拼图 + 分类名 + 曲数
 * 与「自定义首页」其他卡同一套尺寸（小格竖排 / 宽格横排 / 通栏横排），
 * 实际展示与编辑态渲染同一个组件，保证所见即所得
 */
export function SmartFolderCard({
    category,
    size,
    width,
    onPress,
    onLongPress,
}: SmartFolderCardProps) {
    const t = useT();
    const colors = useColors();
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
    const label = t(`smartLists.${category}`);
    const subtitle = items.length
        ? t('media.songCount', { count: items.length })
        : t('smartLists.empty');
    const icon = CATEGORY_ICONS[category];
    const collageSize =
        size === 'small'
            ? SMALL_COLLAGE
            : size === 'wide'
              ? WIDE_COLLAGE
              : FULL_COLLAGE;
    const cellSize = Math.floor((collageSize - 6) / 2);

    return (
        <Pressable
            onPress={onPress}
            onLongPress={onLongPress}
            accessibilityRole="button"
            accessibilityLabel={`${label} · ${subtitle}`}
            style={({ pressed }) => [
                styles.card,
                size === 'small'
                    ? styles.smallCard
                    : size === 'wide'
                      ? styles.wideCard
                      : styles.fullCard,
                {
                    width,
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    opacity: pressed ? opacity.pressed : 1,
                },
            ]}
        >
            <View
                style={[
                    styles.collage,
                    {
                        width: collageSize,
                        height: collageSize,
                        backgroundColor: colors.surfaceVariant,
                    },
                ]}
            >
                {items.length > 0 ? (
                    items.slice(0, COVER_COUNT).map((item, index) => (
                        <MediaCover
                            key={`${item.platform}:${item.id}:${index}`}
                            source={item.artwork}
                            fallbackIcon={icon}
                            size={cellSize}
                            radius={radius.sm}
                        />
                    ))
                ) : (
                    <Icon name={icon} size="lg" color="textSecondary" />
                )}
            </View>
            <View style={size === 'small' ? styles.smallText : styles.text}>
                <Text
                    size={size === 'full' ? 'md' : 'sm'}
                    weight="medium"
                    numberOfLines={1}
                >
                    {label}
                </Text>
                <Text size="xs" color="textSecondary" numberOfLines={1}>
                    {subtitle}
                </Text>
            </View>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    card: {
        borderRadius: radius.md,
        borderWidth: borderWidth.hairline,
    },
    fullCard: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        height: 96,
        paddingLeft: space.sm,
        paddingRight: space.md,
    },
    wideCard: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        height: 72,
        paddingLeft: space.sm,
        paddingRight: space.md,
    },
    smallCard: {
        alignItems: 'center',
        gap: space.sm,
        padding: space.sm,
    },
    collage: {
        borderRadius: radius.sm,
        overflow: 'hidden',
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 2,
    },
    smallText: {
        alignSelf: 'stretch',
        gap: space.xs,
    },
    text: {
        flex: 1,
        gap: space.xs,
    },
});
