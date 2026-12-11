'use strict';
// Renders build/icon.png (1024x1024) from the character SVG.
//   npx electron scripts/make-icon.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const SIZE = 1024;
// Draw the same doodle hamster the app uses.
const Hamster = require('../src/renderer/hamster.js');
const inner = Hamster.buildSVG(0).replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 120 120">
  <rect x="7" y="7" width="106" height="106" rx="25" fill="#fbeedb" transform="translate(2.5 2.5)"/>
  <rect x="7" y="7" width="106" height="106" rx="25" fill="#fffaf1" stroke="#1d1a1a" stroke-width="2.4"/>
  <g transform="translate(10 6) scale(0.84)">${inner}</g>
</svg>`;

app.disableHardwareAcceleration();
app.whenReady().then(() => {
  const win = new BrowserWindow({
    width: SIZE, height: SIZE, show: false, transparent: true, frame: false,
    useContentSize: true, webPreferences: { offscreen: true },
  });
  win.webContents.setFrameRate(1);
  let done = false;
  win.webContents.on('paint', (_e, _dirty, image) => {
    if (done || image.getSize().width < SIZE) return;
    done = true;
    const out = path.join(__dirname, '..', 'build', 'icon.png');
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, image.toPNG());
    console.log('wrote', out, image.getSize());
    app.quit();
  });
  const html = `<html><body style="margin:0;background:transparent">${svg}</body></html>`;
  win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
});
