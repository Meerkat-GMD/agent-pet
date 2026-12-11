'use strict';
// Renders build/icon.png (1024x1024) from the character SVG.
//   npx electron scripts/make-icon.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const SIZE = 1024;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 120 120">
  <defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#dff3d6"/><stop offset="1" stop-color="#b9e2a8"/></linearGradient></defs>
  <rect x="6" y="6" width="108" height="108" rx="26" fill="url(#bg)"/>
  <g transform="translate(10 8) scale(0.84)" stroke-linejoin="round">
    <ellipse cx="60" cy="112" rx="34" ry="5" fill="#000" opacity=".12"/>
    <path d="M60 30 C59 22 60 16 63 11" fill="none" stroke="#5e9b5a" stroke-width="3" stroke-linecap="round"/>
    <path d="M63 12 C66 3 78 1 83 5 C79 13 70 16 63 12 Z" fill="#8ccf7e" stroke="#4a3a33" stroke-width="2"/>
    <path d="M61 17 C56 10 47 9 43 12 C47 19 55 20 61 17 Z" fill="#8ccf7e" stroke="#4a3a33" stroke-width="2"/>
    <ellipse cx="17" cy="78" rx="7" ry="9" fill="#fff4e6" stroke="#4a3a33" stroke-width="3"/>
    <ellipse cx="103" cy="78" rx="7" ry="9" fill="#fff4e6" stroke="#4a3a33" stroke-width="3"/>
    <ellipse cx="45" cy="106" rx="10" ry="6" fill="#fff4e6" stroke="#4a3a33" stroke-width="3"/>
    <ellipse cx="75" cy="106" rx="10" ry="6" fill="#fff4e6" stroke="#4a3a33" stroke-width="3"/>
    <path d="M18 80 C18 44 38 28 60 28 C82 28 102 44 102 80 C102 100 84 106 60 106 C36 106 18 100 18 80 Z" fill="#fff4e6" stroke="#4a3a33" stroke-width="3"/>
    <ellipse cx="39" cy="81" rx="7" ry="4.5" fill="#ffa3ae" opacity=".65"/>
    <ellipse cx="85" cy="81" rx="7" ry="4.5" fill="#ffa3ae" opacity=".65"/>
    <ellipse cx="48" cy="68" rx="4.5" ry="6" fill="#3a2e2a"/><circle cx="49.6" cy="65.4" r="1.7" fill="#fff"/>
    <ellipse cx="76" cy="68" rx="4.5" ry="6" fill="#3a2e2a"/><circle cx="77.6" cy="65.4" r="1.7" fill="#fff"/>
    <path d="M57 77 Q59.5 80 62 77 Q64.5 80 67 77" fill="none" stroke="#3a2e2a" stroke-width="3" stroke-linecap="round"/>
  </g>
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
