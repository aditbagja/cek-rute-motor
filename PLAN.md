# Rencana Pengembangan: Smart Motor Commute Assistant (Bandung)

Dokumen ini adalah *blueprint* teknis untuk aplikasi web responsif khusus **pengendara sepeda motor** di **Bandung** guna mencari rute pulang-pergi kantor yang **anti-macet**, **tidak memutar terlalu jauh**, menampilkan **kondisi cuaca & risiko banjir** (termasuk titik rawan banjir manual langsung di peta), serta terhubung langsung ke navigasi aplikasi Google Maps di HP.

---

## 1. Tech Stack Ringan & Responsif

Dipilih untuk menjaga ukuran bundle tetap kecil, cepat dimuat di browser HP maupun laptop, serta mematuhi standar modern Google Maps Platform:

| Bagian | Teknologi | Alasan Pemilihan |
| :--- | :--- | :--- |
| **Frontend** | **Vite + React + TypeScript** | Ringan, *build* cepat, tanpa beban SSR berat. |
| **UI & Styling** | **Tailwind CSS + shadcn/ui** (`lucide-react`, `Drawer`/Vaul, `Sonner`) | Komponen *tree-shakable*, tampilan bersih, dan *bottom sheet* (`Drawer`) di HP terasa seperti aplikasi peta native. |
| **Google Maps SDK** | **`@vis.gl/react-google-maps`** | Library React resmi yang direkomendasikan Google Maps Platform (`AdvancedMarkerElement`, `useMapsLibrary('routes')`, `PlaceAutocompleteElement`). |
| **Backend Proxy** | **Node.js + Express** (ringan, 1 file server) | Menangani panggilan REST **Weather API** & **PetaBencana.id** agar bebas blokir CORS browser serta menjaga API Key REST tetap di sisi server. |
| **Penyimpanan Lokal** | **`localStorage`** + **Export/Import JSON** | Menyimpan titik Rumah/Kantor, preferensi *Detour Guard*, dan daftar **Titik Rawan Banjir Manual** tanpa butuh database eksternal. |

---

## 2. Arsitektur Integrasi Google Maps Platform (Zero-Legacy & Patuh ToS)

Seluruh pemanggilan API menggunakan versi modern (tidak menggunakan `Marker`, `DirectionsService`, atau `PlacesService` legacy):

1. **Maps JavaScript API (`@vis.gl/react-google-maps`)**
   - Render peta interaktif penuh (`mapId="DEMO_MAP_ID"`, `language="id"`, `region="ID"`, `internalUsageAttributionIds={["gmp_git_agentskills_v1"]}`).
   - Menampilkan titik Rumah, Kantor, *Via Waypoint* (opsional), serta **Titik Rawan Banjir Manual** menggunakan `AdvancedMarkerElement` + lingkaran radius genangan (`google.maps.Circle`).
2. **Places API (New)**
   - Pencarian alamat/tempat via **`PlaceAutocompleteElement`** (dipasang secara imperatif dengan `useRef` + `useEffect`) dengan bias wilayah Bandung Raya untuk mengisi lokasi Rumah, Kantor, atau tujuan lain.
3. **Routes API via Maps JS SDK (`google.maps.routes.Route.computeRoutes`)**
   - Berjalan melalui infrastruktur aman Maps JS SDK (bebas CORS).
   - Konfigurasi utama untuk motor:
     - `travelMode`: `TWO_WHEELER` (didukung di Indonesia; disertai catatan kecil di UI bahwa rute motor berstatus beta agar tetap patuh rambu lalu lintas).
     - `routingPreference`: `TRAFFIC_AWARE_OPTIMAL`
     - `computeAlternativeRoutes`: `true` (hingga 3 rute alternatif sekaligus)
     - `routeModifiers`: `{ avoidTolls: true, avoidHighways: true }`
     - `extraComputations`: `["TRAFFIC_ON_POLYLINE"]` (untuk mewarnai ruas jalan lancar, melambat, dan macet di peta)
     - Mendukung `departureTime` (simulasi berangkat sekarang atau jam ke depan) serta `intermediates` (`via: true`) jika pengguna ingin memaksa rute melewati titik penghindar tertentu.
