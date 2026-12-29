import { type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { layout, space } from '@/design';

interface HomeTemplateFrameProps {
    children: ReactNode;
    /** 横屏左栏：外层 HomeWide 已给过外距，这里不再重复加 */
    flush?: boolean;
}

/** 首页新模板的公共外框：限宽居中 + 版块间距；竖屏自带屏幕外距，横屏左栏由调用方 flush */
export function HomeTemplateFrame({
    children,
    flush = false,
}: HomeTemplateFrameProps) {
    return (
        <View style={[styles.frame, flush ? null : styles.gutter]}>
            {children}
        </View>
    );
}

const styles = StyleSheet.create({
    frame: {
        width: '100%',
        maxWidth: layout.listContentMaxWidth,
        alignSelf: 'center',
        gap: space.md,
    },
    gutter: {
        paddingHorizontal: layout.screenGutter,
    },
});
