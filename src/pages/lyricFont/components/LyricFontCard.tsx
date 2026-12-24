import { memo } from 'react';
import { Pressable, StyleSheet, Text as RNText, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { usePressAnimation } from '@/components/hooks/usePressAnimation';
import { Icon } from '@/components/ui/Icon';
import { Spinner } from '@/components/ui/Spinner';
import { Text } from '@/components/ui/Text';
import {
    pressScale,
    radius,
    space,
    useColors,
} from '@/design';

import type { LyricFontDef } from '@/core/lyricFont';

/** 预览卡固定深底：与截图一致，不随主题变（要看清每种字体的笔画） */
const PREVIEW_BG = '#141B2D';
const PREVIEW_BORDER = 'rgba(255,255,255,0.08)';
const SAMPLE_COLORS = ['#EEF2FF', '#C7D2FE', '#93A7C8'] as const;
/** 卡片描边宽度：选中态加粗主色；两态同宽避免切换时内容位移 */
const CARD_BORDER = 2;

interface LyricFontCardProps {
    font: LyricFontDef;
    installed: boolean;
    active: boolean;
    busy: boolean;
    onPress: () => void;
    onLongPress?: () => void;
    statusText: string;
    accessibilityLabel: string;
    accessibilityHint?: string;
    longPressHint?: string;
}

/** 字体列表卡：左预览（三行样句）、右名称 + 状态，未安装带锁，最右 chevron / 加载圈 */
export const LyricFontCard = memo(function LyricFontCardBase({
    font,
    installed,
    active,
    busy,
    onPress,
    onLongPress,
    statusText,
    accessibilityLabel,
    accessibilityHint,
    longPressHint,
}: LyricFontCardProps) {
    const colors = useColors();
    const { animatedStyle, onPressIn, onPressOut } = usePressAnimation(
        pressScale.subtle,
        busy,
    );
    const isCjk = /[\u3400-\u9fff]/.test(font.sample[0]);
    return (
        <Pressable
            onPress={busy ? undefined : onPress}
            onLongPress={busy ? undefined : onLongPress}
            onPressIn={busy ? undefined : onPressIn}
            onPressOut={busy ? undefined : onPressOut}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel}
            accessibilityHint={longPressHint ?? accessibilityHint}
            accessibilityState={{ selected: active, busy, disabled: busy }}
        >
            <Animated.View
                style={[
                    styles.card,
                    {
                        backgroundColor: colors.surface,
                        borderColor: active ? colors.primary : colors.border,
                    },
                    animatedStyle,
                ]}
            >
                <View style={styles.preview}>
                    {font.sample.map((line, i) => (
                        <RNText
                            key={i}
                            allowFontScaling={false}
                            numberOfLines={1}
                            style={[
                                styles.sampleLine,
                                isCjk
                                    ? styles.sampleLineCjk
                                    : styles.sampleLineLatin,
                                {
                                    color: SAMPLE_COLORS[i],
                                    fontFamily: installed
                                        ? font.id
                                        : undefined,
                                },
                            ]}
                        >
                            {line}
                        </RNText>
                    ))}
                </View>
                <View style={styles.meta}>
                    <View style={styles.nameRow}>
                        <Text
                            size="lg"
                            weight="bold"
                            numberOfLines={1}
                            style={styles.name}
                        >
                            {font.name}
                        </Text>
                        {!installed ? (
                            <Icon
                                name="lock-keyhole"
                                size="sm"
                                color="warning"
                            />
                        ) : null}
                    </View>
                    <Text
                        size="sm"
                        color={active ? 'primary' : 'textSecondary'}
                        numberOfLines={1}
                    >
                        {statusText}
                    </Text>
                </View>
                {busy ? (
                    <Spinner size="sm" color="primary" />
                ) : (
                    <Icon
                        name="chevron-right"
                        size="sm"
                        color="textSecondary"
                    />
                )}
            </Animated.View>
        </Pressable>
    );
});

const styles = StyleSheet.create({
    card: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        padding: space.md,
        borderRadius: radius.lg,
        borderWidth: CARD_BORDER,
    },
    preview: {
        width: 104,
        height: 84,
        borderRadius: radius.md,
        backgroundColor: PREVIEW_BG,
        borderWidth: 1,
        borderColor: PREVIEW_BORDER,
        paddingHorizontal: space.sm,
        paddingVertical: space.xs,
        justifyContent: 'center',
        alignItems: 'center',
        gap: 2,
    },
    sampleLine: {
        textAlign: 'center',
        lineHeight: 16,
    },
    sampleLineCjk: {
        fontSize: 9.5,
    },
    sampleLineLatin: {
        fontSize: 10.5,
    },
    meta: {
        flex: 1,
        minWidth: 0,
        gap: space.xs,
    },
    nameRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.xs,
    },
    name: {
        flexShrink: 1,
    },
});
