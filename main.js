const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs'), path = require('path'), https = require('https'), crypto = require('crypto');
const { execFile } = require('child_process');
const { pathToFileURL } = require('url');

const YT_NAME = process.platform === 'win32' ? 'yt-dlp.exe' : process.platform === 'darwin' ? 'yt-dlp_macos' : 'yt-dlp';
let win, yt, cache, ff;
const send = m => win && win.webContents.send('status', m);

function dl(url, dest, cb) {
  https.get(url, { headers: { 'User-Agent': 'BassBox' } }, r => {
    if ([301, 302, 303, 307, 308].includes(r.statusCode)) return dl(r.headers.location, dest, cb);
    if (r.statusCode !== 200) return cb(new Error('HTTP ' + r.statusCode));
    const f = fs.createWriteStream(dest);
    r.pipe(f); f.on('finish', () => f.close(() => cb()));
  }).on('error', cb);
}
// yt-dlp качается при первом запуске и обновляется раз в неделю (SoundCloud иногда меняет API)
const ensureYt = force => new Promise((res, rej) => {
  const fresh = fs.existsSync(yt) && !force && Date.now() - fs.statSync(yt).mtimeMs < 7 * 864e5;
  if (fresh) return res();
  send('Скачиваю модуль поиска (один раз)…');
  dl('https://github.com/yt-dlp/yt-dlp/releases/latest/download/' + YT_NAME, yt, e => {
    if (e) return fs.existsSync(yt) ? res() : rej(e);
    if (process.platform !== 'win32') fs.chmodSync(yt, 0o755);
    res();
  });
});
const run = args => new Promise((res, rej) =>
  execFile(yt, args, { maxBuffer: 1 << 26, windowsHide: true }, (e, out, err) =>
    e ? rej(new Error((err || e.message).slice(-300))) : res(out)));

ipcMain.handle('search', async (_, q) => {
  await ensureYt();
  const go = () => run(['scsearch20:' + q, '--flat-playlist', '-J', '--no-warnings']);
  let out;
  try { out = await go(); } catch (e) { await ensureYt(true); out = await go(); }
  return (JSON.parse(out).entries || []).map(e => ({
    title: e.title, by: e.uploader || '', dur: e.duration || 0, url: e.url || e.webpage_url
  }));
});

ipcMain.handle('fetch', async (_, url) => {
  if (!/^https:\/\/(api\.)?soundcloud\.com\//.test(url)) throw new Error('Неверная ссылка');
  const h = crypto.createHash('md5').update(url).digest('hex');
  const find = () => fs.readdirSync(cache).find(f => f.startsWith(h + '.') && !f.endsWith('.part'));
  let f = find();
  if (!f) {
    await ensureYt();
    await run(['-f', 'http_mp3_1_0/http_mp3/bestaudio', '-x', '--audio-format', 'mp3',
      '--ffmpeg-location', ff, '-o', path.join(cache, h + '.%(ext)s'), '--no-playlist', '--no-warnings', url]);
    f = find();
  }
  if (!f) throw new Error('Не удалось загрузить трек');
  return pathToFileURL(path.join(cache, f)).href;
});

app.whenReady().then(() => {
  yt = path.join(app.getPath('userData'), YT_NAME);
  cache = path.join(app.getPath('userData'), 'cache');
  fs.mkdirSync(cache, { recursive: true });
  ff = require('ffmpeg-static').replace('app.asar', 'app.asar.unpacked');
  win = new BrowserWindow({
    width: 980, height: 760, backgroundColor: '#0b0a10', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true,
      webSecurity: false, autoplayPolicy: 'no-user-gesture-required' }
  });
  win.loadFile('index.html');
});
app.on('window-all-closed', () => app.quit());
