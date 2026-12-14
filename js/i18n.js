// UI strings, kept apart from markup and logic so another language (e.g. `en`)
// can be added by copying the `id` block. Lists (arrays) are read with tList().

export const STRINGS = {
  id: {
    'loading': 'Menyalakan kamera…',

    'onboard.title': 'Tiru foto dengan tepat',
    'onboard.lead':
      'Tumpuk foto referensi transparan di atas kamera, lalu samakan pose, angle, dan komposisinya.',
    'onboard.camera': 'Izin kamera dipakai untuk menampilkan live preview dan mengambil foto.',
    'onboard.privacy':
      'Semua diproses di HP kamu. Foto referensi dan hasil jepretan tidak pernah di-upload.',
    'onboard.start': 'Izinkan Kamera',
    'onboard.privacyLink': 'Baca kebijakan privasi',

    'top.privacy': 'Kebijakan privasi',
    'top.grid': 'Grid rule of thirds',
    'top.torch': 'Senter',
    'top.timer': 'Timer',
    'top.auto': 'Jepret otomatis',
    'top.settings': 'Pengaturan kamera',

    'panel.label': 'Kontrol kamera',
    'panel.collapse': 'Sembunyikan kontrol',
    'panel.expand': 'Tampilkan kontrol',
    'ref.tools': 'Pengaturan referensi',
    'ref.opacity': 'Transparansi',
    'ref.sketch': 'Mode sketsa',
    'ref.invert': 'Garis putih (invert)',
    'ref.flip': 'Balik horizontal',
    'ref.lock': 'Kunci posisi referensi',
    'ref.reset': 'Reset posisi',
    'ref.clear': 'Hapus referensi',
    'ref.pick': 'Pilih Referensi',
    'ref.change': 'Ganti',
    'ref.loadFailed': 'Foto tidak bisa dibuka. Coba foto lain.',
    'ref.notImage': 'File yang dipilih bukan gambar.',
    'ref.cleared': 'Referensi dihapus',
    'ref.locked': 'Posisi referensi dikunci',
    'ref.unlocked': 'Kunci dibuka',

    'camera.zoom': 'Zoom kamera',
    'camera.switch': 'Ganti kamera depan/belakang',
    'camera.shutter': 'Ambil foto',
    'camera.torchFailed': 'Senter tidak bisa dinyalakan',
    'camera.exposure': 'Eksposur',

    'auto.on': 'Jepret otomatis aktif. Samakan kamera dengan referensi.',
    'auto.off': 'Jepret otomatis mati',
    'auto.unsupported': 'Jepret otomatis tidak didukung di browser ini',
    'auto.noref': 'Pilih referensi dulu',
    'auto.small': 'Perbesar referensi di layar',
    'auto.dark': 'Terlalu gelap, tambah cahaya',
    'auto.bright': 'Terlalu terang, kurangi cahaya',
    'auto.moving': 'Tahan HP agar stabil · {p}%',
    'auto.low': 'Samakan dengan referensi · {p}%',
    'auto.hold': 'Pas! Tahan… {p}%',

    'timer.off': 'Timer mati',
    'timer.set': 'Timer {s} detik',
    'timer.cancel': 'Batalkan timer',

    'settings.title': 'Pengaturan',
    'settings.close': 'Tutup pengaturan',
    'settings.timer': 'Timer',
    'settings.off': 'Mati',
    'settings.auto': 'Sensitivitas jepret otomatis',
    'settings.autoLoose': 'Longgar',
    'settings.autoNormal': 'Normal',
    'settings.autoStrict': 'Ketat',
    'settings.autoHint':
      'Foto diambil otomatis saat kamera cocok dengan referensi, cahaya cukup, dan HP stabil. Ketat = posisi harus lebih presisi.',
    'settings.aspect': 'Rasio foto',
    'settings.aspectFull': 'Penuh',
    'settings.resolution': 'Resolusi kamera',
    'settings.fps': 'Frame rate',
    'settings.max': 'Maks',
    'settings.qualityHint':
      'Maks memakai resolusi dan frame rate tertinggi yang didukung kamera HP. Tidak semua HP sanggup resolusi tertinggi dan 60 fps sekaligus.',
    'settings.active': 'Kamera aktif: {w}×{h} · {fps} fps',
    'settings.activeNoFps': 'Kamera aktif: {w}×{h}',
    'settings.format': 'Kualitas foto',
    'settings.formatHigh': 'Tinggi',
    'settings.formatMax': 'Maksimal',
    'settings.formatHint': 'Tinggi = JPEG 92%, Maksimal = JPEG 100%, PNG = tanpa kompresi (file paling besar).',
    'settings.mirror': 'Mirror hasil kamera depan',
    'settings.mirrorHint': 'Hasil foto sama persis dengan yang terlihat di layar.',
    'settings.sound': 'Suara jepret & timer',

    'capture.failed': 'Gagal mengambil foto. Coba lagi.',

    'preview.title': 'Hasil foto',
    'preview.alt': 'Pratinjau hasil jepretan',
    'preview.retake': 'Ulangi',
    'preview.share': 'Simpan / Bagikan',
    'preview.save': 'Simpan',
    'preview.download': 'Unduh',
    'preview.hintLongPress': 'Tekan lama foto di atas, lalu pilih “Simpan ke Foto”.',
    'preview.downloaded': 'Foto disimpan ke folder Download',
    'preview.saveFailed': 'Gagal menyimpan foto.',

    'error.retry': 'Coba lagi',
    'error.openSafari': 'Buka di Safari',
    'error.stepsTitle': 'Cara mengaktifkan:',
    'error.standalone':
      'Jika kamera tetap tidak menyala di aplikasi yang di-install, buka Photo Tracer lewat Safari.',
    'error.denied.title': 'Akses kamera ditolak',
    'error.denied.body':
      'Photo Tracer butuh kamera untuk menampilkan live preview. Foto tidak pernah di-upload.',
    'error.denied.android': [
      'Ketuk ikon pengaturan di sebelah kiri alamat situs.',
      'Pilih Izin → Kamera → Izinkan.',
      'Kembali ke sini lalu ketuk “Coba lagi”.',
    ],
    'error.denied.ios': [
      'Ketuk ikon “aA” di bilah alamat Safari.',
      'Pilih Pengaturan Situs Web → Kamera → Izinkan.',
      'Atau buka Pengaturan → Safari → Kamera → Izinkan, lalu ketuk “Coba lagi”.',
    ],
    'error.denied.desktop': [
      'Klik ikon kamera atau gembok di bilah alamat.',
      'Izinkan akses kamera untuk situs ini.',
      'Klik “Coba lagi”.',
    ],
    'error.notfound.title': 'Kamera tidak ditemukan',
    'error.notfound.body': 'Pastikan perangkat punya kamera dan kamera tidak dinonaktifkan.',
    'error.inuse.title': 'Kamera sedang dipakai',
    'error.inuse.body': 'Tutup aplikasi lain yang sedang memakai kamera, lalu coba lagi.',
    'error.insecure.title': 'Butuh koneksi aman',
    'error.insecure.body': 'Kamera hanya bisa dipakai lewat HTTPS. Buka aplikasi lewat alamat https://.',
    'error.unsupported.title': 'Browser tidak didukung',
    'error.unsupported.body': 'Gunakan Chrome, Safari, atau Samsung Internet versi terbaru.',
    'error.unknown.title': 'Kamera gagal dinyalakan',
    'error.unknown.body': 'Terjadi kesalahan saat menyalakan kamera. Coba lagi.',

    'update.text': 'Versi baru tersedia.',
    'update.reload': 'Muat ulang',
    'update.dismiss': 'Tutup',
  },
};

