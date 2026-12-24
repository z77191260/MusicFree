/**
 * 正在播放路由：渲染统一全屏播放页（与首页发现流同一个组件）
 * 首键为返回；首页实例（HomePlayerScreen）首键为抽屉菜单
 */
import { PlayerScreen } from './components/PlayerScreen';

/** 首页实例：首键打开抽屉、首次启动以推荐流起播、三点菜单带「换一批 / 音乐库」 */
export function HomePlayerScreen() {
    return <PlayerScreen home />;
}

export { PlayerScreen };

export default function MusicDetailScreen() {
    return <PlayerScreen />;
}