4. **Weather API (melalui Backend Proxy `/api/weather`)**
   - Mengambil sampel **3 titik di sepanjang rute** (Awal, Tengah, Tujuan) + titik rawan banjir terdekat jika diperlukan.
   - Menggunakan header `X-Goog-Maps-Solution-ID: gmp_git_agentskills_v1`:
     - `currentConditions:lookup` (kondisi cuaca saat ini + `currentConditionsHistory.qpf` curah hujan 24 jam terakhir).
     - `history/hours:lookup` (riwayat hujan 3–6 jam terakhir untuk mendeteksi potensi genangan pasca-hujan).
     - `forecast/hours:lookup` (dipakai saat pengguna mensimulasikan jam berangkat ke depan).
   - **Cache TTL 15 menit** di memori server per grid koordinat (~1 km) untuk menghemat kuota *Demo Key* / *Free Tier* (mematuhi batas caching maksimal 1 jam pada [Maps Service Specific Terms](https://cloud.google.com/maps-platform/terms/maps-service-terms?utm_campaign=gmp_git_agentskills_v1)).
5. **Google Maps URLs (Gratis & Tanpa Kuota)**
   - Tombol **"Mulai Navigasi di Google Maps"** mengarahkan ke:
     `https://www.google.com/maps/dir/?api=1&travelmode=two-wheeler&dir_action=navigate&origin=...&destination=...&waypoints=...`
   - Saat dibuka di HP, langsung meluncurkan navigasi *turn-by-turn* motor di aplikasi Google Maps.

---

## 3. Fitur Utama & Mekanisme Kerja

### A. Preset Rumah & Kantor + Tukar Arah 1-Klik
- Pengguna menyimpan koordinat **Rumah** dan **Kantor** (via *autocomplete* atau klik peta) satu kali saja.
- Tombol cepat: **`Berangkat (Rumah → Kantor)`** dan **`Pulang (Kantor → Rumah)`**, plus opsi ganti lokasi tujuan sementara kapan saja.

### B. Smart Detour Guard (Anti-Macet Tanpa Memutar Jauh)
Filter lokal (berjalan instan di browser tanpa memanggil ulang API saat slider digeser):
- **Toleransi Tambahan Jarak Maksimal:** Slider `0%` s.d. `+50%` (default: **`+15%`** dari jarak rute terpendek, atau batas absolut dalam km).
- **Minimal Penghematan Waktu:** Slider `0` s.d. `15 menit` (default: **`3 menit`**).
- **Klasifikasi Otomatis Setiap Rute Alternatif:**
  - **Rekomendasi Terbaik:** Aman dari risiko banjir tinggi, paling cepat dalam batas toleransi jarak.
  - **Cepat tapi Memutar Jauh:** Lebih singkat waktunya, tetapi melampaui batas toleransi tambahan jarak Anda.
  - **Padat / Macet:** Rasio `duration` vs `staticDuration` tinggi.
  - **Waspada Banjir / Genangan:** Melewati titik rawan banjir saat kondisi hujan / pasca-hujan deras, atau dekat laporan banjir aktif.

### C. Titik Rawan Banjir Manual Langsung di Peta + Deteksi 3 Lapis
1. **Lapis 1 — Titik Rawan Banjir Pribadi (Pilih Langsung di Peta):**
   - Aktifkan tombol **"Tandai Titik Banjir"** → klik/tap langsung ruas jalan di peta Bandung (mis. Pasteur, Pagarsih, Gedebage, Soekarno-Hatta, Dayeuhkolot).
   - Isi form ringan:
     - **Nama Lokasi** (bebas, misal *"Simpang Pagarsih"*)
     - **Radius Terdampak** (`100 m`, `200 m`, `350 m`, `500 m`)
     - **Aturan Peringatan:** *"Saat hujan / pasca-hujan deras"* (default) atau *"Selalu tandai waspada"*
   - Bisa diedit, dihapus, serta **Export / Import JSON** untuk sinkronisasi manual antara laptop dan HP.
   - **Pencocokan Geometris Rute:** *Polyline* setiap rute dicek jaraknya terhadap koordinat + radius seluruh titik rawan banjir milik pengguna (perhitungan Haversine lokal, instan).
2. **Lapis 2 — Skor Risiko Genangan dari Weather API:**
   - Menggabungkan curah hujan saat ini (`qpf`), probabilitas hujan, dan akumulasi hujan 3–6 jam terakhir di area rute.
   - Memberi indikator status di kartu rute: **Cerah/Aman**, **Hujan Ringan**, atau **Hujan Deras / Potensi Genangan**.
3. **Lapis 3 — Layer Opsional PetaBencana.id (Area Bandung):**
   - *Switch toggle* opsional di toolbar peta untuk memuat data laporan banjir komunitas terkini di wilayah Bandung dari endpoint terbuka **PetaBencana.id** (via proxy `/api/petabencana`). Jika server eksternal sedang lambat/down, aplikasi tetap berjalan normal tanpa error.
4. **Opsi Tambah Jalur Memutar Manual (*Via Waypoint*):**
   - Karena `Routes API` belum mendukung parameter *hindari koordinat kustom* secara otomatis, jika seluruh alternatif rute melewati titik banjir Anda, tersedia tombol **"Lewat Jalur Lain (Pin Via)"** di peta agar Anda bisa menjatuhkan 1 titik perantara aman, menghitung ulang rute lewat titik tersebut, lalu membukanya ke aplikasi Google Maps.

### D. Simulator Jam Berangkat
- Chip cepat: **`Sekarang`**, **`+30 mnt`**, **`+1 jam`**, **`Pilih Jam`**.
- Mengirim `departureTime` ke `Routes API` dan mengambil `forecast/hours` untuk jam tersebut agar Anda bisa menimbang apakah lebih baik berangkat sekarang atau menunggu sebentar.

---

## 4. Desain UI Responsif & Ringan (Tailwind + shadcn/ui)

### Tata Letak Desktop (`>= 1024px`)
- **Layar penuh (`100dvh`, tanpa scroll halaman utama):**
  - **Sidebar Kiri (`400px`):**
    1. Header ringkas + tombol cepat *Berangkat / Pulang* + Simulator Jam Berangkat.
    2. Pengaturan *Smart Detour Guard* (collapsible agar rapi).
    3. Daftar kartu rute alternatif (Durasi, Jarak, Selisih macet, Status Cuaca, Badge Banjir, dan tombol **Navigasi di Google Maps**).
    4. Tab kecil **Titik Banjir** (kelola pin rawan banjir & Export/Import JSON).
  - **Area Peta Kanan (sisa lebar layar):**
    - Peta Google Maps penuh dengan kontrol mengambang di pojok atas: tombol **Tandai Titik Banjir**, toggle **Layer PetaBencana**, dan tombol **Lokasi Saya**.

### Tata Letak Mobile (`< 1024px`)
- **Peta Penuh (`100dvh`)** sebagai latar utama agar nyaman memilih titik jalan di layar sentuh.
- **Top Bar Ringkas Mengambang:** Switch *Berangkat / Pulang*, jam berangkat, dan tombol *Tandai Banjir*.
- **Bottom Sheet (`Drawer` dari shadcn/Vaul):**
  - Mode *collapsed*: menampilkan ringkasan rute terbaik + tombol **"Mulai Navigasi"**.
  - Mode *expanded* (tarik ke atas): melihat perbandingan semua rute alternatif, detail cuaca per segmen, slider *Detour Guard*, dan daftar titik rawan banjir.

---

## 5. Optimasi Kuota API & Keamanan

- **Hemat Kuota (Sangat Penting untuk Maps Demo Key):**
  - Peta hanya dimuat sekali saat halaman dibuka (tidak ada *re-mount* komponen `<Map>`).
  - `Routes API` dan `Weather API` **hanya dipanggil ketika pengguna klik "Cek Rute"** atau mengubah titik/jam berangkat — tidak dipanggil otomatis saat menggeser peta atau menggeser slider *Smart Detour Guard*.
  - Penanganan error ramah pengguna jika kuota harian Demo Key habis (`429` / `RESOURCE_EXHAUSTED`): tampilkan pesan bahwa kuota harian Demo Key tercapai dan sarankan migrasi ke API Key Google Cloud standar (dengan kuota gratis bulanan 5.000–10.000 call/bulan per SKU).
- **Keamanan API Key:**
  - Semua kunci disimpan di `.env` (masuk ke `.gitignore`, tidak pernah di-*hardcode*):
    - `VITE_GOOGLE_MAPS_API_KEY`: untuk Maps JS SDK & Routes JS SDK (batasi HTTP Referrer jika nanti memakai key Cloud standar).
    - `GOOGLE_MAPS_API_KEY`: untuk backend proxy Weather API (tidak pernah dikirim ke browser).

---

## 6. Struktur Proyek & Tahapan Pengerjaan

```text
gmaps-project/
├── .env.example              # Template variabel API key
├── .gitignore
├── package.json              # Script dev (Vite + Express proxy paralel)
├── server/
│   └── index.ts              # Proxy ringan: /api/weather & /api/petabencana + cache TTL 15 mnt
└── src/
    ├── components/
    │   ├── ui/               # Komponen shadcn/ui (Button, Card, Badge, Slider, Drawer, Switch, Sonner)
    │   ├── MapView.tsx       # Peta @vis.gl/react-google-maps, polylines traffic, AdvancedMarker, Circle banjir
    │   ├── RoutePanel.tsx    # Kontrol Rumah/Kantor, jam berangkat, Smart Detour Guard, kartu rute
    │   ├── FloodManager.tsx  # Form & daftar titik rawan banjir manual + Export/Import JSON
    │   └── PlaceInput.tsx    # Wrapper imperatif PlaceAutocompleteElement
    ├── lib/
    │   ├── route-scoring.ts  # Logika Detour Guard & deteksi titik banjir terhadap polyline
    │   ├── weather-risk.ts   # Penilaian risiko hujan & genangan
    │   ├── gmaps-url.ts      # Pembentuk URL navigasi Google Maps two-wheeler
    │   └── storage.ts        # Manajemen localStorage & Export/Import JSON
    └── App.tsx
```

### Tahapan Implementasi
1. **Tahap 1 — Inisialisasi Proyek & Proxy Server:** Setup Vite + React + TypeScript + Tailwind CSS + shadcn/ui, struktur `.env.example`, serta server proxy Express untuk `/api/weather` & `/api/petabencana`.
2. **Tahap 2 — Peta Bandung & Titik Rawan Banjir Manual:** Setup `@vis.gl/react-google-maps` (`mapId="DEMO_MAP_ID"`), input lokasi Rumah/Kantor (`PlaceAutocompleteElement`), serta fitur klik/tap peta untuk menambah, mengedit, menghapus, dan export/import Titik Rawan Banjir.
3. **Tahap 3 — Rute Motor (`TWO_WHEELER`) & Smart Detour Guard:** Implementasi `Route.computeRoutes()`, visualisasi warna kemacetan `TRAFFIC_ON_POLYLINE`, slider toleransi memutar jauh, simulator jam berangkat, dan opsi *via waypoint* manual.
4. **Tahap 4 — Cuaca Rute & Risiko Banjir 3 Lapis:** Sambungkan sampel titik rute ke `/api/weather`, hitung skor risiko genangan (hujan saat ini + riwayat 3–6 jam), cocokkan rute dengan titik rawan pribadi, dan tambahkan toggle layer PetaBencana Bandung.
5. **Tahap 5 — Responsivitas Mobile, Navigasi HP & Verifikasi:** Poles *Bottom Sheet* (`Drawer`) di viewport HP, tombol langsung ke Google Maps `two-wheeler`, cek kepatuhan ToS, serta uji build dan jalankan verifikasi alur lengkap.

---

### Referensi Resmi Google Maps Platform
- [Routes API Documentation](https://developers.google.com/maps/documentation/routes?utm_campaign=gmp_git_agentskills_v1)
- [Weather API Documentation](https://developers.google.com/maps/documentation/weather?utm_campaign=gmp_git_agentskills_v1)
- [Maps Demo Project Terms of Service](https://cloud.google.com/terms/maps-platform/demo-project-terms?utm_campaign=gmp_git_agentskills_v1)
- [Google Maps Platform Terms of Service](https://cloud.google.com/maps-platform/terms?utm_campaign=gmp_git_agentskills_v1)
- [API Key Restrictions Guide](https://docs.cloud.google.com/api-keys/docs/add-restrictions-api-keys?utm_campaign=gmp_git_agentskills_v1)
