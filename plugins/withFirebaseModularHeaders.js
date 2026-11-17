const { withPodfile } = require("@expo/config-plugins");

module.exports = function withFirebaseModularHeaders(config) {
  return withPodfile(config, (config) => {
    let podfile = config.modResults.contents;
    if (!podfile.includes("use_modular_headers!")) {
      podfile = podfile.replace(
        /platform :ios.*\n/,
        (match) => `${match}\nuse_modular_headers!\n`
      );
    }
    if (!podfile.includes("FMT_USE_CONSTEVAL=0")) {
      const fmtFix = `
    installer.pods_project.targets.each do |target|
      if target.name == 'fmt'
        target.build_configurations.each do |bc|
          bc.build_settings['GCC_PREPROCESSOR_DEFINITIONS'] ||= ['$(inherited)']
          bc.build_settings['GCC_PREPROCESSOR_DEFINITIONS'] << 'FMT_USE_CONSTEVAL=0'
        end
      end
    end`;
      if (podfile.includes("post_install do |installer|")) {
        podfile = podfile.replace(
          "post_install do |installer|",
          `post_install do |installer|${fmtFix}`
        );
      } else {
        podfile += `\npost_install do |installer|${fmtFix}\nend\n`;
      }
    }
    config.modResults.contents = podfile;
    return config;
  });
};
