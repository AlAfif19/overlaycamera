# PRD Photo Tracer — PWA kamera overlay

Dec 13, 2026 · @me

## Ringkasan

Photo Tracer adalah aplikasi web (PWA) gratis yang menumpuk foto referensi transparan di atas tampilan live kamera HP. Dengan begitu, pengguna bisa meniru pose, angle, dan komposisi sebuah foto dengan tepat. Semua proses berjalan di browser tanpa server, lalu di-deploy ke Vercel dengan biaya Rp0.

**Masalah:** untuk meniru foto referensi, orang harus bolak-balik antara galeri dan kamera sambil mengira-ngira posisi. Aplikasi overlay yang ada di store umumnya harus di-install, berbayar, atau penuh iklan.

**Solusi:** cukup buka satu link, pilih foto referensi, atur transparansinya, lalu jepret. Tidak perlu install, daftar akun, maupun upload ke server.

## Tujuan dan non-tujuan

Target utamanya adalah MVP yang bisa dipakai lewat satu link, berjalan di Android dan iPhone, dengan biaya operasional Rp0.

**Tujuan**

- Pengguna bisa mengambil foto dengan bantuan overlay referensi dalam waktu kurang dari 30 detik sejak link dibuka.
- Berjalan di Chrome Android dan Safari iOS, serta bisa di-install ke home screen (PWA).
- Foto referensi dan hasil jepretan tidak pernah meninggalkan HP pengguna.
- Biaya hosting, domain, dan backend Rp0.

**Non-tujuan (di luar cakupan versi awal)**

- Akun pengguna, login, dan penyimpanan cloud.
- Galeri atau feed sosial di dalam aplikasi.
- Rilis di Play Store atau App Store.
- Perekaman video dan pengeditan foto lanjutan (filter, retouch).

**Prinsip zero-cost:** tanpa backend, tanpa database, tanpa API berbayar. Hanya file statis (HTML, CSS, JS) yang di-hosting di Vercel.

## Target pengguna dan use case

Pengguna utama adalah orang yang ingin meniru foto yang sudah ada menggunakan kamera HP biasa.

| Pengguna | Use case | Fitur yang paling dibutuhkan |
| --- | --- | --- |
| Pengguna media sosial | Meniru pose dan gaya foto dari Instagram atau Pinterest | Overlay + opacity, mode sketsa |
| Fotografer pemula / content creator | Mengulang komposisi dan angle yang sama untuk satu seri konten | Grid, geser/zoom referensi |
| Pemilik UMKM / jualan online | Foto produk dengan posisi yang konsisten di setiap katalog | Kunci posisi referensi, kamera belakang |
| Proyek before–after | Memotret ulang lokasi, ruangan, atau objek dari titik yang sama | Opacity tinggi, simpan posisi overlay |
| Ilustrator / seniman | Menjiplak gambar ke kertas lewat layar HP (tracing) | Mode sketsa, kunci layar, kecerahan |

## Kebutuhan fungsional

MVP terdiri dari 7 fitur P0. Ketujuhnya harus jalan sebelum link dibagikan ke publik. Fitur P1 dan P2 ditambahkan bertahap setelah MVP dipakai.

| ID | Fitur | Perilaku yang diharapkan | Prioritas |
| --- | --- | --- | --- |
| F1 | Kamera live | Kamera belakang menyala otomatis (`facingMode: environment`), tampil fullscreen. Jika izin ditolak, muncul pesan dan cara mengaktifkannya. | P0 · MVP |
| F2 | Pilih foto referensi | Ambil foto dari galeri atau file manager. Dimuat lokal dengan `URL.createObjectURL`, tanpa upload. | P0 · MVP |
| F3 | Slider opacity | Mengatur transparansi referensi 0–100% secara real-time. Default 50%. | P0 · MVP |
| F4 | Geser, pinch-zoom, rotasi referensi | Satu jari untuk menggeser, dua jari untuk zoom dan rotasi. Ada tombol reset posisi. | P0 · MVP |
| F5 | Jepret foto | Menyalin frame kamera ke `<canvas>` tanpa overlay, dengan crop yang sama seperti di layar (sesuai yang terlihat). | P0 · MVP |
| F6 | Simpan ke galeri | iOS dan Android modern: Web Share API (`navigator.share` dengan file), lalu “Simpan Gambar”. Fallback: unduh lewat `<a download>`. | P0 · MVP |
| F7 | Install sebagai PWA + offline | Ada manifest dan service worker. Bisa “Add to Home Screen”, terbuka fullscreen, tetap jalan tanpa internet setelah kunjungan pertama. | P0 · MVP |
| F8 | Switch kamera depan/belakang | Tombol untuk berganti kamera. Preview kamera depan di-mirror, hasil foto tidak. | P1 · v1.1 |
| F9 | Mode sketsa (garis tepi) | Mengubah referensi menjadi garis hitam/putih (edge detection di canvas), plus opsi invert. | P1 · v1.1 |
| F10 | Grid rule of thirds | Toggle garis bantu 3×3 di atas kamera. Tidak ikut tersimpan di hasil foto. | P1 · v1.1 |
| F11 | Kunci overlay | Mengunci posisi referensi agar tidak tergeser tanpa sengaja saat memotret. | P1 · v1.1 |
| F12 | Flip referensi | Membalik referensi secara horizontal, berguna untuk selfie atau pose cermin. | P1 · v1.1 |
| F13 | Ingat sesi terakhir | Foto referensi, opacity, dan posisi terakhir disimpan di IndexedDB lalu dipulihkan saat aplikasi dibuka lagi. | P2 · Nanti |
| F14 | Layar tetap menyala | Memakai Screen Wake Lock API selama kamera aktif. | P2 · Nanti |
| F15 | Zoom kamera dan senter | Memakai `applyConstraints` (zoom, torch) jika HP mendukung. Jika tidak, tombolnya disembunyikan. | P2 · Nanti |

