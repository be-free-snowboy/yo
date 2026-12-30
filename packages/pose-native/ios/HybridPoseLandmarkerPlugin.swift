//
//  HybridPoseLandmarkerPlugin.swift
//  YoPoseNative
//
//  VisionCamera v5 frame-processor plugin (a Nitro HybridObject whose method takes a
//  `Frame`) wrapping MediaPipe Pose Landmarker Lite.
//
//  APIs used, by source:
//  - Plugin pattern, `frame as? any NativeFrame`, `sampleBuffer`:
//    https://visioncamera.margelo.com/docs/native-frame-processor-plugins
//    (and `ios/Public/NativeFrame.swift` in react-native-vision-camera 5.2.5)
//  - `PoseLandmarkerOptions`, `runningMode = .video`, `numPoses`, the confidence
//    options, `detect(videoFrame:timestampInMilliseconds:)` (synchronous, timestamps
//    must increase monotonically), `NormalizedLandmark.visibility`:
//    https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker?tab=iOS
//    and MPPPoseLandmarker.h / MPPPoseLandmarkerOptions.h / MPPLandmark.h
//  - `MPImage(sampleBuffer:)` (orientation `.up`; requires kCVPixelFormatType_32BGRA),
//    `BaseOptions.delegate = .CPU`: MPPImage.h, MPPBaseOptions.h (MediaPipe v1.0.0)
//
//  Privacy: the frame's pixels are read by MediaPipe in place and nothing else.
//  No frame, image or pixel is copied, stored or sent anywhere; only the numbers in
//  the returned array leave this file.
//

import AVFoundation
import Foundation
import MediaPipeTasksVision
import NitroModules
import QuartzCore
import VisionCamera

final class HybridPoseLandmarkerPlugin: HybridPoseLandmarkerPluginSpec {
  private static let modelName = "pose_landmarker_lite"
  private static let modelExtension = "task"

  private let lock = NSLock()
  /// One landmarker for the lifetime of this object, created on first use.
  private var landmarker: PoseLandmarker?
  /// Why the landmarker could not be created (kept so a missing model is not
  /// searched for on every frame).
  private var loadFailure: RawStatus?
  /// When a failed load may be tried again (system uptime, seconds).
  private var retryLoadAt: TimeInterval = 0
  private static let loadRetrySeconds: TimeInterval = 2
  /// A frame is being processed; frames arriving meanwhile are dropped.
  private var inFlight = false
  /// MediaPipe VIDEO mode needs strictly increasing timestamps.
  private var lastMediaPipeTimestampMs = -1

  func prepare() throws -> [Double] {
    lock.lock()
    defer { lock.unlock() }
    if let failure = loadLocked() {
      return PoseRawResult.header(failure)
    }
    return PoseRawResult.header(.ready)
  }

  func close() throws {
    lock.lock()
    defer { lock.unlock() }
    landmarker = nil
    loadFailure = nil
    lastMediaPipeTimestampMs = -1
  }

  func detect(frame: any HybridFrameSpec) throws -> [Double] {
    lock.lock()
    if inFlight {
      lock.unlock()
      return PoseRawResult.header(.busy)
    }
    inFlight = true
    let failure = loadLocked()
    let landmarker = self.landmarker
    lock.unlock()
    defer {
      lock.lock()
      inFlight = false
      lock.unlock()
    }

    if let failure {
      return PoseRawResult.header(failure)
    }
    guard let landmarker else {
      return PoseRawResult.header(.landmarkerUnavailable)
    }
    return run(landmarker, on: frame)
  }

  // MARK: - Private

  private func run(_ landmarker: PoseLandmarker, on frame: any HybridFrameSpec) -> [Double] {
    let wallClockMs = Date().timeIntervalSince1970 * 1000
    guard frame.isValid,
          let nativeFrame = frame as? any NativeFrame,
          let sampleBuffer = nativeFrame.sampleBuffer,
          let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer),
          CVPixelBufferGetPixelFormatType(pixelBuffer) == kCVPixelFormatType_32BGRA
    else {
      return PoseRawResult.header(.unsupportedFrame)
    }

