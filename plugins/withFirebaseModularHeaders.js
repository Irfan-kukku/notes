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

    config.modResults.contents = podfile;
    return config;
  });
};
