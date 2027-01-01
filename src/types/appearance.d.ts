/**
 * 首页模板：只改首页入口区与推荐卡片的排布，歌单列表与竖屏基准结构不变
 * classic=现状（三张通栏卡 + 类型入口网格）；compact=入口收成一排小卡；discover=每日推荐大卡 + 双列卡片；
 * custom=自定义入口布局（长按卡片编辑顺序 / 尺寸 / 显隐）
 */
export type HomeTemplate = 'classic' | 'compact' | 'discover' | 'custom';
