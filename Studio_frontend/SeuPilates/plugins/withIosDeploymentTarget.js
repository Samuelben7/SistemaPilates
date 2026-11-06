const { withDangerousMod } = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

// O Xcode atual recusa pods com deployment target < 15.0. O expo-build-properties
// ajusta o projeto principal, mas alguns podspecs (RNSVG, AsyncStorage, SDWebImage)
// continuam com valores antigos. Este mod força todos os targets dos Pods.
module.exports = function withIosDeploymentTarget(config) {
  return withDangerousMod(config, [
    'ios',
    async (cfg) => {
      const podfilePath = path.join(cfg.modRequest.platformProjectRoot, 'Podfile');
      if (!fs.existsSync(podfilePath)) return cfg;

      let contents = fs.readFileSync(podfilePath, 'utf8');
      if (contents.includes('MOVA_FORCE_DEPLOYMENT_TARGET')) return cfg;

      const marker = 'post_install do |installer|';
      if (!contents.includes(marker)) return cfg;

      const patch = `${marker}
  # MOVA_FORCE_DEPLOYMENT_TARGET
  installer.pods_project.targets.each do |target|
    target.build_configurations.each do |config|
      config.build_settings['IPHONEOS_DEPLOYMENT_TARGET'] = '15.1'
    end
  end
`;
      contents = contents.replace(marker, patch);
      fs.writeFileSync(podfilePath, contents);
      return cfg;
    },
  ]);
};
