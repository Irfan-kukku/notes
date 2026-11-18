const { withPodfile } = require("@expo/config-plugins");

module.exports = function withFirebaseModularHeaders(config) {
  return withPodfile(config, (config) => {
    let podfile = config.modResults.contents;

    if (!podfile.includes("use_modular_headers!")) {
      podfile = podfile.replace(/platform :ios.*\n/, (match) => `${match}\nuse_modular_headers!\n`);
    }

    const fixMarker = "Notes gRPC modulemap repair";
    if (!podfile.includes(fixMarker)) {
      const fix = `
    # Notes gRPC modulemap repair
    require "fileutils"

    grpc_private_dir = File.join(installer.sandbox.root, 'Headers/Private/grpc')
    grpc_private_map = File.join(grpc_private_dir, 'gRPC-Core.modulemap')
    FileUtils.mkdir_p(grpc_private_dir)

    grpc_candidates = [File.join(installer.sandbox.root, 'Target Support Files/gRPC-Core/gRPC-Core.modulemap')]

    unless File.exist?(grpc_private_map)
      source_map = grpc_candidates.find { |path| File.exist?(path) }
      FileUtils.cp(source_map, grpc_private_map) if source_map
    end

    installer.pods_project.targets.each do |target|
      next unless target.name == 'gRPC-C++'
      target.build_configurations.each do |build_config|
        settings = build_config.build_settings
        settings['MODULEMAP_FILE'] = grpc_private_map
      end
    end
`;

      if (podfile.includes("post_install do |installer|")) {
        podfile = podfile.replace("post_install do |installer|", `post_install do |installer|${fix}`);
      } else {
        podfile += `\npost_install do |installer|${fix}\nend\n`;
      }
    }

    config.modResults.contents = podfile;
    return config;
  });
};
