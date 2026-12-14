import { readFileSync, writeFileSync } from "fs";

const targetVersion = process.env.npm_package_version;

// read minAppVersion from manifest.json and bump version to target version
const manifest = JSON.parse(readFileSync("manifest.json", "utf8"));
const { minAppVersion } = manifest;
manifest.version = targetVersion;
writeFileSync("manifest.json", `${JSON.stringify(manifest, null, 2)}\n`);

// update versions.json with target version and minAppVersion from manifest.json
// but only if the target version is not already in versions.json and is not a
// -dev development marker, which has no install mapping (ADR 0052)
const versions = JSON.parse(readFileSync("versions.json", "utf8"));
if (!targetVersion.includes("-dev") && !(targetVersion in versions)) {
  versions[targetVersion] = minAppVersion;
  writeFileSync("versions.json", `${JSON.stringify(versions, null, 2)}\n`);
}
