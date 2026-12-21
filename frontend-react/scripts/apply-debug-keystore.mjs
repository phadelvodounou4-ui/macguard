import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const gradlePath = path.join(root, 'android', 'app', 'build.gradle');
const keystorePath = path.join(root, 'android-keystore', 'macguard-debug.keystore');

if (!fs.existsSync(gradlePath)) {
  console.error('build.gradle introuvable:', gradlePath);
  process.exit(1);
}
if (!fs.existsSync(keystorePath)) {
  console.error('Keystore introuvable:', keystorePath);
  process.exit(1);
}

let src = fs.readFileSync(gradlePath, 'utf8');
if (src.includes('macguard-debug.keystore')) {
  console.log('Debug keystore déjà configuré.');
  process.exit(0);
}

// Keystore path relative to android/app/ (gradle file location)
const rel = path.relative(path.dirname(gradlePath), keystorePath).replace(/\\/g, '/');

const signingBlock = `
    signingConfigs {
        debug {
            storeFile file('${rel}')
            storePassword 'macguard-debug'
            keyAlias 'macguarddebug'
            keyPassword 'macguard-debug'
        }
    }`;

if (/signingConfigs\s*\{/.test(src)) {
  // Replace existing debug signingConfig block if present, else insert debug block.
  if (/signingConfigs\s*\{[\s\S]*?debug\s*\{[\s\S]*?\}\s*\}/m.test(src)) {
    src = src.replace(/debug\s*\{[^{}]*storeFile[^{}]*\}/m, `debug {
            storeFile file('${rel}')
            storePassword 'macguard-debug'
            keyAlias 'macguarddebug'
            keyPassword 'macguard-debug'
        }`);
  } else {
    src = src.replace(/signingConfigs\s*\{/, `signingConfigs {
        debug {
            storeFile file('${rel}')
            storePassword 'macguard-debug'
            keyAlias 'macguarddebug'
            keyPassword 'macguard-debug'
        }`);
  }
} else {
  src = src.replace(/android\s*\{/, `android {${signingBlock}`);
}

// Ensure debug buildType uses the signingConfig
if (/buildTypes\s*\{[\s\S]*?debug\s*\{[\s\S]*?\}/m.test(src)) {
  src = src.replace(/(buildTypes\s*\{[\s\S]*?debug\s*\{)([\s\S]*?)(\n\s*\})/m, (m, a, body, c) => {
    if (/signingConfig\s+signingConfigs\.debug/.test(body)) return m;
    return `${a}${body}\n            signingConfig signingConfigs.debug${c}`;
  });
} else if (/buildTypes\s*\{/.test(src)) {
  src = src.replace(/buildTypes\s*\{/, `buildTypes {
        debug {
            signingConfig signingConfigs.debug
        }`);
} else {
  src = src.replace(/android\s*\{/, `android {
    buildTypes {
        debug {
            signingConfig signingConfigs.debug
        }
    }`);
}

fs.writeFileSync(gradlePath, src, 'utf8');
console.log('Debug keystore configuré:', rel);
