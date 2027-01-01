import { Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { MediaCover } from '@/components/ui/MediaCover';
import { Text } from '@/components/ui/Text';
import { borderWidth, opacity, radius, space, useColors } from '@/design';

import { ENTRY_COVER_SIZE } from './EntryCover';

import type { HomeCardSize } from '../lib/homeCards';
import type { IconName } from '@/components/ui/icons.generated';

/** 宽格 / 通栏横排的封面边长（dp） */
const WIDE_COVER_SIZE = 56;

/** 竖排尺寸（迷你 / 小格）：封面撑满整宽，文字条贴底只占 1/5 */
function isVerticalSize(size: HomeCardSize): boolean {
    return size === 'mini' || size === 'small';
}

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
 * 自定义首页的文件夹卡：一张封面 + 标题（四档尺寸），保证所见即所得
 *
 * 竖排（迷你 / 小格）：卡片内留一圈间隙（space.sm），封面为带圆角的 1:1 方图，
 * 下方标题条高度 = 封面边长 / 4，即封面占内容区 4/5、文字占 1/5，只放标题一行；
 * 横排（宽格 / 通栏）：左侧方形封面 + 右侧标题 / 副题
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

    if (isVerticalSize(size)) {
        const padding = space.md;
        const coverSize = Math.max(
            0,
            width - padding * 2 - borderWidth.hairline * 2,
        );
        // 封面 1:1，标题条取封面高的 1/4 → 封面 4/5、文字 1/5
        const stripHeight = Math.max(24, Math.round(coverSize / 4));
        return (
            <Pressable
                onPress={onPress}
                onLongPress={onLongPress}
                accessibilityRole="button"
                accessibilityLabel={a11yLabel}
                style={({ pressed }) => [
                    styles.card,
                    styles.verticalCard,
                    {
                        width,
                        padding,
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
                <View style={[styles.titleStrip, { height: stripHeight }]}>
                    <Text
                        size={size === 'mini' ? 'xs' : 'sm'}
                        weight="medium"
                        numberOfLines={1}
                    >
                        {title}
                    </Text>
                </View>
            </Pressable>
        );
    }

    const coverSize = size === 'full' ? ENTRY_COVER_SIZE : WIDE_COVER_SIZE;
    return (
        <Pressable
            onPress={onPress}
            onLongPress={onLongPress}
            accessibilityRole="button"
            accessibilityLabel={a11yLabel}
            style={({ pressed }) => [
                styles.card,
                size === 'wide' ? styles.wideCard : styles.fullCard,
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
                        numberOfLines={size === 'wide' ? 1 : 2}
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
    verticalCard: {
        alignItems: 'center',
    },
    titleStrip: {
        width: '100%',
        alignItems: 'center',
        justifyContent: 'center',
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
    text: {
        flex: 1,
        gap: space.xs,
    },
});
