/**
 * 沉浸式氛围底：同一张封面按「完整显示 + 四周镜像外扩」铺满全屏，再整体重模糊
 *
 * 为什么不是一张 cover 放大图：cover 铺满会把方图裁成屏幕中段，放大倍率与前景
 * contain 封面不同，封面上下边缘两侧的颜色根本对不上，接缝就是一条直线。
 * 这里前景与底图共用同一套 contain 矩形（见 coverGeometry）：中段按原位置显示，
 * 上/下（或左/右）留白用镜像翻转的同一张图补齐，整屏连续后再模糊——接缝处
 * 两侧本来就是同一行像素，模糊后自然融为一体。
 *
 * 模糊半径直接烘进图片（expo-image blurRadius，静态、双端一致）；所有图块先叠在
 * 同一层里、最后整体按 artOpacity 半透压到近黑底上。图块之间不重叠、边界对齐整像素：
 * 模糊图边缘本身带半透明羽化，留 1px 重叠会叠出一条贯穿全屏的亮线（竖屏横向、横屏竖向都有）。
 */
import { LinearGradient } from 'expo-linear-gradient';
import { memo, useCallback, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Image } from '@/components/ui/Image';
import { coverBackdrop, useColors } from '@/design';
import { colord } from '@/utils/color';

import { containCoverRect, coverAspectRatioFromEvent } from './coverGeometry';

import type { ImageLoadEventData } from 'expo-image';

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

