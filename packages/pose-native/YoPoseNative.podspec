require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

Pod::Spec.new do |s|
  s.name         = "YoPoseNative"
  s.version      = package["version"]
  s.summary      = package["description"]
  s.homepage     = "https://github.com/be-free-snowboy/yo"
  s.license      = package["license"]
  s.authors      = package["author"]

  # React Native 0.88 requires iOS 15.1; MediaPipeTasksVision 1.0.1 requires 15.0.
  s.platforms    = { :ios => min_ios_version_supported }
  s.source       = { :git => "https://github.com/be-free-snowboy/yo.git", :tag => "#{s.version}" }

  s.source_files = [
    # Implementation (Swift)
    "ios/**/*.{swift}",
    # Autolinking/Registration (Objective-C++)
    "ios/**/*.{m,mm}",
  ]

  load 'nitrogen/generated/ios/YoPoseNative+autolinking.rb'
  add_nitrogen_files(s)

  s.dependency 'React-jsi'
  s.dependency 'React-callinvoker'
  # VisionCamera v5: `HybridFrameSpec` / `NativeFrame`
  # (https://visioncamera.margelo.com/docs/native-frame-processor-plugins).
  s.dependency 'VisionCamera'
  # MediaPipe Tasks Vision (Pose Landmarker). Latest on CocoaPods trunk; Google has
  # deprecated the pods in favour of Swift Package Manager (see README).
  s.dependency 'MediaPipeTasksVision', '1.0.1'
  install_modules_dependencies(s)
end
