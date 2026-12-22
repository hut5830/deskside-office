'use strict';
// "มีอะไรใหม่": the release notes of every version, read from .github/release-notes/v<version>.md (the same files the
// GitHub Release uses; installer/build.ps1 packs this folder). The page shows them once after an update (a popup) and
// any time from settings or the command palette. What was seen is kept in data/whatsnew.json, for every screen at once.

const fs = require('fs');
const path = require('path');
const { cmpVer } = require('./update');

function createWhatsNew({ root, dataDir, version }) {
  const dir = path.join(root, '.github', 'release-notes');
  const file = path.join(dataDir, 'whatsnew.json');
  let seen = '';
  try { seen = String(JSON.parse(fs.readFileSync(file, 'utf8')).seen || ''); } catch {
    // no file yet: a new install has nothing to catch up on; a copy that was used before (it has projects) sees this version's notes
    seen = fs.existsSync(path.join(dataDir, 'projects')) ? '' : version;
    if (seen) save();
  }
  function save() { try { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(file, JSON.stringify({ seen })); } catch { /* next time */ } }

  // notes for the app: no HTML comments, no Install section (that is for the download page)
  const clean = (s) => String(s || '').replace(/\r/g, '').replace(/<!--[\s\S]*?-->/g, '')
    .replace(/^##\s*Install\b[\s\S]*?(?=^##\s|(?![\s\S]))/gim, '').replace(/\n{3,}/g, '\n\n').trim();
  function list() {
    let names = [];
    try { names = fs.readdirSync(dir); } catch { return []; }
    return names.map((n) => /^v(\d+\.\d+\.\d+)\.md$/i.exec(n)).filter(Boolean)
      .map((m) => ({ version: m[1], body: (() => { try { return clean(fs.readFileSync(path.join(dir, m[0]), 'utf8')); } catch { return ''; } })() }))
      .filter((r) => r.body && cmpVer(r.version, version) <= 0)   // a note written for the next release is not news yet
      .sort((a, b) => cmpVer(b.version, a.version));
  }
  const has = (v) => fs.existsSync(path.join(dir, `v${v}.md`));
  return {
    // for the snapshot: show the popup when this version has notes nobody has seen
    pub: () => ({ current: version, show: cmpVer(version, seen || '0.0.0') > 0 && has(version), seen }),
    list,
    markSeen() { if (seen !== version) { seen = version; save(); } },
  };
}

module.exports = { createWhatsNew };
