package com.margelo.nitro.yopose

import android.content.Context
import android.graphics.Bitmap
import android.os.SystemClock
import com.google.mediapipe.framework.image.BitmapImageBuilder
import com.google.mediapipe.framework.image.MPImage
import com.google.mediapipe.tasks.core.BaseOptions
import com.google.mediapipe.tasks.core.Delegate
import com.google.mediapipe.tasks.vision.core.RunningMode
import com.google.mediapipe.tasks.vision.poselandmarker.PoseLandmarker
import com.margelo.nitro.NitroModules
import com.margelo.nitro.camera.HybridFrameSpec
import com.margelo.nitro.camera.public.NativeFrame
import java.io.IOException
import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * VisionCamera v5 frame-processor plugin (a Nitro HybridObject whose method takes a
 * `Frame`) wrapping MediaPipe Pose Landmarker Lite.
 *
 * APIs used, by source:
 * - Plugin pattern, `frame as? NativeFrame`, `NativeFrame.image` (an `ImageProxy`):
 *   https://visioncamera.margelo.com/docs/native-frame-processor-plugins
 *   (and `public/NativeFrame.kt` in react-native-vision-camera 5.2.5)
 * - `PoseLandmarker.createFromOptions`, `PoseLandmarkerOptions` (`RunningMode.VIDEO`,
 *   `setNumPoses`, confidence setters), `detectForVideo(image, timestampMs)` (synchronous,
 *   monotonically increasing timestamps, ARGB_8888 bitmaps), `BitmapImageBuilder`,
 *   `NormalizedLandmark.visibility()`:
 *   https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker?tab=Android
 *   and PoseLandmarker.java / BaseOptions.java (`setModelAssetBuffer` takes a direct
 *   ByteBuffer, `setDelegate(Delegate.CPU)`) in MediaPipe v1.0.0.
 * - `ImageProxy.toBitmap()`, `ImageInfo.getRotationDegrees()` (clockwise degrees that
 *   make the image upright), `ImageInfo.getTimestamp()` (ns): CameraX camera-core.
 *
 * Privacy: the frame is converted to one temporary bitmap for MediaPipe, which is
 * recycled right after inference. No frame, image or pixel is stored or sent
 * anywhere; only the numbers in the returned array leave this class.
 */
class HybridPoseLandmarkerPlugin : HybridPoseLandmarkerPluginSpec() {
  private val lock = Any()
  /** One landmarker for the lifetime of this object, created on first use. */
  private var landmarker: PoseLandmarker? = null
  /** Why the landmarker could not be created (kept so a missing model is not searched for on every frame). */
  private var loadFailure: RawStatus? = null
  /** When a failed load may be tried again (elapsed realtime). */
  private var retryLoadAtMs = 0L
  /** A frame is being processed; frames arriving meanwhile are dropped. */
  private var inFlight = false
  /** `close()` came while a frame was in flight; close once it finishes. */
  private var closeRequested = false
  /** MediaPipe VIDEO mode needs strictly increasing timestamps. */
  private var lastMediaPipeTimestampMs = -1L

  override fun prepare(): DoubleArray =
    synchronized(lock) {
      val failure = loadLocked()
      if (failure != null) PoseRawResult.header(failure) else PoseRawResult.header(RawStatus.READY)
    }

  override fun close() {
    synchronized(lock) {
      if (inFlight) closeRequested = true else closeLocked()
    }
  }

  override fun dispose() {
    close()
  }

  override fun detect(frame: HybridFrameSpec): DoubleArray {
    val current: PoseLandmarker =
      synchronized(lock) {
        if (inFlight) return PoseRawResult.header(RawStatus.BUSY)
        val failure = loadLocked()
        if (failure != null) return PoseRawResult.header(failure)
        val ready = landmarker ?: return PoseRawResult.header(RawStatus.LANDMARKER_UNAVAILABLE)
        inFlight = true
        ready
      }
    try {
      return run(current, frame)
    } finally {
      synchronized(lock) {
        inFlight = false
        if (closeRequested) closeLocked()
      }
    }
  }

