// --- VARIABEL STATE APLIKASI ---
let watchId = null; // ID untuk Geolocation Watch
let currentMode = 'speed'; // Mode awal: speed, accel, drag201

// State Pengukuran
let isMeasuring = false;
let startTime = 0;
let startLat = 0;
let startLon = 0;
let lastLat = 0;
let lastLon = 0;

let currentSpeed = 0;
let maxSpeed = 0;
let totalDistance = 0; // dalam meter
let finalTime = 0;

// Referensi Elemen DOM
const uiSpeedValue = document.getElementById('speed-value');
const uiTimerDisplay = document.getElementById('timer-display');
const uiTimerValue = document.getElementById('timer-value');
const uiDistanceValue = document.getElementById('distance-value');
const uiResultLabel = document.getElementById('result-label');
const uiResultValue = document.getElementById('result-value');
const uiStatusIndicator = document.getElementById('status-indicator');
const uiModeLabel = document.getElementById('current-mode-label');
const uiGpsBars = document.getElementById('gps-bars');
const uiGpsText = document.getElementById('gps-status-text');
const uiAccuracyDisplay = document.getElementById('accuracy-display');
const uiErrorMessage = document.getElementById('error-message');

// Loop Timer untuk update UI secara halus
let uiTimerInterval = null;

// --- FUNGSI UTILITAS MATEMATIKA ---

// Menghitung jarak antara dua titik koordinat bumi (Haversine formula)
// Mengembalikan nilai dalam satuan Meter
function calculateDistance(lat1, lon1, lat2, lon2) {
    const R = 6371e3; // Radius bumi dalam meter
    const φ1 = lat1 * Math.PI/180;
    const φ2 = lat2 * Math.PI/180;
    const Δφ = (lat2-lat1) * Math.PI/180;
    const Δλ = (lon2-lon1) * Math.PI/180;

    const a = Math.sin(Δφ/2) * Math.sin(Δφ/2) +
              Math.cos(φ1) * Math.cos(φ2) *
              Math.sin(Δλ/2) * Math.sin(Δλ/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));

    return R * c; 
}

// Format waktu millisecond menjadi detik (misal: 12.34s)
function formatTime(ms) {
    return (ms / 1000).toFixed(2) + 's';
}

// --- LOGIKA UTAMA APLIKASI ---

// Fungsi untuk mengganti mode pengukuran
function setMode(mode) {
    currentMode = mode;
    resetMeasurement();

    // Update UI Tombol
    document.querySelectorAll('.mode-btn').forEach(btn => {
        btn.classList.remove('bg-race-gray', 'border-race-red', 'text-race-red');
        btn.classList.add('bg-black', 'border-transparent', 'text-gray-400');
    });

    let activeBtn;
    if (mode === 'speed') {
        activeBtn = document.getElementById('btn-mode-speed');
        uiModeLabel.innerText = 'MODE: FREE SPEED';
        uiTimerDisplay.classList.add('hidden');
        uiResultLabel.innerText = 'MAX SPEED';
        uiResultValue.innerHTML = '0 <span class="text-sm">KM/H</span>';
    } else if (mode === 'accel') {
        activeBtn = document.getElementById('btn-mode-accel');
        uiModeLabel.innerText = 'MODE: 0-100 KM/H';
        uiTimerDisplay.classList.remove('hidden');
        uiResultLabel.innerText = '0-100 TIME';
        uiResultValue.innerHTML = '--.--s';
    } else if (mode === 'drag201') {
        activeBtn = document.getElementById('btn-mode-drag');
        uiModeLabel.innerText = 'MODE: DRAG 201m';
        uiTimerDisplay.classList.remove('hidden');
        uiResultLabel.innerText = '201m TIME';
        uiResultValue.innerHTML = '--.--s';
    }

    // Highlight tombol aktif
    if(activeBtn) {
        activeBtn.classList.remove('bg-black', 'border-transparent', 'text-gray-400');
        activeBtn.classList.add('bg-race-gray', 'border-race-red', 'text-race-red');
    }
}

