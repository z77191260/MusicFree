package `fun`.upup.musicfree.audio

import android.content.Context
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.WritableMap
import com.facebook.react.module.annotations.ReactModule
import `fun`.upup.musicfree.specs.NativeAudioOutputSpec

/**
 * 音频输出设备 TurboModule（Android-only）：读当前生效的输出设备，并在设备增减时推给 JS
 * 只做设备识别与通知（给 core/audioEffect 按设备自动切均衡用），不参与音频路由
 * 选择规则：USB > 蓝牙 > 有线 > 内置；同类多个时取 id 较大的（后连上的）
 * NativeAudioOutputSpec 由 codegen 生成，首次 build 后才存在
 */
@ReactModule(name = NativeAudioOutputModule.NAME)
class NativeAudioOutputModule(reactContext: ReactApplicationContext) :
    NativeAudioOutputSpec(reactContext) {

    private val audioManager: AudioManager?
        get() = reactApplicationContext.getSystemService(Context.AUDIO_SERVICE) as? AudioManager

    private var registered = false
    /** 上次推送的设备键：设备回调可能连着来几次，相同就不重复推 */
    private var lastKey = ""

    private val callback = object : AudioDeviceCallback() {
        override fun onAudioDevicesAdded(addedDevices: Array<out AudioDeviceInfo>) {
            emitCurrent()
        }

        override fun onAudioDevicesRemoved(removedDevices: Array<out AudioDeviceInfo>) {
            emitCurrent()
        }
    }

    override fun initialize() {
        super.initialize()
        val am = audioManager ?: return
        registered = true
        lastKey = keyOf(deviceMap())
        am.registerAudioDeviceCallback(callback, Handler(Looper.getMainLooper()))
    }

    override fun invalidate() {
        if (registered) {
            registered = false
            audioManager?.unregisterAudioDeviceCallback(callback)
        }
        super.invalidate()
    }

    override fun getOutputDevice(promise: Promise) {
        promise.resolve(deviceMap())
    }

    private fun emitCurrent() {
        if (!registered) return
        val map = deviceMap()
        val key = keyOf(map)
        if (key == lastKey) return
        lastKey = key
        emitOnOutputDeviceChange(map)
    }

    private fun keyOf(map: WritableMap): String =
        "${map.getString("kind")}|${map.getString("name")}|${map.getDouble("id")}"

    private fun deviceMap(): WritableMap {
        val map = Arguments.createMap()
        val device = audioManager?.let { currentDevice(it) }
        if (device == null) {
            map.putString("kind", "speaker")
            map.putString("name", "")
            map.putDouble("id", -1.0)
        } else {
            map.putString("kind", kindOf(device.type))
            map.putString("name", device.productName?.toString()?.trim().orEmpty())
            map.putDouble("id", device.id.toDouble())
        }
        // 系统输出采样率 / 缓冲帧数：给「音频输出」页展示用，取不到给 0
        val am = audioManager
        val rate = am?.getProperty(AudioManager.PROPERTY_OUTPUT_SAMPLE_RATE)?.toDoubleOrNull() ?: 0.0
        val frames = am?.getProperty(AudioManager.PROPERTY_OUTPUT_FRAMES_PER_BUFFER)?.toDoubleOrNull() ?: 0.0
        map.putDouble("sampleRateHz", rate)
        map.putDouble("framesPerBuffer", frames)
        return map
    }

    /** 当前生效的输出：按优先级挑，忽略通话听筒与线路 / 远程之类不承载本机音乐输出的类型 */
    private fun currentDevice(am: AudioManager): AudioDeviceInfo? {
        val devices = try {
            am.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
        } catch (_: RuntimeException) {
            return null
        }
        return devices
            .filter { rankOf(it.type) >= 0 }
            .sortedWith(compareBy({ rankOf(it.type) }, { -it.id }))
            .firstOrNull()
    }

    /** 越小越优先；-1 = 不参与选择 */
    private fun rankOf(type: Int): Int = when {
        type == AudioDeviceInfo.TYPE_USB_HEADSET || type == AudioDeviceInfo.TYPE_USB_DEVICE -> 0
        isBluetooth(type) -> 1
        type == AudioDeviceInfo.TYPE_WIRED_HEADSET || type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES -> 2
        type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> 3
        else -> -1
    }

    private fun isBluetooth(type: Int): Boolean {
        if (type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP || type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO) {
            return true
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            return type == AudioDeviceInfo.TYPE_BLE_HEADSET ||
                type == AudioDeviceInfo.TYPE_BLE_SPEAKER ||
                type == AudioDeviceInfo.TYPE_BLE_BROADCAST
        }
        return false
    }

    private fun kindOf(type: Int): String = when (rankOf(type)) {
        0 -> "usb"
        1 -> "bluetooth"
        2 -> "wired"
        3 -> "speaker"
        else -> "other"
    }

    companion object {
        const val NAME = "NativeAudioOutput"
    }
}
