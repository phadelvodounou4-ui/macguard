/**
 * Injecte le plugin natif `RouterHttp` dans le projet Android genere par
 * Capacitor (l'application autonome parle directement a la box, sans PC).
 *
 * A lancer depuis frontend-react apres `npx cap sync android` :
 *   node scripts/apply-native-plugin.mjs
 *
 * Le script est idempotent : il peut etre relance sans dupliquer le code.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const androidDir = path.join(root, 'android');
const appJavaDir = path.join(androidDir, 'app', 'src', 'main', 'java');
const manifestPath = path.join(androidDir, 'app', 'src', 'main', 'AndroidManifest.xml');
const pluginTemplate = path.join(root, 'native', 'android', 'RouterHttpPlugin.java');

function fail(message) {
  console.error(`[apply-native-plugin] ${message}`);
  process.exit(1);
}

function findMainActivity(dir) {
  if (!fs.existsSync(dir)) return null;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const found = findMainActivity(full);
      if (found) return found;
    } else if (entry.name === 'MainActivity.java') {
      return full;
    }
  }
  return null;
}

if (!fs.existsSync(androidDir)) {
  fail("Projet Android introuvable. Lancez d'abord `npx cap add android`.");
}
if (!fs.existsSync(pluginTemplate)) {
  fail(`Modele du plugin introuvable : ${pluginTemplate}`);
}

const mainActivityPath = findMainActivity(appJavaDir);
if (!mainActivityPath) {
  fail('MainActivity.java introuvable dans le projet Android.');
}

// 1. Recupere le nom de package de l'application (ex. com.macguard.wifi).
const mainActivitySource = fs.readFileSync(mainActivityPath, 'utf8');
const packageMatch = /^\s*package\s+([\w.]+)\s*;/m.exec(mainActivitySource);
if (!packageMatch) {
  fail(`Package introuvable dans ${mainActivityPath}`);
}
const appPackage = packageMatch[1];
const appJavaPackageDir = path.join(appJavaDir, ...appPackage.split('.'));
fs.mkdirSync(appJavaPackageDir, { recursive: true });

// 2. Copie le plugin Java dans le package de l'application.
const pluginSource = fs.readFileSync(pluginTemplate, 'utf8');
const pluginWithPackage = pluginSource.replace(
  /^\s*package\s+[\w.]+\s*;/m,
  `package ${appPackage};`,
);
const pluginTarget = path.join(appJavaPackageDir, 'RouterHttpPlugin.java');
fs.writeFileSync(pluginTarget, pluginWithPackage, 'utf8');
console.log(`[apply-native-plugin] Plugin copie : ${path.relative(root, pluginTarget)} (${appPackage})`);

// 3. Enregistre le plugin dans MainActivity avant super.onCreate().
if (!mainActivitySource.includes('RouterHttpPlugin.class')) {
  if (!/super\.onCreate\s*\(/.test(mainActivitySource)) {
    fail('Impossible de trouver super.onCreate(...) dans MainActivity.java');
  }
  const patched = mainActivitySource.replace(
    /(super\.onCreate\s*\([^;]*\)\s*;)/,
    'registerPlugin(RouterHttpPlugin.class);\n        $1',
  );
  if (patched === mainActivitySource) {
    fail("Echec de l'injection dans MainActivity.java");
  }
  fs.writeFileSync(mainActivityPath, patched, 'utf8');
  console.log('[apply-native-plugin] MainActivity.java mis a jour (registerPlugin).');
} else {
  console.log('[apply-native-plugin] MainActivity.java deja configure.');
}

// 4. Verifie les permissions reseau et le trafic HTTP en clair (box en http://).
if (fs.existsSync(manifestPath)) {
  let manifest = fs.readFileSync(manifestPath, 'utf8');
  const original = manifest;

  if (!manifest.includes('android.permission.INTERNET')) {
    manifest = manifest.replace(
      /<\/manifest>/,
      '    <uses-permission android:name="android.permission.INTERNET" />\n</manifest>',
    );
  }
  // Android 17 (API 37) : l'acces au reseau local (la box) exige cette
  // permission, demandee a l'utilisateur au premier essai de connexion.
  if (!manifest.includes('android.permission.ACCESS_LOCAL_NETWORK')) {
    manifest = manifest.replace(
      /<\/manifest>/,
      '    <uses-permission android:name="android.permission.ACCESS_LOCAL_NETWORK" />\n</manifest>',
    );
  }
  if (!/android:usesCleartextTraffic\s*=/.test(manifest)) {
    manifest = manifest.replace(
      /<application\b/,
      '<application\n        android:usesCleartextTraffic="true"',
    );
  }
  if (manifest !== original) {
    fs.writeFileSync(manifestPath, manifest, 'utf8');
    console.log(
      '[apply-native-plugin] AndroidManifest.xml mis a jour (Internet + reseau local + HTTP clair).',
    );
  } else {
    console.log('[apply-native-plugin] AndroidManifest.xml deja configure.');
  }
} else {
  fail(`AndroidManifest.xml introuvable : ${manifestPath}`);
}

console.log('[apply-native-plugin] Termine.');
