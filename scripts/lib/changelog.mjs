/**
 * Extract the changelog section for one version from VERSION_CHANGELOG.md.
 *
 * The file uses level-1 headings for each release (for example `# v0.15.1`)
 * and level-2 headings for sections. The returned body excludes the version
 * heading itself so callers can place it under their own heading.
 */
export function extractChangelog(content, version) {
  const normalizedVersion = String(version).replace(/^v/, "");
  // Normalize CRLF so heading matching also works on Windows checkouts.
  const lines = String(content).replace(/\r\n?/g, "\n").split("\n");

  const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const versionPattern = new RegExp(
    `^(#{1,6})\\s+v${escapeRegExp(normalizedVersion)}\\b`
  );

  let capturing = false;
  let result = [];
  let parentHeading = null;
  let versionHeading = null;
  let versionHeadingLevel = null;
  let currentParent = null;

  for (const line of lines) {
    const headingMatch = line.match(/^(#{1,6})\s+(.*)$/);
    if (!headingMatch) {
      if (capturing) {
        result.push(line);
      }
      continue;
    }

    const level = headingMatch[1].length;

    if (level === 1) {
      currentParent = line;
    }

    const versionMatch = line.match(versionPattern);
    if (versionMatch) {
      parentHeading = currentParent;
      versionHeading = line;
      versionHeadingLevel = versionMatch[1].length;
      capturing = true;
      continue;
    }

    if (capturing && versionHeadingLevel !== null && level <= versionHeadingLevel) {
      break;
    }

    if (capturing) {
      result.push(line);
    }
  }

  if (!versionHeading) {
    return null;
  }

  return {
    parentHeading,
    versionHeading,
    body: result.join("\n").trim(),
  };
}

/** Render the section in the same shape as the old extract-changelog output. */
export function formatChangelogEntry(entry) {
  if (!entry) {
    return null;
  }

  const heading =
    entry.parentHeading && entry.parentHeading !== entry.versionHeading
      ? `${entry.parentHeading}\n\n${entry.versionHeading}`
      : entry.versionHeading;

  return `${heading}\n${entry.body}`.trim();
}