const FALLBACK = 'id';

function detectLang() {
  const preferred = globalThis.navigator?.languages ?? [globalThis.navigator?.language ?? FALLBACK];
  for (const tag of preferred) {
    const base = String(tag).toLowerCase().split('-')[0];
    if (STRINGS[base]) return base;
  }
  return FALLBACK;
}

export const lang = detectLang();

function lookup(key) {
  return STRINGS[lang][key] ?? STRINGS[FALLBACK][key];
}

/** Translated string; `{name}` placeholders are filled from params. */
export function t(key, params = {}) {
  const value = lookup(key);
  if (typeof value !== 'string') return key;
  return value.replace(/\{(\w+)\}/g, (m, name) => (name in params ? String(params[name]) : m));
}

/** Translated list of strings (e.g. steps). */
export function tList(key) {
  const value = lookup(key);
  return Array.isArray(value) ? value : [];
}

/** Fills [data-i18n] (text), [data-i18n-aria] (aria-label + title) and [data-i18n-alt]. */
export function applyTranslations(root = document) {
  document.documentElement.lang = lang;
  for (const el of root.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of root.querySelectorAll('[data-i18n-aria]')) {
    const label = t(el.dataset.i18nAria);
    el.setAttribute('aria-label', label);
    el.title = label;
  }
  for (const el of root.querySelectorAll('[data-i18n-alt]')) el.alt = t(el.dataset.i18nAlt);
}