/** 沉浸式背景：封面完整居中 + 四周镜像铺满 → 重模糊 →（可选）竖直 scrim */
export const Backdrop = memo(function BackdropBase({
    artwork,
    veil = true,
}: BackdropProps) {
    const window = useWindowDimensions();
    const insets = useSafeAreaInsets();
    // 所有播放页都按 Screen edges={[]}（上下不缩、左右恒避开刘海）挂载：
    // 底图铺的是内容页宽（窗口扣掉左右安全区）与整窗高，与前景封面同一坐标系
    const width = Math.max(0, window.width - insets.left - insets.right);
    const height = window.height;
    // 插件给的封面不保证是字符串（#746）：不是非空字符串就不铺，免得图片组件遇到怪对象抛错
    const uri =
        typeof artwork === 'string' && artwork.trim() ? artwork : undefined;
    // 记住「哪张图量到的比例」：换歌先按正方起步，图加载完再校正，不沿用上一张的
    const [natural, setNatural] = useState<{
        uri: string;
        ratio: number;
    } | null>(null);
    const ratio = natural && uri === natural.uri ? natural.ratio : 1;
    const onLoad = useCallback(
        (event: ImageLoadEventData) => {
            const measured = coverAspectRatioFromEvent(event);
            if (uri && measured) {
                setNatural(prev =>
                    prev && prev.uri === uri && prev.ratio === measured
                        ? prev
                        : { uri, ratio: measured },
                );
            }
        },
        [uri],
    );

    // 外接矩形取整到整像素：图块边界与物理像素对齐，相邻块不重叠时也不会漏出亚像素缝
    const rawBox =
        uri != null
            ? containCoverRect(width, height, ratio)
            : { x: 0, y: 0, width: 0, height: 0 };
    const boxX = Math.round(rawBox.x);
    const boxY = Math.round(rawBox.y);
    const boxW = Math.max(0, Math.round(rawBox.width));
    const boxH = Math.max(0, Math.round(rawBox.height));
    const box = { x: boxX, y: boxY, width: boxW, height: boxH };
    const topGap = boxY;
    const bottomGap = Math.max(0, Math.round(height) - boxY - boxH);
    const leftGap = boxX;
    const rightGap = Math.max(0, Math.round(width) - boxX - boxW);
    // 浮点误差下也可能算出 0.x，别为这点宽度铺图块
    const hasBox = uri != null && box.width > 0 && box.height > 0;

    return (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
            {hasBox ? (
                <View
                    style={[
                        StyleSheet.absoluteFill,
                        { opacity: coverBackdrop.artOpacity },
                    ]}
                >
                    {/* 上留白：镜像裁片，底边贴住封面顶行（翻转后原图顶行在底边） */}
                    {topGap > 0.5 ? (
                        <View
                            style={[
                                styles.clip,
                                {
                                    left: box.x,
                                    top: 0,
                                    width: box.width,
                                    height: topGap,
                                },
                            ]}
                        >
                            <Image
                                source={uri}
                                style={[
                                    styles.tile,
                                    {
                                        left: 0,
                                        top: topGap - box.height,
                                        width: box.width,
                                        height: box.height,
                                        transform: [{ scaleY: -1 }],
                                    },
                                ]}
                                contentFit="cover"
                                blurRadius={BACKDROP_BLUR}
                                transition={0}
                            />
                        </View>
                    ) : null}
                    {/* 下留白：镜像裁片，顶边贴住封面底行（翻转后原图底行在顶边） */}
                    {bottomGap > 0.5 ? (
                        <View
                            style={[
                                styles.clip,
                                {
                                    left: box.x,
                                    top: box.y + box.height,
                                    width: box.width,
                                    height: bottomGap,
                                },
                            ]}
                        >
                            <Image
                                source={uri}
                                style={[
                                    styles.tile,
                                    {
                                        left: 0,
                                        top: 0,
                                        width: box.width,
                                        height: box.height,
                                        transform: [{ scaleY: -1 }],
                                    },
                                ]}
                                contentFit="cover"
                                blurRadius={BACKDROP_BLUR}
                                transition={0}
                            />
                        </View>
                    ) : null}
                    {/* 左留白（超窄长图才会出现）：镜像裁片，右缘贴住封面左列 */}
                    {leftGap > 0.5 ? (
                        <View
                            style={[
                                styles.clip,
                                {
                                    left: 0,
                                    top: box.y,
                                    width: leftGap,
                                    height: box.height,
                                },
                            ]}
                        >
                            <Image
                                source={uri}
                                style={[
                                    styles.tile,
                                    {
                                        left: leftGap - box.width,
                                        top: 0,
                                        width: box.width,
                                        height: box.height,
                                        transform: [{ scaleX: -1 }],
                                    },
                                ]}
                                contentFit="cover"
                                blurRadius={BACKDROP_BLUR}
                                transition={0}
                            />
                        </View>
                    ) : null}
                    {/* 右留白：镜像裁片，左缘贴住封面右列（翻转后原图右列在左缘） */}
                    {rightGap > 0.5 ? (
                        <View
                            style={[
                                styles.clip,
                                {
                                    left: box.x + box.width,
                                    top: box.y,
                                    width: rightGap,
                                    height: box.height,
                                },
                            ]}
                        >
                            <Image
                                source={uri}
                                style={[
                                    styles.tile,
                                    {
                                        left: 0,
                                        top: 0,
                                        width: box.width,
                                        height: box.height,
                                        transform: [{ scaleX: -1 }],
                                    },
                                ]}
                                contentFit="cover"
                                blurRadius={BACKDROP_BLUR}
                                transition={0}
                            />
                        </View>
                    ) : null}
                    {/* 中心：与前景封面同一矩形、同一比例 */}
                    <Image
                        source={uri}
                        style={[
                            styles.tile,
                            {
                                left: box.x,
                                top: box.y,
                                width: box.width,
                                height: box.height,
                            },
                        ]}
                        contentFit="cover"
                        blurRadius={BACKDROP_BLUR}
                        transition={0}
                        onLoad={onLoad}
                    />
                </View>
            ) : null}
            {veil ? <BackdropVeil /> : null}
        </View>
    );
});

const styles = StyleSheet.create({
    clip: {
        position: 'absolute',
        overflow: 'hidden',
    },
    tile: {
        position: 'absolute',
    },
});