## Alur pengguna dan susunan layar

Seluruh aplikasi berupa satu layar fullscreen berisi tiga layer bertumpuk. Kontrol diletakkan di bagian bawah agar mudah dijangkau ibu jari.

&#91;embedded content: susunan layar · 3 layer bertumpuk\]

Overlay dan kontrol hanya membantu membidik. Yang disalin ke canvas saat jepret hanyalah frame video.

**Alur utama**

1. Pengguna membuka link (atau ikon di home screen jika sudah di-install).
2. Browser meminta izin kamera, lalu kamera belakang tampil fullscreen.
3. Pengguna menekan “Pilih Referensi” dan memilih foto dari galeri.
4. Pengguna mengatur opacity, menggeser dan men-zoom referensi, lalu bisa menyalakan mode sketsa, grid, atau kunci overlay.
5. Pengguna menekan shutter, lalu pratinjau hasil muncul.
6. Pengguna memilih “Simpan / Bagikan” atau “Ulangi”. Overlay tetap di posisinya untuk jepretan berikutnya.

Pada kunjungan pertama, satu layar singkat menjelaskan alasan aplikasi meminta izin kamera dan menegaskan bahwa foto tidak di-upload.

## Kebutuhan non-fungsional

Tiga hal yang tidak bisa ditawar adalah privasi (tidak ada data yang keluar dari HP), HTTPS (syarat akses kamera), dan dukungan Safari iOS.

| Aspek | Kebutuhan |
| --- | --- |
| Privasi | Tidak ada upload, analytics pihak ketiga, maupun cookie pelacak. Foto hanya ada di memori browser atau IndexedDB. Ada halaman kebijakan privasi singkat. |
| Keamanan | Wajib HTTPS (otomatis dari Vercel). Header `Permissions-Policy: camera=(self)` dan Content-Security-Policy ketat lewat `vercel.json`. |
| Performa | Bundle awal ≤ 150 KB (gzip). Kamera tampil ≤ 2 detik setelah izin diberikan di HP kelas menengah. Overlay digeser dengan `transform` (GPU), bukan `top/left`. |
| Kompatibilitas | Chrome Android 2 versi terakhir, Safari iOS 16+, Samsung Internet. Desktop (Chrome/Edge/Firefox) didukung sebagai bonus. |
| Khusus iOS | `<video playsinline muted autoplay>`. Simpan foto lewat Web Share API karena `download` tidak menyimpan ke Photos. Akses kamera diuji juga dalam mode standalone (setelah di-install). |
| Offline | Service worker menyimpan cache semua aset statis (cache-first). Aplikasi tetap bisa dibuka tanpa sinyal setelah kunjungan pertama. |
| Aksesibilitas | Tombol minimal 44×44 px, berlabel `aria-label`, kontras teks cukup di atas feed kamera (panel semi-transparan gelap). |
| Bahasa | Antarmuka berbahasa Indonesia. Teks disimpan terpisah agar mudah ditambah bahasa Inggris. |
| Kualitas kode | Lighthouse Performance dan Best Practices ≥ 90. Bisa di-install menurut panel Application di Chrome DevTools. Tidak ada error di console pada alur utama. |

## Arsitektur teknis dan stack

Arsitekturnya 100% statis. Vercel hanya mengirim file HTML, CSS, dan JS, sedangkan seluruh logika kamera dan foto berjalan di browser HP.