// Fungsi untuk mereset data pengukuran saat ini
function resetMeasurement() {
    isMeasuring = false;
    startTime = 0;
    totalDistance = 0;
    finalTime = 0;
    
    // Jangan reset maxSpeed di mode Free, kecuali user tekan tombol
    if(currentMode !== 'speed') {
        maxSpeed = 0; 
    }

    uiDistanceValue.innerText = '0.00';
    uiTimerValue.innerText = '00.00s';
    uiTimerValue.classList.remove('text-race-green');
    uiTimerValue.classList.add('text-race-yellow');
    
    uiStatusIndicator.innerText = 'READY';
    uiStatusIndicator.className = 'text-xl font-bold text-race-yellow tracking-wider';
    
    clearInterval(uiTimerInterval);
    uiTimerInterval = null;
}

// Loop untuk mengupdate tampilan timer di layar
function startUITimer() {
    if (uiTimerInterval) clearInterval(uiTimerInterval);
    uiTimerInterval = setInterval(() => {
        if (isMeasuring && startTime > 0) {
            const currentTime = Date.now();
            const elapsedMs = currentTime - startTime;
            uiTimerValue.innerText = formatTime(elapsedMs);
        }
    }, 50); // Update setiap 50ms untuk efek halus
}

// Callback saat data GPS baru diterima
function handlePositionUpdate(position) {
    const { latitude, longitude, speed, accuracy } = position.coords;
    const timestamp = position.timestamp || Date.now();

    // 1. UPDATE INDIKATOR SINYAL GPS
    updateGpsIndicator(accuracy);

    // 2. HITUNG KECEPATAN (Ubah meter/detik dari API ke Km/h)
    // Jika speed dari API null/NaN, anggap 0 (terjadi saat diam)
    let speedKmh = 0;
    if (speed !== null && !isNaN(speed)) {
        speedKmh = speed * 3.6;
    }
    // Filter noise GPS: Jika kecepatan sangat lambat (< 2 km/h), anggap 0
    if (speedKmh < 2) speedKmh = 0; 

    currentSpeed = Math.round(speedKmh);
    uiSpeedValue.innerText = currentSpeed;

    // Update Max Speed (Mode Free)
    if (currentMode === 'speed' && currentSpeed > maxSpeed) {
        maxSpeed = currentSpeed;
        uiResultValue.innerHTML = `${maxSpeed} <span class="text-sm">KM/H</span>`;
    }

    // 3. HITUNG JARAK TEMPUH
    if (lastLat !== 0 && lastLon !== 0 && currentSpeed > 0) {
        const distMove = calculateDistance(lastLat, lastLon, latitude, longitude);
        // Filter noise: jangan tambah jarak jika akurasi buruk atau lompatan terlalu jauh (>50m per detik)
        if (accuracy < 20 && distMove < 50) { 
            totalDistance += distMove;
            uiDistanceValue.innerText = totalDistance.toFixed(1);
        }
    }
    lastLat = latitude;
    lastLon = longitude;

    // 4. LOGIKA PENGUKURAN BERDASARKAN MODE
    
    // --- MODE: 0-100 KM/H ---
    if (currentMode === 'accel') {
        if (!isMeasuring && currentSpeed > 2) {
            // Mulai pengukuran saat motor mulai bergerak (>2 km/h untuk hindari getaran)
            isMeasuring = true;
            startTime = Date.now();
            uiStatusIndicator.innerText = 'GO GO GO!';
            uiStatusIndicator.className = 'text-xl font-bold text-race-red animate-rec tracking-wider';
            startUITimer();
        } 
        else if (isMeasuring && currentSpeed >= 100) {
            // Selesai mencapai 100 km/h
            isMeasuring = false;
            clearInterval(uiTimerInterval);
            const endTime = Date.now();
            finalTime = endTime - startTime;
            
            uiStatusIndicator.innerText = 'DONE';
            uiStatusIndicator.className = 'text-xl font-bold text-race-green tracking-wider';
            
            const timeStr = formatTime(finalTime);
            uiTimerValue.innerText = timeStr;
            uiTimerValue.classList.remove('text-race-yellow');
            uiTimerValue.classList.add('text-race-green');
            
            uiResultValue.innerText = timeStr;
        }
    }
    
    // --- MODE: DRAG 201m ---
    else if (currentMode === 'drag201') {
        if (!isMeasuring && currentSpeed > 2) {
            // Start gerak
            isMeasuring = true;
            startTime = Date.now();
            totalDistance = 0; // Paksa reset jarak dari titik ini
            startLat = latitude;
            startLon = longitude;
            
            uiStatusIndicator.innerText = 'RACING!';
            uiStatusIndicator.className = 'text-xl font-bold text-race-red animate-rec tracking-wider';
            startUITimer();
        }
        else if (isMeasuring) {
            // Untuk mode drag, kita hitung jarak absolut dari titik start biar lebih akurat
            const absoluteDist = calculateDistance(startLat, startLon, latitude, longitude);
            uiDistanceValue.innerText = absoluteDist.toFixed(1);

            if (absoluteDist >= 201) {
                // Finish line 201m terlewati
                isMeasuring = false;
                clearInterval(uiTimerInterval);
                const endTime = Date.now();
                finalTime = endTime - startTime;
                
                uiStatusIndicator.innerText = 'FINISH!';
                uiStatusIndicator.className = 'text-xl font-bold text-race-green tracking-wider';
                
                const timeStr = formatTime(finalTime);
                uiTimerValue.innerText = timeStr;
                uiTimerValue.classList.remove('text-race-yellow');
                uiTimerValue.classList.add('text-race-green');
                
                uiResultValue.innerText = timeStr;
            }
        }
    }
}

