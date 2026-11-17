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

    if (!podfile.includes("fmt/include/fmt/base.h")) {
      const fmtFix = `
    fmt_base_h = File.join(installer.sandbox.root, 'fmt/include/fmt/base.h')
    if File.exist?(fmt_base_h)
      File.chmod(0644, fmt_base_h)
      text = File.read(fmt_base_h)
      patched = text.gsub(/#\\s*define\\s+FMT_USE_CONSTEVAL\\s+1/, '#  define FMT_USE_CONSTEVAL 0')
      File.write(fmt_base_h, patched) if patched != text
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

    if (!podfile.includes("gRPC-Core.modulemap")) {
      const grpcFix = `
    require 'fileutils'
    dst_dir = File.join(installer.sandbox.root, 'Headers/Private/grpc')
    dst_map = File.join(dst_dir, 'gRPC-Core.modulemap')
    unless File.exist?(dst_map)
      FileUtils.mkdir_p(dst_dir)
      candidates = Dir[File.join(installer.sandbox.root, '**', 'gRPC-Core.modulemap')]
        .reject { |path| File.expand_path(path) == File.expand_path(dst_map) }
      FileUtils.cp(candidates.first, dst_map) unless candidates.empty?
    end`;

      if (podfile.includes("post_install do |installer|")) {
        podfile = podfile.replace(
          "post_install do |installer|",
          `post_install do |installer|${grpcFix}`
        );
      } else {
        podfile += `\npost_install do |installer|${grpcFix}\nend\n`;
      }
    }

    config.modResults.contents = podfile;
    return config;
  });
};
