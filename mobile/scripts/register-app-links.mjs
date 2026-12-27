// Register the public signer of a published APK without dropping older installations.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const apk = process.argv[2];
if (!apk) throw new Error("Usage: node mobile/scripts/register-app-links.mjs Squaroku.apk");
const report = execFileSync("apksigner", ["verify", "--print-certs", apk], { encoding: "utf8" });
const digest = report.match(/^Signer #1 certificate SHA-256 digest: ([a-f0-9]{64})$/im)?.[1];
if (!digest) throw new Error("Could not verify the APK signing certificate");
const fingerprint = digest.toUpperCase().match(/../g).join(":");

const { appId } = JSON.parse(readFileSync(new URL("../capacitor.config.json", import.meta.url)));
const directory = new URL("../../.well-known/", import.meta.url);
const file = new URL("assetlinks.json", directory);
const statements = existsSync(file) ? JSON.parse(readFileSync(file)) : [];
let statement = statements.find(({ target }) => target.package_name === appId);
if (!statement) {
  statement = {
    relation: ["delegate_permission/common.handle_all_urls"],
    target: { namespace: "android_app", package_name: appId, sha256_cert_fingerprints: [] },
  };
  statements.push(statement);
}
const fingerprints = statement.target.sha256_cert_fingerprints;
if (!fingerprints.includes(fingerprint)) {
  fingerprints.push(fingerprint);
  mkdirSync(directory, { recursive: true });
  writeFileSync(file, JSON.stringify(statements, null, 2) + "\n");
}
