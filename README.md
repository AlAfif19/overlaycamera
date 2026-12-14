# Photo Tracer

PWA gratis yang menumpuk foto referensi transparan di atas live kamera HP, agar pose, angle, dan komposisinya bisa ditiru dengan tepat. Semuanya berjalan di browser: tanpa backend, tanpa upload, biaya Rp0.

## Fitur

| ID | Fitur | Status |
| --- | --- | --- |
| F1–F7 (MVP) | Kamera live, pilih referensi, opacity, geser/pinch/rotasi, jepret sesuai framing layar, simpan/bagikan, PWA + offline | ✅ |
| F8–F12 (v1.1) | Ganti kamera depan/belakang, mode sketsa + invert, grid rule of thirds, kunci overlay, flip | ✅ |
| F13–F15 (nanti) | Ingat sesi terakhir (IndexedDB), layar tetap menyala (Wake Lock), zoom kamera & senter | ✅ (otomatis disembunyikan jika HP tidak mendukung) |

Tambahan di luar PRD:

- **Pengaturan kamera** (ikon slider di kanan atas): timer 3/5/10 detik, rasio foto (penuh, 4:3, 16:9, 1:1), resolusi (720p/1080p/4K/Maks), frame rate (30/60/Maks), kualitas foto (JPEG 92%, JPEG 100%, PNG), mirror hasil kamera depan, suara jepret, dan grid. Resolusi dan FPS yang benar-benar aktif ditampilkan di sana.
- **Jepret otomatis** (ikon target di kanan atas): foto diambil sendiri saat kamera sudah sesuai dengan referensi. Pill di atas panel dan cincin di shutter menunjukkan persentase kecocokan. Sensitivitas Longgar/Normal/Ketat diatur di Pengaturan. Cara kerjanya dijelaskan di bagian [Jepret otomatis](#jepret-otomatis).
- **Eksposur (EV)** muncul di panel jika HP mendukung (umumnya Chrome Android).
- **Panel kontrol bisa ditutup/dibuka** lewat tombol panah di atas panel.
- Kamera depan: secara default hasil foto **sama seperti di layar** (ter-mirror). Matikan “Mirror hasil kamera depan” untuk hasil tanpa mirror.

Di desktop: tombol panah untuk menggeser, `+`/`-` untuk zoom, `[` `]` untuk rotasi, scroll untuk zoom, Shift+scroll untuk rotasi.

## Jepret otomatis

Analisis berjalan sekitar 8–10 kali per detik di Web Worker ([js/vision.js](js/vision.js)), pada salinan kecil (sisi pendek 128 px) dari tampilan kamera dan referensi yang digambar persis sesuai posisi, zoom, rotasi, dan flip-nya di layar:

1. **Noise**: tingkat noise kamera diukur (metode Immerkær), lalu dihaluskan dengan Gaussian blur 1–3 kali sesuai tingkat noise. Referensi diberi penghalusan yang sama agar skala tepinya setara.
2. **Cahaya**: normalisasi kontras lokal (rata-rata nol, varians satu per jendela 13×13 px), sehingga terang/gelap, eksposur, dan gradien bayangan tidak memengaruhi hasil.
3. **Tepi**: Sobel, lalu Canny (non-maximum suppression dan hysteresis dengan ambang adaptif).
4. **Skor kecocokan** (masing-masing dikoreksi terhadap kecocokan kebetulan):
   - kecocokan tepi dengan *chamfer distance* (toleran terhadap selisih beberapa piksel), F1 dari presisi dan recall;
   - koherensi arah gradien (tidak terpengaruh polaritas terang/gelap);
   - korelasi silang ternormalisasi (NCC) dari luminans yang sudah dinormalisasi.
5. **Syarat jepret**: skor (dihaluskan) ≥ ambang sensitivitas, cahaya tidak terlalu gelap atau terang, dan HP stabil. Gerakan diukur sebagai perkiraan pergeseran dalam piksel antar-analisis. Semua syarat harus terpenuhi terus-menerus selama 0,7 detik.

Kalibrasi pada scene sintetis (lihat [tests/vision.test.mjs](tests/vision.test.mjs)):

| Kondisi | Skor |
| --- | --- |
| Cocok, dengan cahaya, gamma, dan noise berbeda, gelap, atau bergradien | 0,84–0,99 |
| Meleset 2 px (analisis) | 0,69–0,85 |
| Meleset 6 px | ≤ 0,58 |
| Scene berbeda atau dinding polos | ≤ 0,05 |

Ambang: Longgar 0,55 · Normal 0,68 · Ketat 0,80.

## Menjalankan secara lokal

Butuh Node.js 20+. Tidak ada dependency yang perlu di-install.

```bash
npm run dev     # http://127.0.0.1:5173, memakai header yang sama dengan vercel.json
npm test        # unit test (geometri crop/gestur, sketsa, aset offline, i18n, header)
npm run icons   # buat ulang icons/*.png
```

Kamera hanya jalan lewat HTTPS atau `localhost`. Untuk uji di HP:

- **Android:** sambungkan USB, buka `chrome://inspect` → *Port forwarding* `5173 → localhost:5173`, lalu buka `http://localhost:5173` di HP.
- **iPhone / semua HP:** push ke branch lain, lalu pakai *preview URL* HTTPS dari Vercel.

## Deploy ke Vercel

1. Login ke [vercel.com](https://vercel.com) memakai akun GitHub.
2. **Add New… → Project**, pilih repo `overlaycamera`, lalu **Import**.
3. *Framework Preset*: **Other**. Kosongkan *Build Command* dan *Output Directory* (situs statis dari root).
4. Klik **Deploy**. Aplikasi bisa langsung diakses di `https://<nama-proyek>.vercel.app`.
5. Setiap push ke `main` otomatis masuk production, dan branch lain mendapat preview URL sendiri.

`vercel.json` mengatur CSP ketat, `Permissions-Policy: camera=(self)`, dan `no-cache` untuk `sw.js`. `.vercelignore` mencegah `scripts/`, `tests/`, dan file dev lain ikut ter-deploy.

### Merilis versi baru

Naikkan `VERSION` di [sw.js](sw.js) setiap rilis. Jika tidak, HP yang sudah pernah membuka aplikasi akan tetap memakai file lama dari cache. Pengguna akan melihat banner “Versi baru tersedia”.

Jika menambah file JS/CSS/ikon, tambahkan juga ke `ASSETS` di `sw.js`. `npm test` akan gagal kalau ada yang terlewat.

## Struktur

```
index.html            layar utama (3 layer: kamera, overlay, kontrol)
privacy.html          kebijakan privasi
manifest.webmanifest  PWA manifest
sw.js                 service worker (precache, cache-first)
vercel.json           header keamanan
css/style.css
js/
  main.js       inisialisasi dan event UI
  camera.js     getUserMedia, switch kamera, zoom/torch
  overlay.js    opacity, geser/zoom/rotasi, kunci, flip, sketsa
  capture.js    crop sesuai layar, ImageCapture, share/unduh
  sketch.js     deteksi tepi Sobel + invert
  storage.js    IndexedDB untuk sesi terakhir
  geometry.js   matematika crop & gestur (pure, dites)
  i18n.js       semua teks UI (tambah bahasa di sini)
  pwa.js        registrasi SW + banner update
  platform.js   deteksi iOS/Android/standalone
  wakelock.js   Screen Wake Lock
icons/          dibuat oleh scripts/gen-icons.mjs
scripts/        dev server & generator ikon (tidak di-deploy)
tests/          node:test (tidak di-deploy)
```

## Keputusan untuk pertanyaan terbuka PRD

| Pertanyaan | Keputusan sementara | Cara mengubah |
| --- | --- | --- |
| HTML murni atau Vite + TS? | HTML/JS murni (ES modules), tanpa build | — |
| Analytics? | Tidak ada sama sekali | Jika perlu, Vercel Web Analytics tanpa cookie (CSP `connect-src` perlu disesuaikan) |
| Format foto | JPEG kualitas 0.92 | `JPEG_QUALITY` di `js/capture.js` |
| Bahasa | Indonesia; teks dipisah di `js/i18n.js` | Tambahkan blok `en` di `STRINGS` |
| Nama/subdomain | “Photo Tracer” | `manifest.webmanifest`, `<title>` |

## Checklist uji perangkat (kriteria penerimaan MVP)

Uji di minimal satu HP Android dan satu iPhone fisik:

- [ ] Link HTTPS dibuka, izin kamera diminta, dan kamera belakang tampil fullscreen
- [ ] Izin ditolak memunculkan pesan dan langkah mengaktifkan, bukan layar hitam
- [ ] Foto galeri tampil sebagai overlay, dan slider mengubah opacity secara real-time
- [ ] Overlay bisa digeser, di-zoom, diputar, dan di-reset
- [ ] Hasil jepretan tanpa overlay, dengan framing sama seperti di layar
- [ ] iPhone: tersimpan ke Photos lewat “Simpan / Bagikan” → “Simpan Gambar”
- [ ] Android: tersimpan ke galeri (share) atau folder Download (“Unduh”)
- [ ] Bisa di-install ke home screen dan tetap terbuka saat mode pesawat
- [ ] Tab Network di DevTools: tidak ada request yang membawa foto
- [ ] iOS: kamera juga menyala dalam mode standalone (setelah di-install)
- [ ] Android (Chrome): hasil `ImageCapture.takePhoto()` framing-nya sama dengan preview. Jika ada HP yang meleset, matikan dengan mengembalikan `null` di awal `takeStill()` (`js/capture.js`)
