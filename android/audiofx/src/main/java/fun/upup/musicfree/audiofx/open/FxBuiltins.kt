package `fun`.upup.musicfree.audiofx.open

import org.json.JSONArray
import org.json.JSONObject

/**
 * 开源内置音效包清单与算法展开。
 *
 * 设计参考 Equalizer APO 的滤波器编排、ViPER4Android 的低音/清晰度/交叉馈送思路、
 * JamesDSP 的混响与声场处理，但全部用本模块内的开源 DSP 实现（RBJ biquad / M-S / BS2B /
 * Schroeder 混响 / 分区 FFT 卷积），不依赖任何带签名校验的闭源库。
 *
 * nameKey / labelKey 与 App 的 i18n 与图标表一一对应，界面无需改动即可显示中文名与图标。
 */
internal object FxBuiltins {
    const val BUILTINS_JSON: String = """
{
  "chainVersion": 1,
  "builtins": [
    {"id":"bassBoost","nameKey":"bassBoost","maxGainDb":6,"peakGainDb":4,"knobs":[
      {"id":"intensity","labelKey":"intensity","min":0,"max":1,"default":0.5,"step":0}]},
    {"id":"vocalBoost","nameKey":"vocalBoost","maxGainDb":4,"peakGainDb":3,"knobs":[
      {"id":"intensity","labelKey":"intensity","min":0,"max":1,"default":0.5,"step":0}]},
    {"id":"clarity","nameKey":"clarity","maxGainDb":4,"peakGainDb":3,"knobs":[
      {"id":"intensity","labelKey":"intensity","min":0,"max":1,"default":0.5,"step":0}]},
    {"id":"wideStereo","nameKey":"wideStereo","maxGainDb":2,"peakGainDb":2,"knobs":[
      {"id":"width","labelKey":"width","min":0,"max":1,"default":0.5,"step":0}]},
    {"id":"crossfeed","nameKey":"crossfeed","maxGainDb":0,"peakGainDb":0,"knobs":[
      {"id":"width","labelKey":"width","min":0,"max":1,"default":0.45,"step":0}]},
    {"id":"nightMode","nameKey":"nightMode","maxGainDb":4,"peakGainDb":2,"knobs":[
      {"id":"intensity","labelKey":"intensity","min":0,"max":1,"default":0.5,"step":0}]},
    {"id":"concert","nameKey":"concert","maxGainDb":3,"peakGainDb":3,"knobs":[
      {"id":"space","labelKey":"space","min":0,"max":1,"default":0.5,"step":0},
      {"id":"echo","labelKey":"echo","min":0,"max":1,"default":0.4,"step":0}]},
    {"id":"studio","nameKey":"studio","maxGainDb":3,"peakGainDb":2,"knobs":[
      {"id":"space","labelKey":"space","min":0,"max":1,"default":0.4,"step":0}]},
    {"id":"ktv","nameKey":"ktv","maxGainDb":4,"peakGainDb":4,"knobs":[
      {"id":"intensity","labelKey":"intensity","min":0,"max":1,"default":0.5,"step":0},
      {"id":"echo","labelKey":"echo","min":0,"max":1,"default":0.45,"step":0}]},
    {"id":"hall","nameKey":"hall","maxGainDb":3,"peakGainDb":3,"knobs":[
      {"id":"space","labelKey":"space","min":0,"max":1,"default":0.6,"step":0},
      {"id":"echo","labelKey":"echo","min":0,"max":1,"default":0.45,"step":0}]},
    {"id":"surround","nameKey":"surround","maxGainDb":2,"peakGainDb":3,"knobs":[
      {"id":"width","labelKey":"width","min":0,"max":1,"default":0.5,"step":0},
      {"id":"space","labelKey":"space","min":0,"max":1,"default":0.45,"step":0}]}
  ]
}
""".trimIndent()

    /** 内置音效旋钮的默认值，链里未给出的旋钮用默认值填充 */
    fun defaultKnobs(id: String): Map<String, Float> {
        val arr = try {
            JSONObject(BUILTINS_JSON).getJSONArray("builtins")
        } catch (_: Throwable) {
            return emptyMap()
        }
        for (i in 0 until arr.length()) {
            val obj = arr.getJSONObject(i)
            if (obj.optString("id") == id) {
                val knobs = obj.optJSONArray("knobs") ?: JSONArray()
                val out = HashMap<String, Float>()
                for (k in 0 until knobs.length()) {
                    val item = knobs.getJSONObject(k)
                    out[item.getString("id")] = item.optDouble("default", 0.5).toFloat()
                }
                return out
            }
        }
        return emptyMap()
    }

    fun knobRange(id: String, knob: String): Pair<Float, Float> {
        val arr = try {
            JSONObject(BUILTINS_JSON).getJSONArray("builtins")
        } catch (_: Throwable) {
            return 0f to 1f
        }
        for (i in 0 until arr.length()) {
            val obj = arr.getJSONObject(i)
            if (obj.optString("id") == id) {
                val knobs = obj.optJSONArray("knobs") ?: JSONArray()
                for (k in 0 until knobs.length()) {
                    val item = knobs.getJSONObject(k)
                    if (item.optString("id") == knob) {
                        return item.optDouble("min", 0.0).toFloat() to item.optDouble("max", 1.0).toFloat()
                    }
                }
            }
        }
        return 0f to 1f
    }

    private fun band(filter: String, freq: Float, q: Float, gain: Float, rate: Int) =
        EqBandState(filter, freq, q, gain, rate)