&#91;embedded content: arsitektur · statis, tanpa backend\]

Karena server tidak pernah menerima foto, aplikasi tidak memerlukan backend, database, maupun biaya server.

| Lapisan | Pilihan | Alasan |
| --- | --- | --- |
| Bahasa | HTML, CSS, JavaScript (ES modules); opsional Vite + TypeScript | Tanpa framework, bundle kecil dan cepat dimuat |
| Gestur | Pointer Events bawaan browser | Satu API untuk sentuh dan mouse, tanpa library tambahan |
| Mode sketsa | Canvas 2D + filter Sobel sederhana di JS | Ringan; OpenCV.js berukuran beberapa MB, terlalu berat untuk MVP |
| Offline | Service worker manual (atau `vite-plugin-pwa` jika memakai Vite) | Cache aset statis, syarat agar bisa di-install |
| Penyimpanan lokal | IndexedDB | Bisa menyimpan file gambar (Blob) untuk fitur ingat sesi |
| Hosting | Vercel Hobby | Gratis, HTTPS otomatis, deploy otomatis dari GitHub |
| Repo | GitHub | Gratis, terintegrasi langsung dengan Vercel |

**Struktur folder**

```
photo-tracer/
├── index.html
├── privacy.html
├── manifest.webmanifest
├── sw.js
├── vercel.json
├── css/
│   └── style.css
├── js/
│   ├── main.js       # inisialisasi dan event UI
│   ├── camera.js     # getUserMedia, switch kamera, zoom/torch
│   ├── overlay.js    # opacity, geser/zoom/rotasi, kunci, flip
│   ├── capture.js    # canvas, crop sesuai layar, simpan/share
│   ├── sketch.js     # edge detection dan invert
│   └── storage.js    # IndexedDB untuk sesi terakhir
└── icons/
    ├── icon-192.png
    ├── icon-512.png
    └── maskable-512.png
```

## Deployment di Vercel dan biaya

Aplikasi di-deploy sebagai situs statis di Vercel paket Hobby. Total biayanya Rp0 selama aplikasi dipakai untuk keperluan pribadi dan non-komersial.

**Langkah deploy**

1. Buat repo GitHub `photo-tracer` lalu push isi proyek.
2. Di dashboard Vercel: Add New → Project → Import repo tersebut. Pilih preset “Other” untuk HTML murni, atau “Vite” jika memakai Vite.
3. Klik Deploy. Aplikasi langsung bisa diakses di `photo-tracer.vercel.app` (atau nama lain jika sudah dipakai orang) dengan HTTPS aktif otomatis.
4. Setiap push ke `main` otomatis deploy ke production. Branch lain mendapat preview URL sendiri, cocok untuk uji kamera langsung di HP sebelum rilis.

**Konfigurasi `vercel.json`**

```json
{
  "headers": [
    {
      "source": "/(.*)",
      "headers": [
        { "key": "Permissions-Policy", "value": "camera=(self)" },
        { "key": "X-Content-Type-Options", "value": "nosniff" },
        { "key": "Referrer-Policy", "value": "no-referrer" }
      ]
    },
    {
      "source": "/sw.js",
      "headers": [
        { "key": "Cache-Control", "value": "no-cache" }
      ]
    }
  ]
}
```

`sw.js` diberi `no-cache` agar versi baru service worker langsung terdeteksi setiap kali deploy.

**Rincian biaya**

| Komponen | Layanan | Biaya |
| --- | --- | --- |
| Hosting + CDN | Vercel Hobby | Rp0 |
| Domain | Subdomain `*.vercel.app` | Rp0 |
| Sertifikat HTTPS | Otomatis dari Vercel | Rp0 |
| Repo + CI/CD | GitHub + integrasi Git Vercel | Rp0 |
| Backend / database / storage | Tidak ada (semua proses di HP) | Rp0 |
| **Total** |  | **Rp0** |

