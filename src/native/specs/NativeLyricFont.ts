import { TurboModuleRegistry, type TurboModule } from 'react-native';

/**
 * 歌词字体原生桥（Android-only）：把下载 / 本地导入的字体文件落盘并用 ReactFontManager
 * 注册成 app 内可用的 fontFamily；app 重启后由 restoreFonts 重新注册
 * 字体族 id 只允许 [A-Za-z0-9._-]（最长 64）；文件落在应用私有目录 files/lyric-fonts/<id>.ttf
 */
export interface Spec extends TurboModule {
    /** 扫描字体目录并注册全部字体；返回「换行分隔」的已注册族 id（空串 = 无） */
    restoreFonts(): Promise<string>;
    /** 下载字体并注册；失败以 E_DOWNLOAD / E_FONT / E_INVALID_FAMILY 拒绝 */
    installFont(family: string, url: string): Promise<void>;
    /** 复制本地字体文件（file:// 或 content://）并注册；失败以 E_IMPORT / E_FONT 拒绝 */
    importFont(family: string, uri: string): Promise<void>;
    /** 删除已安装字体文件（幂等）；内存里已注册的 Typeface 缓存留到进程退出 */
    uninstallFont(family: string): Promise<void>;
}

// Android-only：用 get（iOS 无此模块，getEnforcing 在 import 期即抛）
export default TurboModuleRegistry.get<Spec>('NativeLyricFont');
