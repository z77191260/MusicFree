import { Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { MediaCover } from '@/components/ui/MediaCover';
import { Text } from '@/components/ui/Text';
import { borderWidth, opacity, radius, space, useColors } from '@/design';

import { ENTRY_COVER_SIZE } from './EntryCover';

import type { HomeCardSize } from '../lib/homeCards';
import type { IconName } from '@/components/ui/icons.generated';

/** 宽格封面边长（dp）：比通栏 80 小一档，留出两行文字 */
const WIDE_COVER_SIZE = 56;
/** 小格封面边长（dp）：竖卡里留足标题空间 */
const SMALL_COVER_SIZE = 64;

interface CustomCoverCardProps {
    size: HomeCardSize;
    width: number;
    cover?: string;
    fallbackIcon: IconName;
    title: string;
    subtitle?: string;
    a11yLabel: string;
    onPress(): void;
    onLongPress(): void;
}

/**
 * 自定义首页的带封面卡片：通栏 / 宽格 / 小格三档都有图片
 * 通栏复用原通栏卡的封面尺寸与高度（与首页其他通栏卡对齐）；
 * 宽格横排封面 + 标题；小格竖排方形封面 + 标题
 */
export function CustomCoverCard({
    size,
    width,
    cover,
    fallbackIcon,
    title,
    subtitle,
    a11yLabel,
    onPress,
    onLongPress,
}: CustomCoverCardProps) {
    const colors = useColors();
    const coverSize =
        size === 'full'
            ? ENTRY_COVER_SIZE
            : size === 'wide'
              ? WIDE_COVER_SIZE
              : SMALL_COVER_SIZE;
    return (
        <Pressable
            onPress={onPress}
            onLongPress={onLongPress}
            accessibilityRole="button"
            accessibilityLabel={a11yLabel}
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
            <MediaCover
                source={cover}
                fallbackIcon={fallbackIcon}
                size={coverSize}
                radius={radius.lg}
            />
            <View style={styles.text}>
                <Text
                    size={size === 'full' ? 'md' : 'sm'}
                    weight="medium"
                    numberOfLines={1}
                >
                    {title}
                </Text>
                {subtitle ? (
                    <Text
                        size="xs"
                        color="textSecondary"
                        numberOfLines={size === 'small' ? 1 : 2}
                    >
                        {subtitle}
                    </Text>
                ) : null}
            </View>
            {size === 'full' ? (
                <Icon name="chevron-right" size="sm" color="textSecondary" />
            ) : null}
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
    text: {
        flex: 1,
        gap: space.xs,
    },
});
