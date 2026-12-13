import { access, cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const androidRoot = join(projectRoot, 'android');
const source = join(projectRoot, 'android-resources', 'res');
const target = join(androidRoot, 'app', 'src', 'main', 'res');
const manifest = join(androidRoot, 'app', 'src', 'main', 'AndroidManifest.xml');

try {
  await access(manifest);
} catch {
  throw new Error('Android platform is missing. Run `npx cap add android` first.');
}

let hasSourcePack = true;
try {
  await access(join(source, 'mipmap-anydpi-v26', 'ic_launcher.xml'));
  await access(join(source, 'mipmap-xxxhdpi', 'ic_launcher.png'));
} catch {
  hasSourcePack = false;
}

await mkdir(target, { recursive: true });
if (hasSourcePack) {
  await cp(source, target, { recursive: true, force: true });
} else {
  // Some source exports already contain all launcher resources in Android res.
  try {
    await access(join(target, 'mipmap-xxxhdpi', 'ic_launcher.png'));
    await access(join(target, 'mipmap-anydpi-v26', 'ic_launcher.xml'));
  } catch {
    throw new Error('Chess Knockz launcher resources are missing. Restore android-resources/res or copy the complete launcher resources into android/app/src/main/res.');
  }
}

// Capacitor's generated manifest can retain the default Android robot icon.
// Explicitly bind both launcher variants to the Chess Knockz resources.
let xml = await readFile(manifest, 'utf8');
const applicationMatch = xml.match(/<application\b[^>]*>/s);
if (!applicationMatch) throw new Error('AndroidManifest.xml has no application element.');
let application = applicationMatch[0];
application = application.replace(/\s+android:icon="[^"]*"/g, '').replace(/\s+android:roundIcon="[^"]*"/g, '');
application = application.replace(/>$/, ' android:icon="@mipmap/ic_launcher" android:roundIcon="@mipmap/ic_launcher_round">');
xml = xml.replace(applicationMatch[0], application);
await writeFile(manifest, xml, 'utf8');

// Fail early if the copied launcher resources are incomplete.
await access(join(target, 'mipmap-xxxhdpi', 'ic_launcher.png'));
await access(join(target, 'mipmap-anydpi-v26', 'ic_launcher.xml'));
console.log('Chess Knockz launcher icon resources copied and AndroidManifest.xml explicitly bound to @mipmap/ic_launcher.');
