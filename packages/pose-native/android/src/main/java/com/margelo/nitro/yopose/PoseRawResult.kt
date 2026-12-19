package com.margelo.nitro.yopose

/**
 * The raw result layout returned to JavaScript. Must match
 * src/core/raw-frame.ts exactly (header + 33 × [x, y, z, visibility]).
 */
enum class RawStatus(val code: Double) {
  POSE(0.0),
  NO_POSE(1.0),
  MODEL_MISSING(2.0),
  LANDMARKER_UNAVAILABLE(3.0),
  UNSUPPORTED_FRAME(4.0),
  INFERENCE_FAILED(5.0),
  BUSY(6.0),
  READY(7.0),
}

data class RawHeader(
  val timestampMs: Double = 0.0,
  val width: Double = 0.0,
  val height: Double = 0.0,
  val inferenceMs: Double = 0.0,
  /** Clockwise degrees (0, 90, 180, 270) that turn the analysed image upright. */
  val rotationCw: Double = 0.0,
  /** The analysed image is a horizontal mirror of the scene. */
  val mirrored: Boolean = false,
)

object PoseRawResult {
  const val FORMAT_VERSION = 1.0
  const val LANDMARK_COUNT = 33
  const val HEADER_LENGTH = 8
  const val VALUES_PER_LANDMARK = 4
  const val POSE_LENGTH = HEADER_LENGTH + LANDMARK_COUNT * VALUES_PER_LANDMARK

  fun header(status: RawStatus, header: RawHeader = RawHeader()): DoubleArray =
    doubleArrayOf(
      FORMAT_VERSION,
      status.code,
      header.timestampMs,
      header.width,
      header.height,
      header.inferenceMs,
      header.rotationCw,
      if (header.mirrored) 1.0 else 0.0,
    )
}
