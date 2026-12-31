Pod::Spec.new do |s|
  s.name           = 'DiveLogExtractor'
  s.version        = '1.0.0'
  s.summary        = 'On-device dive log extraction via Apple Foundation Models'
  s.description    = 'Turns free-form dive notes into a structured dive log using the on-device Apple Intelligence model.'
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = {
    :ios => '16.4'
  }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  # FoundationModels only exists on iOS 26+; weak-link so the app still launches on older iOS.
  s.weak_frameworks = 'FoundationModels'

  # Swift/Objective-C compatibility
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
end
