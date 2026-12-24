package `fun`.upup.musicfree.lyricfont

import android.graphics.Typeface
import android.net.Uri
import android.os.Looper
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.common.assets.ReactFontManager
import com.facebook.react.module.annotations.ReactModule
import `fun`.upup.musicfree.specs.NativeLyricFontSpec
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.regex.Pattern

/**
 * 歌词字体 TurboModule：把在线下载 / 本地导入的字体文件落到 files/lyric-fonts/<id>.ttf，
 * 通过 ReactFontManager.addCustomFont 注册成 RN 可直接用的 fontFamily；重启后 restoreFonts 重新注册
 * 字体文件上限 32MB，只接受 TTF / OTF（校验文件头）；NativeLyricFontSpec 由 codegen 生成
 */
@ReactModule(name = NativeLyricFontModule.NAME)
class NativeLyricFontModule(private val reactContext: ReactApplicationContext) :
    NativeLyricFontSpec(reactContext) {

    private val executor = Executors.newSingleThreadExecutor()

    @Volatile
    private var destroyed = false

    private val fontDir: File
        get() = File(reactContext.filesDir, FONT_DIR_NAME)

    override fun invalidate() {
        destroyed = true
        executor.shutdown()
        super.invalidate()
    }

    override fun restoreFonts(promise: Promise) {
        runAsync(promise) {
            val dir = ensureDir()
            val ids = mutableListOf<String>()
            dir.listFiles()?.forEach { file ->
                if (file.isFile && file.name.endsWith(FONT_EXT)) {
                    val id = file.nameWithoutExtension
                    if (validFamily(id) && registerFont(id, file)) {
                        ids.add(id)
                    }
                }
            }
            ids.joinToString("\n")
        }
    }

    override fun installFont(family: String, url: String, promise: Promise) {
        if (!validFamily(family)) {
            promise.reject("E_INVALID_FAMILY", "invalid font family: $family")
            return
        }
        runAsync(promise) {
            installFromUrl(family, url)
            null
        }
    }

    override fun importFont(family: String, uri: String, promise: Promise) {
        if (!validFamily(family)) {
            promise.reject("E_INVALID_FAMILY", "invalid font family: $family")
            return
        }
        runAsync(promise) {
            importFromUri(family, uri)
            null
        }
    }

    override fun uninstallFont(family: String, promise: Promise) {
        if (!validFamily(family)) {
            promise.reject("E_INVALID_FAMILY", "invalid font family: $family")
            return
        }
        runAsync(promise) {
            val dir = ensureDir()
            File(dir, family + FONT_EXT).delete()
            File(dir, "$family.part").delete()
            null
        }
    }

    private fun runAsync(promise: Promise, task: () -> Any?) {
        if (destroyed) {
            promise.reject("E_DESTROYED", "lyric font module destroyed")
            return
        }
        try {
            executor.execute {
                try {
                    val result = task()
                    UiThreadUtil.runOnUiThread { promise.resolve(result) }
                } catch (e: FontFailure) {
                    UiThreadUtil.runOnUiThread { promise.reject(e.code, e.message, e.cause) }
                } catch (e: Exception) {
                    UiThreadUtil.runOnUiThread {
                        promise.reject("E_FONT", e.message ?: "lyric font error", e)
                    }
                }
            }
        } catch (e: RejectedExecutionException) {
            // 模块已销毁后仍有在途调用：明确失败，别把 Promise 永远悬着
            promise.reject("E_DESTROYED", "lyric font module destroyed")
        }
    }

    private fun ensureDir(): File {
        val dir = fontDir
        if (!dir.exists() && !dir.mkdirs() && !dir.exists()) {
            throw FontFailure("E_FONT", "cannot create font dir")
        }
        return dir
    }

    private fun validFamily(family: String): Boolean =
        FAMILY_PATTERN.matcher(family).matches() && !family.contains("..")

    /**
     * 解析字体文件并把 Typeface 写入 ReactFontManager 的进程级缓存
     * 解析（读盘）在调用线程做；写注册表切到主线程并等它完成，避免与 UI 线程取字体并发改 HashMap
     */
    private fun registerFont(family: String, file: File): Boolean {
        val typeface = try {
            Typeface.createFromFile(file)
        } catch (e: Exception) {
            return false
        }
        if (Looper.myLooper() == Looper.getMainLooper()) {
            return try {
                ReactFontManager.getInstance().addCustomFont(family, typeface)
                true
            } catch (e: Exception) {
                false
            }
        }
        val ok = AtomicBoolean(false)
        val latch = CountDownLatch(1)
        UiThreadUtil.runOnUiThread {
            try {
                ReactFontManager.getInstance().addCustomFont(family, typeface)
                ok.set(true)
            } catch (_: Exception) {
            } finally {
                latch.countDown()
            }
        }
        return try {
            latch.await(3, TimeUnit.SECONDS) && ok.get()
        } catch (e: InterruptedException) {
            Thread.currentThread().interrupt()
            false
        }
    }

    private fun installFromUrl(family: String, urlString: String) {
        val dir = ensureDir()
        val temp = File(dir, "$family.part")
        val conn = try {
            URL(urlString).openConnection() as HttpURLConnection
        } catch (e: Exception) {
            throw FontFailure("E_DOWNLOAD", e.message ?: "invalid font url", e)
        }
        try {
            conn.connectTimeout = CONNECT_TIMEOUT_MS
            conn.readTimeout = READ_TIMEOUT_MS
            conn.instanceFollowRedirects = true
            conn.setRequestProperty("User-Agent", "StarIsle-LyricFont/1.0")
            val status = conn.responseCode
            if (status !in 200..299) {
                throw FontFailure("E_DOWNLOAD", "font download failed: HTTP $status")
            }
            conn.inputStream.use { input -> copyLimited(input, temp) }
        } catch (e: FontFailure) {
            temp.delete()
            throw e
        } catch (e: Exception) {
            temp.delete()
            throw FontFailure("E_DOWNLOAD", e.message ?: "font download failed", e)
        } finally {
            conn.disconnect()
        }
        try {
            commitFont(family, temp, dir)
        } catch (e: Exception) {
            temp.delete()
            throw e
        }
    }

    private fun importFromUri(family: String, uriString: String) {
        val dir = ensureDir()
        val temp = File(dir, "$family.part")
        try {
            val uri = Uri.parse(uriString)
            val input: java.io.InputStream = when (uri.scheme?.lowercase()) {
                "content" -> reactContext.contentResolver.openInputStream(uri)
                "file" -> FileInputStream(File(uri.path ?: throw IOException("missing path")))
                else -> FileInputStream(File(uriString))
            } ?: throw IOException("cannot open font file")
            input.use { stream -> copyLimited(stream, temp) }
            commitFont(family, temp, dir)
        } catch (e: FontFailure) {
            temp.delete()
            throw e
        } catch (e: Exception) {
            temp.delete()
            throw FontFailure("E_IMPORT", e.message ?: "font import failed", e)
        }
    }

    private fun copyLimited(input: java.io.InputStream, target: File) {
        var total = 0L
        FileOutputStream(target).use { out ->
            val buffer = ByteArray(BUFFER_SIZE)
            while (true) {
                val count = input.read(buffer)
                if (count < 0) break
                total += count
                if (total > MAX_FONT_BYTES) {
                    throw FontFailure("E_FONT", "font file exceeds 32MB")
                }
                out.write(buffer, 0, count)
            }
        }
        if (total < 64) {
            throw FontFailure("E_FONT", "font file is empty")
        }
    }

    private fun commitFont(family: String, source: File, dir: File) {
        if (!isSupportedFont(source)) {
            throw FontFailure("E_FONT", "unsupported font format")
        }
        val target = File(dir, family + FONT_EXT)
        if (target.exists()) {
            target.delete()
        }
        if (!source.renameTo(target)) {
            source.copyTo(target, overwrite = true)
            source.delete()
        }
        if (!registerFont(family, target)) {
            target.delete()
            throw FontFailure("E_FONT", "font file cannot be loaded")
        }
    }

    /** 只接受 TrueType / OpenType（含 CFF 的 OTTO）；拒绝 woff、ttc 与伪装文件 */
    private fun isSupportedFont(file: File): Boolean {
        return try {
            val head = ByteArray(4)
            val read = FileInputStream(file).use { it.read(head) }
            if (read < 4) return false
            val b0 = head[0].toInt() and 0xFF
            val b1 = head[1].toInt() and 0xFF
            val b2 = head[2].toInt() and 0xFF
            val b3 = head[3].toInt() and 0xFF
            val trueType = b0 == 0x00 && b1 == 0x01 && b2 == 0x00 && b3 == 0x00
            val openTypeCff = b0 == 0x4F && b1 == 0x54 && b2 == 0x54 && b3 == 0x4F
            val appleTrueType = b0 == 0x74 && b1 == 0x72 && b2 == 0x75 && b3 == 0x65
            trueType || openTypeCff || appleTrueType
        } catch (e: Exception) {
            false
        }
    }

    private class FontFailure(
        val code: String,
        message: String,
        cause: Throwable? = null,
    ) : Exception(message, cause)

    companion object {
        const val NAME = "NativeLyricFont"
        private const val FONT_DIR_NAME = "lyric-fonts"
        private const val FONT_EXT = ".ttf"
        private const val MAX_FONT_BYTES = 32L * 1024 * 1024
        private const val BUFFER_SIZE = 64 * 1024
        private const val CONNECT_TIMEOUT_MS = 15000
        private const val READ_TIMEOUT_MS = 60000
        private val FAMILY_PATTERN = Pattern.compile("^[A-Za-z0-9._-]{1,64}$")
    }
}