  private fun run(landmarker: PoseLandmarker, frame: HybridFrameSpec): DoubleArray {
    val wallClockMs = System.currentTimeMillis().toDouble()
    val image = (frame as? NativeFrame)?.image ?: return PoseRawResult.header(RawStatus.UNSUPPORTED_FRAME)
    val bitmap: Bitmap =
      try {
        image.toBitmap()
      } catch (e: Throwable) {
        return PoseRawResult.header(RawStatus.UNSUPPORTED_FRAME)
      }
    val header =
      RawHeader(
        timestampMs = wallClockMs,
        width = bitmap.width.toDouble(),
        height = bitmap.height.toDouble(),
        rotationCw = normalizeDegrees(image.imageInfo.rotationDegrees).toDouble(),
        // CameraX ImageAnalysis buffers are never mirrored.
        mirrored = false,
      )
    var mpImage: MPImage? = null
    try {
      mpImage = BitmapImageBuilder(bitmap).build()
      val timestampMs = nextMediaPipeTimestamp(image.imageInfo.timestamp / 1_000_000L)
      val started = SystemClock.elapsedRealtimeNanos()
      val result =
        try {
          landmarker.detectForVideo(mpImage, timestampMs)
        } catch (e: Throwable) {
          return PoseRawResult.header(RawStatus.INFERENCE_FAILED, header)
        }
      val timed = header.copy(inferenceMs = (SystemClock.elapsedRealtimeNanos() - started) / 1_000_000.0)
      val pose = result.landmarks().firstOrNull()
      if (pose == null || pose.size != PoseRawResult.LANDMARK_COUNT) {
        return PoseRawResult.header(RawStatus.NO_POSE, timed)
      }
      val raw = DoubleArray(PoseRawResult.POSE_LENGTH)
      PoseRawResult.header(RawStatus.POSE, timed).copyInto(raw)
      var at = PoseRawResult.HEADER_LENGTH
      for (landmark in pose) {
        raw[at++] = landmark.x().toDouble()
        raw[at++] = landmark.y().toDouble()
        raw[at++] = landmark.z().toDouble()
        raw[at++] = landmark.visibility().orElse(0f).toDouble()
      }
      return raw
    } finally {
      mpImage?.close()
      bitmap.recycle()
    }
  }

  /** Creates the landmarker if needed. Call with `lock` held. Returns null when ready. */
  private fun loadLocked(): RawStatus? {
    if (landmarker != null) return null
    // A failure is remembered for a moment only: loading can fail once under memory pressure,
    // and must not switch pose counting off until the app is restarted.
    val now = SystemClock.elapsedRealtime()
    loadFailure?.let { if (now < retryLoadAtMs) return it }
    retryLoadAtMs = now + LOAD_RETRY_MS
    // Not cached: the React context may simply not be ready yet.
    val context: Context = NitroModules.applicationContext ?: return RawStatus.LANDMARKER_UNAVAILABLE
    val model =
      try {
        readModel(context)
      } catch (e: IOException) {
        loadFailure = RawStatus.MODEL_MISSING
        return RawStatus.MODEL_MISSING
      }
    return try {
      val options =
        PoseLandmarker.PoseLandmarkerOptions
          .builder()
          .setBaseOptions(
            BaseOptions
              .builder()
              .setModelAssetBuffer(model)
              .setDelegate(Delegate.CPU)
              .build(),
          ).setRunningMode(RunningMode.VIDEO)
          .setNumPoses(1)
          .setMinPoseDetectionConfidence(0.5f)
          .setMinPosePresenceConfidence(0.5f)
          .setMinTrackingConfidence(0.5f)
          .setOutputSegmentationMasks(false)
          .build()
      landmarker = PoseLandmarker.createFromOptions(context, options)
      loadFailure = null
      lastMediaPipeTimestampMs = -1L
      null
    } catch (e: Throwable) {
      loadFailure = RawStatus.LANDMARKER_UNAVAILABLE
      RawStatus.LANDMARKER_UNAVAILABLE
    }
  }

  private fun closeLocked() {
    landmarker?.close()
    landmarker = null
    loadFailure = null
    closeRequested = false
    lastMediaPipeTimestampMs = -1L
  }

  /** The frame's capture time in ms, forced strictly above the previous one. */
  private fun nextMediaPipeTimestamp(fromFrameMs: Long): Long =
    synchronized(lock) {
      val next = maxOf(fromFrameMs, lastMediaPipeTimestampMs + 1)
      lastMediaPipeTimestampMs = next
      next
    }

  companion object {
    private const val LOAD_RETRY_MS = 2_000L

    /** Written into the app's assets by the config plugin (app.plugin.js). */
    private const val MODEL_ASSET = "pose_landmarker_lite.task"

    /**
     * Reads the model into a direct buffer (MediaPipe's requirement), so it loads the
     * same whether or not the build compressed the asset.
     */
    @Throws(IOException::class)
    private fun readModel(context: Context): ByteBuffer {
      val bytes = context.assets.open(MODEL_ASSET).use { it.readBytes() }
      return ByteBuffer.allocateDirect(bytes.size).order(ByteOrder.nativeOrder()).apply {
        put(bytes)
        rewind()
      }
    }

    private fun normalizeDegrees(degrees: Int): Int = ((degrees % 360) + 360) % 360
  }
}
