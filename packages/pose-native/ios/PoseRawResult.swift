//
//  PoseRawResult.swift
//  YoPoseNative
//
//  The raw result layout returned to JavaScript. Must match
//  src/core/raw-frame.ts exactly (header + 33 × [x, y, z, visibility]).
//

import Foundation

enum RawStatus: Double {
  case pose = 0
  case noPose = 1
  case modelMissing = 2
  case landmarkerUnavailable = 3
  case unsupportedFrame = 4
  case inferenceFailed = 5
  case busy = 6
  case ready = 7
}

enum PoseRawResult {
  static let formatVersion: Double = 1
  static let landmarkCount = 33
  static let headerLength = 8
  static let valuesPerLandmark = 4

  struct Header {
    var timestampMs: Double = 0
    var width: Double = 0
    var height: Double = 0
    var inferenceMs: Double = 0
    /// Clockwise degrees (0, 90, 180, 270) that turn the analysed image upright.
    var rotationCw: Double = 0
    /// The analysed image is a horizontal mirror of the scene.
    var mirrored: Bool = false
  }

  static func header(_ status: RawStatus, _ header: Header = Header()) -> [Double] {
    return [
      formatVersion,
      status.rawValue,
      header.timestampMs,
      header.width,
      header.height,
      header.inferenceMs,
      header.rotationCw,
      header.mirrored ? 1 : 0,
    ]
  }
}