    /** 把一个内置音效展开成基础 DSP 节点子链；knobs 缺失时用默认值 */
    fun expand(id: String, rawKnobs: Map<String, Float>, rate: Int): List<FxNode> {
        val k = defaultKnobs(id) + rawKnobs
        fun kn(name: String): Float = clamp(k[name] ?: 0.5f, 0f, 1f)

        return when (id) {
            // 自然低音：低频搁架 + 超低峰，配合轻压缩避免轰头
            "bassBoost" -> {
                val t = kn("intensity")
                listOf(
                    EqNode(listOf(
                        band("lowshelf", 90f, 0.9f, 1.5f + 6.5f * t, rate),
                        band("peaking", 48f, 1.1f, 1f + 4f * t, rate),
                        band("peaking", 240f, 1.2f, -0.5f - 1.5f * t, rate),
                    )),
                    CompressorNode(rate, -12f, 2.5f, 6f, 5f, 120f, 0f),
                )
            }
            // 人声凸显：清掉 250Hz 浑浊，抬 2-4kHz 可懂度
            "vocalBoost" -> {
                val t = kn("intensity")
                listOf(
                    EqNode(listOf(
                        band("peaking", 250f, 1.2f, -1f - 2f * t, rate),
                        band("peaking", 2200f, 1.4f, 1f + 3.5f * t, rate),
                        band("peaking", 3800f, 1.6f, 0.5f + 2.5f * t, rate),
                        band("highshelf", 9000f, 0.7f, 0.5f + 1.5f * t, rate),
                    )),
                )
            }
            // 清晰度：高频细节与空气感
            "clarity" -> {
                val t = kn("intensity")
                listOf(
                    EqNode(listOf(
                        band("peaking", 300f, 1.0f, -0.5f - 1.5f * t, rate),
                        band("peaking", 3500f, 1.3f, 1.5f + 3f * t, rate),
                        band("highshelf", 8500f, 0.8f, 1f + 3f * t, rate),
                    )),
                )
            }
            // 宽立体声：M/S 展宽并轻微补偿中心感
            "wideStereo" -> {
                val w = kn("width")
                listOf(
                    StereoNode(1f + w),
                    CrossfeedNode(rate, 900f, 2f + 2f * w),
                )
            }
            // 交叉馈送：耳机长时间聆听更自然（BS2B 思路）
            "crossfeed" -> {
                val w = kn("width")
                listOf(CrossfeedNode(rate, 600f + 400f * w, 1f + 11f * w))
            }
            // 夜听模式：动态压缩 + 响度补偿 + 限幅，低音量下细节仍清晰
            "nightMode" -> {
                val t = kn("intensity")
                listOf(
                    EqNode(listOf(
                        band("lowshelf", 80f, 0.8f, 1.5f + 2f * t, rate),
                        band("peaking", 3000f, 1.2f, 1f + 2f * t, rate),
                    )),
                    CompressorNode(rate, -28f + 10f * t, 2.5f + 3f * t, 8f, 8f, 180f, 2f + 3f * t),
                    LimiterNode(rate, -2f, 100f),
                )
            }
            // 演唱会：大空间混响 + 声场展宽
            "concert" -> {
                val s = kn("space")
                val e = kn("echo")
                listOf(
                    StereoNode(1.25f + 0.45f * s),
                    ReverbNode(rate, 0.6f + 0.35f * s, 0.35f, 0.9f,
                        0.12f + 0.25f * e, 0.85f, 15f + 30f * e),
                    LimiterNode(rate, -1.5f, 100f),
                )
            }
            // 录音室：近距离小房间，干净、少残响
            "studio" -> {
                val s = kn("space")
                listOf(
                    EqNode(listOf(band("peaking", 3200f, 1.2f, 1.5f, rate))),
                    ReverbNode(rate, 0.15f + 0.3f * s, 0.6f, 0.7f,
                        0.05f + 0.12f * s, 0.95f, 5f + 10f * s),
                )
            }
            // KTV：人声前置 + 舞台回响 + 压缩限幅，唱起来不破音
            "ktv" -> {
                val t = kn("intensity")
                val e = kn("echo")
                listOf(
                    EqNode(listOf(
                        band("peaking", 250f, 1.2f, -2f, rate),
                        band("peaking", 2400f, 1.4f, 1.5f + 3f * t, rate),
                        band("highshelf", 8000f, 0.8f, 1f + 2f * t, rate),
                    )),
                    ReverbNode(rate, 0.4f + 0.3f * e, 0.45f, 0.8f,
                        0.08f + 0.22f * e, 0.9f, 12f + 20f * e),
                    CompressorNode(rate, -16f, 3f, 6f, 8f, 150f, 1.5f),
                    LimiterNode(rate, -1f, 80f),
                )
            }
            // 音乐厅：长混响 + 宽声场
            "hall" -> {
                val s = kn("space")
                val e = kn("echo")
                listOf(
                    StereoNode(1.25f + 0.35f * s),
                    ReverbNode(rate, 0.72f + 0.25f * s, 0.22f, 1f,
                        0.18f + 0.28f * e, 0.8f, 25f + 35f * e),
                    LimiterNode(rate, -1.5f, 100f),
                )
            }
            // 环绕：M/S 展宽 + 交叉馈送 + 轻度空间感
            "surround" -> {
                val w = kn("width")
                val s = kn("space")
                listOf(
                    StereoNode(1.35f + 0.55f * w),
                    CrossfeedNode(rate, 800f, 4f + 3f * w),
                    ReverbNode(rate, 0.35f + 0.35f * s, 0.45f, 1f,
                        0.08f + 0.16f * s, 0.92f, 10f + 20f * s),
                )
            }
            else -> emptyList()
        }
    }
}
