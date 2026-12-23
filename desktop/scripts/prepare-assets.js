// Prépare les fichiers web runtime et l'icône Windows .ico pour Electron Builder
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SITE_SRC = path.resolve(ROOT, '..', 'site');
const SITE_DEST = path.join(ROOT, 'app-site');
const BUILD_DIR = path.join(ROOT, 'build');

const INCLUDE_FILES = [
  'index.html',
  'app.js',
  'style.css',
  'channels.js',
  'vodData.json',
  'epg-data.js',
  'epg.js',
  'epg_data.json',
  'firebase-service.js',
  'hls.min.js',
  'mpegts.js',
  'matches.js',
  'matches_data.json',
  'acan_channels.json',
  'manifest.json',
  'favicon.png',
  'favicon.svg',
  'logo.svg',
];

const INCLUDE_DIRS = ['logos', 'tv', 'activate', 'renew'];

function copyRecursive(src, dest) {
  if (!fs.existsSync(src)) return;
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      if (entry === '__pycache__' || entry.endsWith('.py')) continue;
      copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

function buildIcoFrom256Png(pngBuf) {
  // En-tête ICO standard (6 octets) + entrée ICONDIRENTRY (16 octets) embarquant le PNG 256x256
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type = ICO
  header.writeUInt16LE(1, 4); // count = 1 image

  const entry = Buffer.alloc(16);
  entry.writeUInt8(0, 0); // 0 = 256px width
  entry.writeUInt8(0, 1); // 0 = 256px height
  entry.writeUInt8(0, 2); // palette count
  entry.writeUInt8(0, 3); // reserved
  entry.writeUInt16LE(1, 4); // color planes
  entry.writeUInt16LE(32, 6); // bits per pixel
  entry.writeUInt32LE(pngBuf.length, 8); // image byte size
  entry.writeUInt32LE(header.length + entry.length, 12); // image offset

  return Buffer.concat([header, entry, pngBuf]);
}

function main() {
  if (!fs.existsSync(SITE_SRC)) {
    throw new Error(`Dossier site introuvable: ${SITE_SRC}`);
  }

  fs.rmSync(SITE_DEST, { recursive: true, force: true });
  fs.mkdirSync(SITE_DEST, { recursive: true });

  for (const file of INCLUDE_FILES) {
    const src = path.join(SITE_SRC, file);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(SITE_DEST, file));
    }
  }

  for (const dir of INCLUDE_DIRS) {
    copyRecursive(path.join(SITE_SRC, dir), path.join(SITE_DEST, dir));
  }

  fs.mkdirSync(BUILD_DIR, { recursive: true });
  const iconPngSrc = path.join(SITE_SRC, 'favicon.png');
  if (fs.existsSync(iconPngSrc)) {
    const pngBuf = fs.readFileSync(iconPngSrc);
    fs.writeFileSync(path.join(BUILD_DIR, 'icon.png'), pngBuf);
    fs.writeFileSync(path.join(BUILD_DIR, 'icon.ico'), buildIcoFrom256Png(pngBuf));
  }

  console.log(`BOKK TV Desktop assets prepared in ${SITE_DEST}`);
}

main();

