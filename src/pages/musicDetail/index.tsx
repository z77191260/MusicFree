/**
 * 正在播放路由：渲染统一全屏播放页（与首页发现流同一个组件）
 * 首键为返回；首页实例（HomePlayerScreen）首键为抽屉菜单
 */
import { PlayerScreen } from './components/PlayerScreen';

export { PlayerScreen as HomePlayerScreen };
export { PlayerScreen };

export default function MusicDetailScreen() {
    return <PlayerScreen />;
}
