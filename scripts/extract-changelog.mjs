import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { extractChangelog, formatChangelogEntry } from "./lib/changelog.mjs";

const args = process.argv.slice(2);

const getArgValue = (name, fallback) => {
  const index = args.indexOf(name);
  if (index === -1 || index === args.length - 1) {
    return fallback;
  }
  return args[index + 1];
};

const changelogPath = resolve(
  getArgValue("--changelog", "VERSION_CHANGELOG.md")
);
const version = getArgValue("--version", "");
const outputFile = getArgValue("--output", null);

if (!version) {
  console.error("Usage: node extract-changelog.mjs --version X.Y.Z");
  process.exit(1);
}

const normalizedVersion = version.replace(/^v/, "");
const content = readFileSync(changelogPath, "utf8");
const entry = extractChangelog(content, normalizedVersion);

if (!entry) {
  console.warn(`No changelog entry found for v${normalizedVersion}`);
  process.exit(0);
}

const output = formatChangelogEntry(entry);

if (outputFile) {
  writeFileSync(resolve(outputFile), output + "\n", "utf8");
  console.log(`Extracted changelog for v${normalizedVersion} to ${outputFile}`);
} else {
  process.stdout.write(output + "\n");
}
