import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { extractChangelog, formatChangelogEntry } from "../lib/changelog.mjs";
import { renderReleaseNotes } from "../render-release-notes.mjs";

const changelog = [
  "# v1.0.0",
  "## 重构",
  "- 新架构",
  "",
  "# v0.15.1",
  "## 修复",
  "- 修复登录循环",
  "",
  "# v0.15.0",
  "## 部署",
  "- Docker 发布",
  "",
].join("\r\n");

test("extractChangelog handles CRLF and stops at the next version", () => {
  const entry = extractChangelog(changelog, "0.15.1");
  assert.ok(entry);
  assert.equal(entry.versionHeading, "# v0.15.1");
  assert.equal(entry.body, "## 修复\n- 修复登录循环");
});

test("extractChangelog returns null for an unknown version", () => {
  assert.equal(extractChangelog(changelog, "9.9.9"), null);
});

test("formatChangelogEntry keeps the release heading", () => {
  const entry = extractChangelog(changelog, "0.15.1");
  const formatted = formatChangelogEntry(entry);
  assert.match(formatted, /^# v0\.15\.1\n## 修复/);
});

test("renderReleaseNotes includes deployment guidance and artifact sizes", () => {
  const directory = mkdtempSync(join(tmpdir(), "asya-release-"));
  try {
    writeFileSync(join(directory, "asya-mun-docker-0.15.1.zip"), "docker");
    writeFileSync(join(directory, "asya-mun-server-win-x64.zip"), "binary");
    writeFileSync(join(directory, "asya-mun-server-win-x64-fd.zip"), "fd");
    writeFileSync(join(directory, "SHA256SUMS.txt"), "ignored");

    const notes = renderReleaseNotes({
      version: "0.15.1",
      tag: "v0.15.1",
      commit: "35199ad1234567890",
      date: "2026-10-31",
      image: "ghcr.io/anomalyco/asya-mun:0.15.1",
      changelog,
      distDir: directory,
    });

    assert.match(notes, /## 本次变更/);
    assert.match(notes, /## 一键部署/);
    assert.match(notes, /asya-mun-docker-0\.15\.1\.zip/);
    assert.match(notes, /ghcr\.io\/anomalyco\/asya-mun:0\.15\.1/);
    assert.match(notes, /asya-mun-server-win-x64\.zip/);
    assert.match(notes, /轻量版/);
    assert.match(notes, /35199ad/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