    var header = PoseRawResult.Header()
    header.timestampMs = wallClockMs
    header.width = Double(CVPixelBufferGetWidth(pixelBuffer))
    header.height = Double(CVPixelBufferGetHeight(pixelBuffer))
    header.rotationCw = Self.clockwiseDegrees(frame.orientation)
    // On iOS a mirrored video connection mirrors the buffer itself.
    header.mirrored = frame.isMirrored

    let image: MPImage
    do {
      // Orientation `.up`: landmarks stay in this buffer's coordinates; JavaScript
      // applies `rotationCw` (toPoseFrame). The camera delivers upright buffers
      // (enablePhysicalBufferRotation), so this is normally 0.
      image = try MPImage(sampleBuffer: sampleBuffer)
    } catch {
      return PoseRawResult.header(.unsupportedFrame, header)
    }

    let timestampMs = nextMediaPipeTimestamp(frameTimestampSeconds: frame.timestamp)
    let started = CACurrentMediaTime()
    let result: PoseLandmarkerResult
    do {
      result = try landmarker.detect(videoFrame: image, timestampInMilliseconds: timestampMs)
    } catch {
      return PoseRawResult.header(.inferenceFailed, header)
    }
    header.inferenceMs = (CACurrentMediaTime() - started) * 1000

    guard let pose = result.landmarks.first, pose.count == PoseRawResult.landmarkCount else {
      return PoseRawResult.header(.noPose, header)
    }
    var raw = PoseRawResult.header(.pose, header)
    raw.reserveCapacity(PoseRawResult.headerLength + PoseRawResult.landmarkCount * PoseRawResult.valuesPerLandmark)
    for landmark in pose {
      raw.append(Double(landmark.x))
      raw.append(Double(landmark.y))
      raw.append(Double(landmark.z))
      raw.append(landmark.visibility?.doubleValue ?? 0)
    }
    return raw
  }

  /// Creates the landmarker if needed. Must be called with `lock` held.
  /// Returns `nil` when the landmarker is ready.
  private func loadLocked() -> RawStatus? {
    if landmarker != nil { return nil }
    // A failure is remembered for a moment only: loading can fail once under memory pressure,
    // and must not switch pose counting off until the app is restarted.
    let now = ProcessInfo.processInfo.systemUptime
    if let loadFailure, now < retryLoadAt { return loadFailure }
    retryLoadAt = now + Self.loadRetrySeconds
    guard let path = Bundle.main.path(forResource: Self.modelName, ofType: Self.modelExtension) else {
      loadFailure = .modelMissing
      return .modelMissing
    }
    let options = PoseLandmarkerOptions()
    options.baseOptions.modelAssetPath = path
    options.baseOptions.delegate = .CPU
    options.runningMode = .video
    options.numPoses = 1
    options.minPoseDetectionConfidence = 0.5
    options.minPosePresenceConfidence = 0.5
    options.minTrackingConfidence = 0.5
    options.shouldOutputSegmentationMasks = false
    do {
      landmarker = try PoseLandmarker(options: options)
      loadFailure = nil
      lastMediaPipeTimestampMs = -1
      return nil
    } catch {
      loadFailure = .landmarkerUnavailable
      return .landmarkerUnavailable
    }
  }

  /// The frame's presentation time in ms, forced strictly above the previous one.
  private func nextMediaPipeTimestamp(frameTimestampSeconds: Double) -> Int {
    lock.lock()
    defer { lock.unlock() }
    let fromFrame = frameTimestampSeconds.isFinite ? Int(frameTimestampSeconds * 1000) : 0
    let next = max(fromFrame, lastMediaPipeTimestampMs + 1)
    lastMediaPipeTimestampMs = next
    return next
  }

  /// VisionCamera's orientation of the pixel data mapped like UIImage.Orientation
  /// (VisionCamera's own `toUIImageOrientation`): `.right` means the image must be
  /// turned 90° clockwise to be upright.
  private static func clockwiseDegrees(_ orientation: CameraOrientation) -> Double {
    switch orientation {
    case .up: return 0
    case .right: return 90
    case .down: return 180
    case .left: return 270
    }
  }
}