function updateGpsIndicator(accuracy) {
    const bars = uiGpsBars.children;
    uiAccuracyDisplay.innerText = `ACC: ±${Math.round(accuracy)}m`;
    
    // Reset semua bar
    for(let i=0; i<4; i++) {
        bars[i].classList.remove('bg-race-green', 'bg-race-yellow', 'bg-race-red');
        bars[i].classList.add('bg-race-gray');
    }

    if (accuracy <= 5) { // Sangat bagus
        uiGpsText.innerText = 'GPS: HIGH';
        uiGpsText.classList.replace('text-gray-500', 'text-race-green');
        for(let i=0; i<4; i++) bars[i].classList.add('bg-race-green');
    } else if (accuracy <= 15) { // Bagus
        uiGpsText.innerText = 'GPS: GOOD';
        uiGpsText.classList.replace('text-gray-500', 'text-race-yellow');
        for(let i=0; i<3; i++) bars[i].classList.add('bg-race-yellow');
    } else if (accuracy <= 30) { // Sedang
        uiGpsText.innerText = 'GPS: POOR';
        uiGpsText.classList.replace('text-gray-500', 'text-race-red');
        for(let i=0; i<2; i++) bars[i].classList.add('bg-race-red');
    } else { // Buruk / Mencari
        uiGpsText.innerText = 'SEARCHING...';
        uiGpsText.classList.replace('text-gray-500', 'text-race-red');
        bars[0].classList.add('bg-race-red');
    }
}

function handleError(error) {
    console.warn('ERROR(' + error.code + '): ' + error.message);
    uiErrorMessage.classList.remove('hidden');
    if(error.code === 1) {
        uiErrorMessage.innerText = "Izin Lokasi ditolak! Izinkan akses GPS di pengaturan browser.";
    } else {
        uiErrorMessage.innerText = "Gagal mendapatkan sinyal GPS. Pastikan berada di luar ruangan.";
    }
}

// Inisialisasi API Geolocation
function startGPS() {
    if ("geolocation" in navigator) {
        // Konfigurasi untuk akurasi tertinggi
        const options = {
            enableHighAccuracy: true,
            timeout: 5000,
            maximumAge: 0 
        };

        // Menggunakan watchPosition untuk terus memantau pergerakan
        watchId = navigator.geolocation.watchPosition(
            handlePositionUpdate, 
            handleError, 
            options
        );
    } else {
        uiErrorMessage.classList.remove('hidden');
        uiErrorMessage.innerText = "Perangkat/Browser ini tidak mendukung fitur GPS.";
    }
}

// Jalankan saat dokumen siap
window.onload = () => {
    setMode('speed'); // Set mode awal
    startGPS();
};