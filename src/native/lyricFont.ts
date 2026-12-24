/**
 * 歌词字体原生桥适配层：包裹裸 codegen spec（`./specs/NativeLyricFont`）
 * 纯桥、无副作用；正式代码经 core/lyricFont 用，禁直接 import `./specs`
 * Android-only：非 Android 读回空表、写入拒绝；Android 缺模块（注册 / 打包错误）调用时抛错暴露
 */
import { Platform } from 'react-native';

import Native from './specs/NativeLyricFont';

const supported = Platform.OS === 'android';

function requireNative(): NonNullable<typeof Native> {
    if (!Native) {
        throw new Error(
            'NativeLyricFont 未注册：Android 期望存在此 TurboModule',
        );
    }
    return Native;
}

export const lyricFontNative = {
    supported,
    /** 已注册的字体族 id 列表；原生返回换行分隔串，这里拆成数组 */
    restoreFonts: async (): Promise<string[]> => {
        if (!supported) {
            return [];
        }
        const raw = await requireNative().restoreFonts();
        return raw
            .split('\n')
            .map(id => id.trim())
            .filter(id => id.length > 0);
    },
    installFont: (family: string, url: string): Promise<void> =>
        supported
            ? requireNative().installFont(family, url)
            : Promise.reject(new Error('歌词字体仅支持 Android')),
    importFont: (family: string, uri: string): Promise<void> =>
        supported
            ? requireNative().importFont(family, uri)
            : Promise.reject(new Error('歌词字体仅支持 Android')),
    uninstallFont: (family: string): Promise<void> =>
        supported
            ? requireNative().uninstallFont(family)
            : Promise.resolve(),
};
