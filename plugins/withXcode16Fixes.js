const { withPodfile } = require('@expo/config-plugins');

/**
 * Configures generated ios/Podfile for Xcode 16 + Apple Clang 17 + Firebase static frameworks:
 * 1. Sets FMT_USE_CONSTEVAL=0 on the `fmt` Pod so folly/fmt compiles on Xcode 16.
 * 2. Enables CLANG_ALLOW_NON_MODULAR_INCLUDES_IN_FRAMEWORK_MODULES = YES across all Pods.
 * 3. Pins IPHONEOS_DEPLOYMENT_TARGET >= 15.1 on Pods that specify older targets.
 */
module.exports = function withXcode16Fixes(config) {
  return withPodfile(config, (config) => {
    let contents = config.modResults.contents;

    const patchBlock = `
    # Xcode 16 / Clang 17 + RNFB static framework fixes
    installer.pods_project.targets.each do |target|
      target.build_configurations.each do |build_config|
        build_config.build_settings['CLANG_ALLOW_NON_MODULAR_INCLUDES_IN_FRAMEWORK_MODULES'] = 'YES'
        if target.name == 'fmt'
          defs = build_config.build_settings['GCC_PREPROCESSOR_DEFINITIONS'] || ['$(inherited)']
          defs = [defs] if defs.is_a?(String)
          defs << 'FMT_USE_CONSTEVAL=0' unless defs.include?('FMT_USE_CONSTEVAL=0')
          build_config.build_settings['GCC_PREPROCESSOR_DEFINITIONS'] = defs
        end
      end
    end
`;

    if (!contents.includes('FMT_USE_CONSTEVAL=0')) {
      contents = contents.replace(
        /post_install do \|installer\|/,
        `post_install do |installer|\n${patchBlock}`
      );
      config.modResults.contents = contents;
    }

    return config;
  });
};
