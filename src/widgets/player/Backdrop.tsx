/**
 * 沉浸式氛围底：同一张封面整屏铺满后重模糊，再半透压到近黑底上
 *
 * 只铺一张整屏图（contentFit=cover），不再拼接「中心 + 四周镜像留白」的多块图：
 * 分块模糊后各块边缘接不齐——留 1px 重叠会在接缝叠出贯穿全屏的亮线，不留重叠又露出
 * 两边色调不一致的竖带 / 横带。整屏一张图没有任何内部接缝，竖屏、横屏都是连续的一片。
 *
 * 模糊半径直接烘进图片（expo-image blurRadius，静态、双端一致）；整层按 artOpacity 半透压底。
 */
import { LinearGradient } from 'expo-linear-gradient';
import { memo } from 'react';
import { StyleSheet, View } from 'react-native';

import { Image } from '@/components/ui/Image';
import { coverBackdrop, useColors } from '@/design';
import { colord } from '@/utils/color';

// 封面高斯模糊半径：直接烘进图片（静态、随屏转场、双端一致）
const BACKDROP_BLUR = 32;
// 合成参数与主题派生共用一组（见 design 的 coverBackdrop）：那边要按同一组数
// 算出「这一页实际的底色」才能派生出在它上面够看的强调色
const VEIL_LOCATIONS = coverBackdrop.scrimLocations;

interface BackdropProps {
    /** 当前曲封面 uri，作模糊氛围底 */
    artwork?: string;
    /** 是否叠竖直 scrim（默认叠；翻页版要在前景封面之上统一叠一层，故传 false） */
    veil?: boolean;
}

/** 竖直 scrim：压住上下边缘、保证沉浸文字对比度；调用方决定叠在哪些层之上 */
export const BackdropVeil = memo(function BackdropVeilBase() {
    const colors = useColors();
    const veil = colors.coverVeil;
    const [top, upper, middle, bottom]: readonly [
        number,
        number,
        number,
        number,
    ] = coverBackdrop.scrimAlphas;
    const veilColors = [
        colord(veil).alpha(top).toRgbString(),
        colord(veil).alpha(upper).toRgbString(),
        colord(veil).alpha(middle).toRgbString(),
        colord(veil).alpha(bottom).toRgbString(),
    ] as const;
    return (
        <LinearGradient
            colors={veilColors}
            locations={VEIL_LOCATIONS}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
        />
    );
});

/** 沉浸式背景：整屏模糊封面（可选）竖直 scrim */
export const Backdrop = memo(function BackdropBase({
    artwork,
    veil = true,
}: BackdropProps) {
    // 插件给的封面不保证是字符串（#746）：不是非空字符串就不铺，免得图片组件遇到怪对象抛错
    const uri =
        typeof artwork === 'string' && artwork.trim() ? artwork : undefined;

    return (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
            {uri != null ? (
                <Image
                    source={uri}
                    style={[
                        StyleSheet.absoluteFill,
                        { opacity: coverBackdrop.artOpacity },
                    ]}
                    contentFit="cover"
                    blurRadius={BACKDROP_BLUR}
                    transition={0}
                />
            ) : null}
            {veil ? <BackdropVeil /> : null}
        </View>
    );
});
