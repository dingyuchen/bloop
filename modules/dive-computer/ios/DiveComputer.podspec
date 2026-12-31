Pod::Spec.new do |s|
  s.name = 'DiveComputer'
  s.version = '1.0.0'
  s.summary = 'Bluetooth dive log downloads'
  s.author = ''
  s.homepage = 'https://docs.expo.dev/modules/'
  s.platforms = { :ios => '16.4' }
  s.source = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks = 'CoreBluetooth'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
  s.source_files = '**/*.swift'

  raise 'DiveComputer requires React Native spm_dependency support' unless defined?(spm_dependency)
  spm_dependency(s, url: 'https://github.com/deepsealabs/libdc-swift',
                 requirement: { kind: 'exactVersion', version: '1.24.0' },
                 products: ['LibDCSwift'])
end
