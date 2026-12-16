// What the Gradle files say: modules, SDK levels, tool versions and libraries. Text is read, never run.
import { stripCLike } from '../../../../core/utilities/source.mjs';

const under = (root, rel) => root === '.' || rel === root || rel.startsWith(`${root}/`);
const join = (root, rel) => (root === '.' ? rel : `${root}/${rel}`);
const clean = (text) => stripCLike(text, { keepStrings: true });

/** Build code (buildSrc, build-logic) configures the app but is not part of it. */
export const isBuildLogic = (rel) => /(^|\/)(buildSrc|build-logic|build-plugins|build-conventions|gradle\/plugins)\//.test(rel);
export const isTest = (rel) => /\/src\/(?:\w*[a-z]Test\w*|test\w*|androidTest\w*)\//.test(`/${rel}`);

/** include(":app", ":core:data"), include ':app' and include("app") */
export function readModules(text) {
  const out = [];
  for (const m of clean(text).matchAll(/(?<![\w.])include\s*(?:\(([^)]*)\)|((?:["'][^"'\n]+["']\s*,?\s*)+))/g)) {
    for (const s of (m[1] ?? m[2]).matchAll(/["']:?([^"']+)["']/g)) out.push(s[1].replace(/:/g, '/'));
  }
  // Kept from the first version: modules listed in a variable or a loop.
  for (const m of clean(text).matchAll(/["']:([\w:.-]+)["']/g)) out.push(m[1].replace(/:/g, '/'));
  return [...new Set(out)];
}

export const includedBuilds = (text) => [...clean(text).matchAll(/\bincludeBuild\s*\(?\s*["']([^"']+)["']/g)].map((m) => m[1].replace(/^\.\//, ''));

function gradleFiles(ctx, root) {
  return ctx.files.filter((f) => under(root, f) && (/\.gradle(\.kts)?$/.test(f) || /\.versions\.toml$/.test(f) || /(^|\/)(gradle|gradle-wrapper)\.properties$/.test(f) || (isBuildLogic(f) && f.endsWith('.kt'))));
}

/** Tool and SDK versions, following `libs.versions.x.get()` into the version catalog. */
export function readPlatform(ctx, root) {
  const files = gradleFiles(ctx, root);
  const catalog = files.filter((f) => f.endsWith('.toml')).map((f) => ctx.read(f) ?? '').join('\n');
  // The app module wins when modules disagree.
  const isApp = (f) => /com\.android\.application|android[.\w]*[aA]pplication\b/.test(ctx.read(f) ?? '');
  const build = files.filter((f) => /\.(gradle|kts|kt)$/.test(f)).sort((a, b) => Number(isApp(b)) - Number(isApp(a))).map((f) => clean(ctx.read(f) ?? '')).join('\n');
  const versions = Object.fromEntries([...(catalog.match(/\[versions\]([\s\S]*?)(?=\n\[|$)/)?.[1] ?? '').matchAll(/^\s*([\w.-]+)\s*=\s*"([^"]+)"/gm)].map((m) => [m[1].replace(/[-_.]/g, '').toLowerCase(), m[2]]));
  const version = (name) => versions[name.replace(/[-_.]/g, '').toLowerCase()] ?? null;
  const sdk = (name) => {
    const direct = build.match(new RegExp(`\\b${name}(?:Version)?\\s*(?:=|\\(|\\s)\\s*(\\d+)`)) ?? build.match(new RegExp(`\\b${name}\\s*\\{\\s*version\\s*=\\s*release\\(\\s*(\\d+)`));
    const ref = build.match(new RegExp(`\\b${name}(?:Version)?\\s*(?:=|\\()?\\s*(?:\\w+\\.)*versions\\.([\\w.]+?)(?:\\.get\\(\\)|\\.asProvider|\\b(?!\\.))`))?.[1];
    const found = direct?.[1] ?? (ref ? version(ref) : null) ?? version(name) ?? version(`android.${name}`) ?? build.match(new RegExp(`\\b${name}\\w*\\s*=\\s*(\\d+)`, 'i'))?.[1];
    return /^\d+$/.test(found ?? '') ? Number(found) : null;
  };
  const plugin = (ids, keys) => {
    for (const id of ids) {
      const esc = id.replace(/\./g, '\\.');
      const v = build.match(new RegExp(`id\\s*\\(?\\s*["']${esc}["']\\s*\\)?\\s*version\\s*\\(?\\s*["']([^"']+)`))?.[1] ?? build.match(new RegExp(`["']${esc}:([\\d.]+)["']`))?.[1];
      if (v) return v;
      const entry = catalog.match(new RegExp(`(?:id\\s*=\\s*)?"${esc}(?::([\\d][^"]*))?"([^\\n]*)`));
      const inCatalog = entry?.[1] ?? entry?.[2].match(/version\s*=\s*"([^"]+)"/)?.[1] ?? version(entry?.[2].match(/version\.ref\s*=\s*"([^"]+)"/)?.[1] ?? '');
      if (inCatalog) return inCatalog;
    }
    return keys.map(version).find(Boolean) ?? null;
  };
  const wrapper = files.filter((f) => f.endsWith('gradle-wrapper.properties')).map((f) => ctx.read(f)?.match(/gradle-([\d.]+)-/)?.[1]).find(Boolean) ?? null;
  const all = `${build}\n${catalog}`;
  const out = {
    compile_sdk: sdk('compileSdk'),
    target_sdk: sdk('targetSdk'),
    min_sdk: sdk('minSdk'),
    android_gradle_plugin: plugin(['com.android.application', 'com.android.library', 'com.android.tools.build:gradle'], ['agp', 'androidGradlePlugin']),
    kotlin: plugin(['org.jetbrains.kotlin.android', 'org.jetbrains.kotlin.multiplatform', 'org.jetbrains.kotlin:kotlin-gradle-plugin'], ['kotlin']),
    gradle: wrapper,
    compose_bom: catalog.match(/"androidx\.compose:compose-bom:([^"]+)"/)?.[1] ?? version('composeBom') ?? version('androidxComposeBom') ?? build.match(/compose-bom:([\w.]+)/)?.[1] ?? null,
    kotlin_multiplatform: /kotlin[.-]?multiplatform|multiplatform/i.test(all) || null,
    annotation_processing: [/\bksp\b|com\.google\.devtools\.ksp/.test(all) && 'ksp', /\bkapt\b/.test(build) && 'kapt'].filter(Boolean).join(', ') || null,
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== null));
}

const LIBRARIES = {
  ui: { jetpack_compose: /androidx\.compose|compose-bom|buildFeatures\s*\{[^}]*compose\s*=?\s*true|plugin\.compose|org\.jetbrains\.compose|\bcompose\b/i, views: /viewBinding\s*=?\s*true|dataBinding\s*=?\s*true|com\.google\.android\.material:material|androidx\.appcompat/ },
  state_management: { orbit_mvi: /orbit-mvi|org\.orbitmvi/i, mavericks: /mavericks/i, circuit: /slack\.circuit/i, molecule: /cash\.molecule/i },
  dependency_injection: { hilt: /hilt/i, koin: /koin/i, metro: /dev\.zacsweers\.metro/, dagger: /dagger/i },
  networking: { retrofit: /retrofit/i, ktor: /ktor/i, apollo_graphql: /apollographql/i, okhttp: /okhttp/i },
  navigation: { navigation3: /navigation3/i, navigation_compose: /navigation-compose|hilt-navigation-compose|navigationCompose/i, navigation_fragment: /navigation-fragment/i, compose_destinations: /compose-destinations/i, voyager: /voyager/i, decompose: /arkivanov\.decompose/i },
  storage: { room: /androidx\.room|room-runtime|\broom\b/i, sqldelight: /sqldelight/i, datastore: /datastore/i, realm: /realm/i },
  async: { coroutines: /kotlinx-coroutines|coroutines/i, rxjava: /rxjava|rxkotlin/i },
  serialization: { kotlinx_serialization: /kotlinx-serialization|plugin\.serialization/i, moshi: /moshi/i, gson: /\bgson\b/i },
  image_loading: { coil: /\bcoil/i, glide: /glide/i },
  background_work: { workmanager: /androidx\.work\b|work-runtime/i },
  testing: { junit5: /junit-jupiter|junit5/i, junit: /junit/i, mockk: /mockk/i, turbine: /turbine/i, compose_ui_test: /ui-test-junit4/i, robolectric: /robolectric/i, screenshot: /roborazzi|paparazzi|compose\.screenshot/i },
  linting: { detekt: /detekt/i, ktlint: /ktlint|spotless/i },
};

export function readLibraries(ctx, root) {
  const files = gradleFiles(ctx, root).filter((f) => !f.endsWith('.properties'));
  const text = files.map((f) => ctx.read(f) ?? '').join('\n');
  const categories = {};
  for (const [cat, libs] of Object.entries(LIBRARIES)) for (const [name, re] of Object.entries(libs)) if (re.test(text)) (categories[cat] ??= []).push(name);
  return { categories, primary: Object.fromEntries(Object.entries(categories).map(([k, v]) => [k, v[0]])) };
}

const major = (v) => Number(String(v ?? '').split('.')[0]) || 0;

/** Version-specific review knowledge: only what applies to the SDK levels and tools of this project. */
export function platformNotes(p, libraries) {
  const notes = [];
  const add = (when, text) => when && notes.push(text);
  const target = p.target_sdk ?? 0;
  add(target >= 31, 'targetSdk 31+: PendingIntent needs FLAG_IMMUTABLE or FLAG_MUTABLE; components with an intent filter need android:exported; starting a foreground service from the background is restricted.');
  add(target >= 33, 'targetSdk 33+: notifications need the POST_NOTIFICATIONS runtime permission; media access uses READ_MEDIA_* instead of READ_EXTERNAL_STORAGE.');
  add(target >= 34, 'targetSdk 34+: every foreground service declares foregroundServiceType and its permission; receivers registered in code need RECEIVER_EXPORTED or RECEIVER_NOT_EXPORTED.');
  add(target >= 35, 'targetSdk 35+: the app is drawn edge to edge, so screens must handle window insets; dataSync foreground services have a time limit.');
  add(target >= 36, 'targetSdk 36+: onBackPressed() and KEYCODE_BACK are not delivered any more: use OnBackPressedDispatcher, BackHandler or NavigationBackHandler; the edge-to-edge opt-out is ignored.');
  add(target >= 37, 'targetSdk 37+: screenOrientation, resizeableActivity and aspect-ratio limits are ignored on large screens (games are exempt): layouts must work in any window size and keep state when it changes.');
  add(major(p.android_gradle_plugin) >= 9, 'Android Gradle plugin 9+: Kotlin support is built in, so org.jetbrains.kotlin.android must not be applied; applicationVariants and the old variant API are gone; a Kotlin Multiplatform module cannot also apply com.android.application or com.android.library.');
  add(major(p.kotlin) >= 2 && libraries.ui?.includes('jetpack_compose'), 'Kotlin 2+: Compose uses the org.jetbrains.kotlin.plugin.compose plugin; strong skipping is on, so unstable parameters are compared by instance.');
  add(libraries.navigation?.includes('navigation3'), 'Navigation 3: the app owns the back stack. Keys are @Serializable NavKey types, every key has one entry<Key>, the stack is saved with rememberNavBackStack, and view models need the view model entry decorator to be scoped to their entry.');
  add(p.kotlin_multiplatform, 'Kotlin Multiplatform: commonMain must not import java.*, android.* or other platform APIs; every expect declaration needs an actual in each target.');
  return notes;
}

export const gradleSources = (ctx, root) => gradleFiles(ctx, root).filter((f) => !f.endsWith('.kt'));
export { join, under };
