const { withPodfile } = require('@expo/config-plugins');

/**
 * Configures generated ios/Podfile for current Apple Clang + Firebase static frameworks:
 * - Disables fmt's consteval path, which fails under the GitHub macOS/Xcode toolchain.
 * - Enables non-modular includes for Firebase/RN static-framework Pods.
 * - Keeps the minimum iOS deployment target at 15.1.
 */
module.exports = function withXcode16Fixes(config) {
  return withPodfile(config, (config) => {
    let contents = config.modResults.contents;

    const patchBlock = `
    # Apple Clang + RNFB static framework fixes
    installer.pods_project.targets.each do |target|
      target.build_configurations.each do |build_config|
        build_config.build_settings['CLANG_ALLOW_NON_MODULAR_INCLUDES_IN_FRAMEWORK_MODULES'] = 'YES'

        if target.name == 'fmt'
          defs = build_config.build_settings['GCC_PREPROCESSOR_DEFINITIONS'] || ['$(inherited)']
          defs = [defs] if defs.is_a?(String)
          defs << 'FMT_USE_CONSTEVAL=0' unless defs.include?('FMT_USE_CONSTEVAL=0')
          defs << 'FMT_USE_CONSTEXPR=0' unless defs.include?('FMT_USE_CONSTEXPR=0')
          build_config.build_settings['GCC_PREPROCESSOR_DEFINITIONS'] = defs

          cxx = build_config.build_settings['OTHER_CPLUSPLUSFLAGS'] || ['$(inherited)']
          cxx = [cxx] if cxx.is_a?(String)
          cxx << '-DFMT_USE_CONSTEVAL=0' unless cxx.include?('-DFMT_USE_CONSTEVAL=0')
          cxx << '-DFMT_USE_CONSTEXPR=0' unless cxx.include?('-DFMT_USE_CONSTEXPR=0')
          build_config.build_settings['OTHER_CPLUSPLUSFLAGS'] = cxx
        end

        current_target = build_config.build_settings['IPHONEOS_DEPLOYMENT_TARGET']
        if current_target.nil? || current_target.to_f < 15.1
          build_config.build_settings['IPHONEOS_DEPLOYMENT_TARGET'] = '15.1'
        end
      end
    end
`;

    if (!contents.includes('FMT_USE_CONSTEXPR=0')) {
      contents = contents.replace(
        /post_install do \|installer\|/,
        `post_install do |installer|\n${patchBlock}`
      );
      config.modResults.contents = contents;
    }

    return config;
  });
};