**Batasan paket Hobby:** Vercel membatasi Hobby untuk penggunaan pribadi non-komersial ([fair use guidelines](https://vercel.com/docs/limits/fair-use-guidelines)). Jika nanti aplikasi dipasangi iklan, dijual, atau dipakai untuk bisnis, harus upgrade ke Pro atau pindah ke hosting statis lain. Vercel juga bisa menjeda akun Hobby yang melewati batas pemakaian ([Hobby plan](https://vercel.com/docs/plans/hobby)). Untuk situs statis sekecil ini, batas itu kecil kemungkinannya tercapai.

## Metrik keberhasilan dan kriteria penerimaan

MVP dianggap selesai jika semua kriteria di bawah lolos pada minimal satu HP Android dan satu iPhone fisik, bukan hanya di emulator.

**Metrik**

| Metrik | Target | Cara ukur |
| --- | --- | --- |
| Waktu dari buka link sampai foto pertama tersimpan | ≤ 30 detik | Uji manual dengan 5 orang |
| Waktu sampai kamera tampil setelah izin diberikan | ≤ 2 detik | Uji manual, HP kelas menengah |
| Tingkat keberhasilan simpan foto | 100% di Android dan iOS yang didukung | Checklist uji perangkat |
| Skor Lighthouse Performance | ≥ 90 (mobile) | Chrome DevTools |
| Biaya bulanan | Rp0 | Dashboard Vercel |

**Kriteria penerimaan MVP**

- [ ] Link HTTPS dibuka, izin kamera diminta, dan kamera belakang tampil fullscreen.
- [ ] Izin ditolak memunculkan pesan yang jelas, bukan layar hitam.
- [ ] Foto dari galeri tampil sebagai overlay, dan slider mengubah opacity secara real-time.
- [ ] Overlay bisa digeser, di-zoom, dan di-reset dengan gestur jari.
- [ ] Hasil jepretan hanya berisi gambar kamera, tanpa overlay, dengan framing sama seperti di layar.
- [ ] Di iPhone, hasil foto bisa disimpan ke Photos lewat menu share.
- [ ] Di Android, hasil foto tersimpan ke galeri atau folder Download.
- [ ] Aplikasi bisa di-install ke home screen dan tetap terbuka saat mode pesawat aktif.
- [ ] Tidak ada request jaringan yang membawa foto (diverifikasi lewat tab Network di DevTools).

## Risiko dan mitigasi

Risiko terbesar ada di perilaku Safari iOS, karena kamera dan penyimpanan file di sana paling sering berbeda dari Android.

| Risiko | Dampak | Mitigasi |
| --- | --- | --- |
| Safari iOS tidak menyimpan hasil `download` ke Photos | Pengguna iPhone tidak bisa menyimpan foto | Web Share API dengan `File` sebagai jalur utama. Fallback: tampilkan gambar dengan petunjuk “tekan lama → Simpan”. |
| Izin kamera di PWA standalone iOS diminta ulang atau gagal | Kamera tidak menyala setelah di-install | Uji khusus mode standalone. Tampilkan tombol “Buka di Safari” jika gagal. |
| Hasil foto tidak sama dengan yang terlihat karena `object-fit: cover` memotong video | Framing hasil meleset dari overlay | Hitung area crop dari rasio video dan layar, lalu gambar ke canvas dengan `drawImage` sembilan argumen. |
| Resolusi `getUserMedia` rendah (sering 640×480 default) | Hasil foto buram | Minta `width: { ideal: 1920 }`, `height: { ideal: 1080 }`. Jika didukung, pakai `ImageCapture.takePhoto()`. |
| Foto referensi besar (12 MP+) membuat HP lambat | Gestur patah-patah, tab crash | Perkecil referensi ke maksimal sisi 1600 px lewat canvas sebelum ditampilkan. |
| Service worker menyajikan versi lama setelah deploy | Bug lama tetap muncul | Versi cache di-bump tiap rilis, `sw.js` diberi `no-cache`, tampilkan banner “Versi baru tersedia”. |
| Ketentuan Vercel Hobby (non-komersial) berubah atau dilanggar jika aplikasi dimonetisasi | Akun dijeda atau proyek dimatikan | Tetap non-komersial di v1. Situs statis mudah dipindah ke hosting statis lain tanpa ubah kode. |

## Milestone

Pengembangan dibagi menjadi empat fase. Link baru dibagikan ke publik setelah Gerbang 2, yaitu saat semua kriteria penerimaan MVP lolos.

&#91;embedded content: roadmap · 4 fase, 3 gerbang\]

Setiap fase hanya dimulai setelah gerbang sebelumnya lolos. Tanggal belum ditentukan dan bisa diisi setelah tahap setup selesai.

## Pertanyaan terbuka

- [ ] Nama final aplikasi dan subdomain Vercel yang akan dipakai?
- [ ] HTML/JS murni atau Vite + TypeScript? (Vite memudahkan build dan modul, HTML murni paling sederhana.)
- [ ] Perlu analytics tanpa cookie (misalnya Vercel Web Analytics) untuk mengukur jumlah pengguna, atau tetap tanpa analytics sama sekali?
- [ ] Format simpan hasil foto: JPEG (lebih kecil) atau PNG (lossless)?
- [ ] Apakah ada rencana monetisasi? Jika ya, paket Vercel Hobby tidak lagi memenuhi syarat.
- [ ] Antarmuka cukup bahasa Indonesia, atau perlu bahasa Inggris sejak MVP?
