
const map = L.map("map").setView([20, 0], 2);

L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "&copy; OpenStreetMap contributors",
    maxZoom: 19
}).addTo(map);

let marker = null;
let routeLine = L.polyline([], {
    color: "green",
    weight: 5
}).addTo(map);

let watchId = null;
let tracking = false;
let paused = false;

let points = [];
let totalDistance = 0;
let totalDuration = 0;
let startTime = null;
let pauseTime = null;
let timer = null;
let lastPosition = null;
let lastSpeed = 0;

const status = document.getElementById("gpsStatus");

function showStatus(message) {
    status.textContent = message;
}

function distanceBetween(a, b) {
    const R = 6371;
    const toRad = value => value * Math.PI / 180;

    const dLat = toRad(b.lat - a.lat);
    const dLon = toRad(b.lng - a.lng);

    const lat1 = toRad(a.lat);
    const lat2 = toRad(b.lat);

    const x =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(lat1) * Math.cos(lat2) *
        Math.sin(dLon / 2) ** 2;

    return 2 * R * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

function formatTime(seconds) {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;

    return [h, m, s]
        .map(v => String(v).padStart(2, "0"))
        .join(":");
}

function updateStats() {
    document.getElementById("gpsDistance").textContent =
        totalDistance.toFixed(2) + " km";

    document.getElementById("gpsDuration").textContent =
        formatTime(totalDuration);

    document.getElementById("gpsSpeed").textContent =
        lastSpeed.toFixed(2) + " km/h";

    // Approximate calorie estimate for a 60 kg rider.
    const calories = Math.round(totalDuration / 3600 * 300);

    document.getElementById("gpsCalories").textContent = calories;
}

function startTimer() {
    clearInterval(timer);

    timer = setInterval(() => {
        if (tracking && startTime) {
            totalDuration = Math.floor(
                (Date.now() - startTime) / 1000
            );
            updateStats();
        }
    }, 1000);
}

function startTracking() {
    if (!navigator.geolocation) {
        showStatus("This browser does not support GPS location.");
        return;
    }

    if (tracking) return;

    if (!window.isSecureContext) {
        showStatus("Location requires HTTPS or localhost.");
        return;
    }

    tracking = true;
    paused = false;
    startTime = Date.now() - totalDuration * 1000;

    document.getElementById("startBtn").disabled = true;
    document.getElementById("pauseBtn").disabled = false;
    document.getElementById("resumeBtn").disabled = true;
    document.getElementById("finishBtn").disabled = false;

    showStatus("Requesting your location. Please wait...");

    startTimer();

    watchId = navigator.geolocation.watchPosition(
        positionReceived,
        gpsError,
        {
            enableHighAccuracy: true,
            timeout: 30000,
            maximumAge: 0
        }
    );
}

function positionReceived(position) {
    if (!tracking || paused) return;

    const lat = position.coords.latitude;
    const lng = position.coords.longitude;
    const accuracy = position.coords.accuracy;

    const current = {
        lat: lat,
        lng: lng
    };

    document.getElementById("gpsAccuracy").textContent =
        "GPS accuracy: " + Math.round(accuracy) + " meters";

    if (accuracy > 100) {
        showStatus(
            "Location received, but accuracy is low (" +
            Math.round(accuracy) + " m). Waiting for a better signal."
        );
    } else {
        showStatus("GPS location detected successfully!");
    }

    if (lastPosition) {
        const segment = distanceBetween(lastPosition, current);

        // Ignore inaccurate jumps and very small GPS fluctuations.
        if (accuracy <= 100 && segment < 0.5) {
            totalDistance += segment;
        }
    }

    lastPosition = current;

    points.push({
        lat: lat,
        lng: lng,
        recorded_at: new Date().toISOString()
    });

    if (!marker) {
        marker = L.marker([lat, lng]).addTo(map)
            .bindPopup("Your current location");
    } else {
        marker.setLatLng([lat, lng]);
    }

    routeLine.addLatLng([lat, lng]);

    if (points.length === 1) {
        map.setView([lat, lng], 16);
    }

    if (position.coords.speed !== null &&
        position.coords.speed >= 0) {
        lastSpeed = position.coords.speed * 3.6;
    } else {
        lastSpeed = 0;
    }

    updateStats();
}

function gpsError(error) {
    const messages = {
        1: "Location permission denied. Allow location in Chrome settings.",
        2: "Position unavailable. Check Windows Location Services and Wi-Fi.",
        3: "Location request timed out. Try again outdoors."
    };

    showStatus(messages[error.code] || "Unable to detect GPS location.");

    if (error.code === 1) {
        stopGPSWatch();
        tracking = false;
        clearInterval(timer);

        document.getElementById("startBtn").disabled = false;
        document.getElementById("pauseBtn").disabled = true;
        document.getElementById("finishBtn").disabled = true;
    }
}

function stopGPSWatch() {
    if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
        watchId = null;
    }
}

function pauseTracking() {
    if (!tracking) return;

    totalDuration = Math.floor(
        (Date.now() - startTime) / 1000
    );

    tracking = false;
    paused = true;

    stopGPSWatch();
    clearInterval(timer);

    document.getElementById("pauseBtn").disabled = true;
    document.getElementById("resumeBtn").disabled = false;

    showStatus("Ride paused.");
    updateStats();
}

function resumeTracking() {
    if (!paused) return;

    paused = false;
    startTracking();
}

async function finishTracking() {
    if (!tracking && !paused) return;

    if (tracking) {
        totalDuration = Math.floor(
            (Date.now() - startTime) / 1000
        );
    }

    tracking = false;
    paused = false;

    stopGPSWatch();
    clearInterval(timer);

    document.getElementById("startBtn").disabled = false;
    document.getElementById("pauseBtn").disabled = true;
    document.getElementById("resumeBtn").disabled = true;
    document.getElementById("finishBtn").disabled = true;

    updateStats();

    if (points.length < 2) {
        showStatus("Not enough GPS points to save a ride. Please record a longer ride.");
        return;
    }

    showStatus("Saving cycling activity...");

    try {
        const response = await fetch("/api/gps/save", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            credentials: "same-origin",
            body: JSON.stringify({
                distance: Number(totalDistance.toFixed(2)),
                duration: totalDuration,
                points: points
            })
        });

        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.error || "Could not save ride.");
        }

        showStatus("Ride saved successfully to CycleTrack!");

    } catch (error) {
        showStatus("Save failed: " + error.message);
    }
}

updateStats();
