package `fun`.upup.musicfree.audio

/**
 * 耳机 / 蓝牙媒体按键映射（由 JS 经 AudioEngine.setHeadsetKeyConfig 下发）：
 * - respondToMediaKeys=false：吞掉全部媒体键（不播放 / 暂停 / 切歌）
 * - 四个槽位 click / doubleClick / tripleClick / longPress 各取一个动作名；
 *   "default" 表示该槽沿用系统默认（单击播放暂停、双击下一首、三击上一首、长按无动作）；
 *   四槽全为 "default" 时原生完全不拦截，直接交回系统处理
 */
internal class HeadsetKeys {
    @Volatile
    var respondToMediaKeys: Boolean = true
        private set

    @Volatile
    private var actions: Map<String, String> = DEFAULT_ACTIONS

    /** 按 JS 下发的 "click|doubleClick|tripleClick|longPress" 更新；缺项 / 未知动作回落 "default" */
    fun update(respond: Boolean, actionsJson: String) {
        respondToMediaKeys = respond
        val parts = actionsJson.split('|')
        val next = HashMap<String, String>(SLOTS.size)
        for ((index, slot) in SLOTS.withIndex()) {
            val raw = parts.getOrNull(index)?.trim()
            next[slot] = if (raw != null && raw in KNOWN_ACTIONS) raw else ACTION_DEFAULT
        }
        actions = next
    }

    /** 四槽全为 "default"（原生不拦截，交系统默认） */
    fun allDefault(): Boolean = SLOTS.all { actions[it] == ACTION_DEFAULT }

    /** 槽位的实际动作：显式动作原样返回；"default" 按槽位映射到默认动作 */
    fun effectiveAction(slot: String): String {
        val explicit = actions[slot] ?: ACTION_DEFAULT
        if (explicit != ACTION_DEFAULT) return explicit
        return DEFAULT_BY_SLOT[slot] ?: ACTION_NONE
    }

    companion object {
        const val ACTION_DEFAULT = "default"
        const val ACTION_TOGGLE_PLAY = "togglePlay"
        const val ACTION_PLAY = "play"
        const val ACTION_PAUSE = "pause"
        const val ACTION_NEXT = "next"
        const val ACTION_PREV = "prev"
        const val ACTION_STOP = "stop"
        const val ACTION_NONE = "none"

        const val SLOT_CLICK = "click"
        const val SLOT_DOUBLE = "doubleClick"
        const val SLOT_TRIPLE = "tripleClick"
        const val SLOT_LONG_PRESS = "longPress"

        val SLOTS: List<String> = listOf(SLOT_CLICK, SLOT_DOUBLE, SLOT_TRIPLE, SLOT_LONG_PRESS)

        private val DEFAULT_BY_SLOT: Map<String, String> = mapOf(
            SLOT_CLICK to ACTION_TOGGLE_PLAY,
            SLOT_DOUBLE to ACTION_NEXT,
            SLOT_TRIPLE to ACTION_PREV,
            SLOT_LONG_PRESS to ACTION_NONE,
        )

        private val DEFAULT_ACTIONS: Map<String, String> = SLOTS.associateWith { ACTION_DEFAULT }

        private val KNOWN_ACTIONS: Set<String> = setOf(
            ACTION_DEFAULT,
            ACTION_TOGGLE_PLAY,
            ACTION_PLAY,
            ACTION_PAUSE,
            ACTION_NEXT,
            ACTION_PREV,
            ACTION_STOP,
            ACTION_NONE,
        )
    }
}
