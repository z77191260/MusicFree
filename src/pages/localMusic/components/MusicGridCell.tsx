import { Pressable, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { usePressAnimation } from '@/components/hooks/usePressAnimation';
import { IconButton } from '@/components/ui/IconButton';
import { MediaCover } from '@/components/ui/MediaCover';
import { Text } from '@/components/ui/Text';
import { useIsCurrentMusic } from '@/core/player';
import { borderWidth, radius, space, useColors } from '@/design';
import { useT } from '@/i18n';
import { isLocalPlatform } from '@/utils/media';
import { firstNonBlank } from '@/utils/text';
import { useLocalMusicCover } from '@/widgets/hooks/useLocalMusicCover';

import type { MusicItem } from '@/types';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

interface MusicGridCellProps {
    item: MusicItem;
    onPress: (item: MusicItem) => void;
    onMore: (item: MusicItem) => void;
}

/** 本地「全部」封面网格的一格：大方形封面 + 歌名 + 歌手，当前播放高亮，右上角更多 */
export function MusicGridCell({
    item,
    onPress,
    onMore,
}: MusicGridCellProps) {
    const t = useT();
    const colors = useColors();
    const isCurrent = useIsCurrentMusic(item);
    const { animatedStyle, onPressIn, onPressOut } = usePressAnimation(0.96);
    const localCover = useLocalMusicCover(
        isLocalPlatform(item.platform)
            ? { platform: item.platform, id: item.id }
            : undefined,
    );
    const title = firstNonBlank(item.title) ?? t('media.unknownTitle');
    const artist = firstNonBlank(item.artist) ?? t('media.unknownArtist');

    return (
        <AnimatedPressable
            onPress={() => onPress(item)}
            onPressIn={onPressIn}
            onPressOut={onPressOut}
            accessibilityRole="button"
            accessibilityLabel={`${title}，${artist}`}
            style={[styles.cell, animatedStyle]}
        >
            <View
                style={[
                    styles.coverWrap,
                    {
                        borderColor: isCurrent ? colors.primary : 'transparent',
                        borderWidth: isCurrent ? borderWidth.hairline * 2 : 0,
                    },
                ]}
            >
                <MediaCover
                    source={localCover || item.artwork}
                    fallbackIcon="disc-3"
                />
                <View style={styles.more}>
                    <IconButton
                        icon="ellipsis-vertical"
                        compact
                        accessibilityLabel={t('musicRow.a11y.more', {
                            title,
                        })}
                        onPress={() => onMore(item)}
                    />
                </View>
            </View>
            <Text
                size="md"
                weight={isCurrent ? 'bold' : 'medium'}
                numberOfLines={2}
                style={styles.title}
            >
                {title}
            </Text>
            <Text size="sm" color="textSecondary" numberOfLines={1}>
                {artist}
            </Text>
        </AnimatedPressable>
    );
}

const styles = StyleSheet.create({
    cell: {
        flex: 1,
        paddingHorizontal: space.sm,
        paddingBottom: space.lg,
        gap: space.xs,
    },
    coverWrap: {
        borderRadius: radius.md,
        overflow: 'hidden',
    },
    more: {
        position: 'absolute',
        top: space.xs,
        right: space.xs,
    },
    // 标题固定两行高度：网格要求 item 等高，避免一行/两行混排的测量抖动
    title: {
        minHeight: 40,
    },
});
