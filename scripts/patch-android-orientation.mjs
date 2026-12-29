import fs from "node:fs";

const manifest = "src-tauri/gen/android/app/src/main/AndroidManifest.xml";
if (!fs.existsSync(manifest)) {
  console.log("PULSES: Android manifest not found yet. Run `npm run android:init` first.");
  process.exit(0);
}
let xml = fs.readFileSync(manifest, "utf8");
let changed = false;
xml = xml.replace(/<activity\b[^>]*>/, (tag) => {
  const clean = tag.replace(/\s+android:screenOrientation="[^"]*"/, "");
  changed = true;
  return clean.replace(/\s*\/?>$/, (end) => ` android:screenOrientation="sensorLandscape"${end.includes("/") ? " />" : ">"}`);
});
if (!changed) {
  console.error("PULSES: No <activity> tag found in AndroidManifest.xml.");
  process.exit(1);
}
fs.writeFileSync(manifest, xml);
console.log("PULSES: Android main activity locked to sensorLandscape.");
