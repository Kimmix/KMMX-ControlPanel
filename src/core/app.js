document.getElementById('appUpdate')?.addEventListener('click', () => location.reload());

// Import utilities
import { vibrateDevice, clamp } from '../utils/helpers.js';
import { createSplashScan } from './splash-scan.js';

// Make utilities globally available for non-module scripts
window.vibrateDevice = vibrateDevice;
window.clamp = clamp;

//! Register Service Worker for PWA
if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js')
            .then((registration) => {
                console.log('[PWA] Service Worker registered successfully:', registration.scope);

                // Check for updates
                registration.addEventListener('updatefound', () => {
                    const newWorker = registration.installing;
                    console.log('[PWA] New Service Worker found, installing...');

                    newWorker.addEventListener('statechange', () => {
                        if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                            document.getElementById('appUpdate').hidden = false;
                        }
                    });
                });
            })
            .catch((error) => {
                console.log('[PWA] Service Worker registration failed:', error);
            });
    });
}

//! Show main page
document.addEventListener('DOMContentLoaded', async function () {
    const splash = document.getElementById('splash');
    const progressContainer = document.getElementById('progressContainer');

    // Show splash screen and wait for user to tap to connect
    splash.addEventListener('click', async function () {
        // Ignore taps while an attempt is running; a second one would fail with "already in progress"
        if (progressContainer?.classList.contains('active')) {
            splashScan?.nudge();
            return;
        }

        // Show progress bar and status text
        if (progressContainer) {
            progressContainer.classList.add('active');
        }

        // Vibrate on tap
        vibrateDevice();

        // Show pairing UI
        await startBLEWithProgress();
    });

    // With Bluetooth off, show that instead of trying to reconnect.
    window.addEventListener('load', async () => {
        const on = await navigator.bluetooth?.getAvailability?.().catch(() => true) ?? true;
        if (on) reconnectBLEWithProgress();
        else updateProgress(0, 'Bluetooth off');
    }, { once: true });
    navigator.bluetooth?.addEventListener?.('availabilitychanged', event => {
        updateProgress(0, event.value ? 'Bluetooth on' : 'Bluetooth off');
    });
});

async function reconnectBLEWithProgress(event) {
    event?.stopPropagation();
    if (!bleSupported) return;
    const progressContainer = document.getElementById('progressContainer');
    const loaderProgress = document.getElementById('loaderProgress');
    progressContainer?.classList.add('active');
    loaderProgress?.classList.add('active');
    updateProgress(30, 'Reconnecting...');

    try {
        if (await window.reconnectBLE?.()) return;
        if (event) await startBLEWithProgress();
    } catch (error) {
        console.warn('BLE reconnect failed:', error);
    }

    progressContainer?.classList.remove('active');
    loaderProgress?.classList.remove('active');
    updateProgress(0);
}
window.reconnectBLEWithProgress = reconnectBLEWithProgress;

//? Start BLE with progress feedback
async function startBLEWithProgress() {
    if (!bleSupported) return;
    const loaderProgress = document.getElementById('loaderProgress');

    try {
        // Show status text
        if (loaderProgress) {
            loaderProgress.classList.add('active');
        }

        await startBLE();

    } catch (error) {
        console.error('BLE connection failed:', error);
        updateProgress(0, 'Failed');

        // Reset UI after error
        setTimeout(() => {
            const progressContainer = document.getElementById('progressContainer');
            const loaderProgress = document.getElementById('loaderProgress');

            if (progressContainer) {
                progressContainer.classList.remove('active');
            }
            if (loaderProgress) {
                loaderProgress.classList.remove('active');
                loaderProgress.textContent = '';
            }
            updateProgress(0);
        }, 2000);
    }
}
window.startBLEWithProgress = startBLEWithProgress;

//? Splash LED scan; vibrate() is skipped until the first tap, as Chrome blocks it before then
const splashScan = createSplashScan(document.getElementById('splash'), {
    vibrate: pattern => navigator.userActivation?.hasBeenActive && vibrateDevice(pattern)
});
window.splashScan = splashScan;

//? Update the splash scan and status text
function updateProgress(percent, text) {
    const loaderProgress = document.getElementById('loaderProgress');

    // Continue offline stays hidden while an attempt runs and during the hand-off
    document.getElementById('progressContainer')?.classList.toggle('active', percent > 0);
    if (loaderProgress && (text || !percent)) {
        loaderProgress.textContent = text || '';
    }
    splashScan?.progress(percent, text);
}
window.updateProgress = updateProgress;

//? Check BLE compatibility
const bleSupported = Boolean(navigator.bluetooth);
if (!bleSupported) {
    document.getElementById('splash')?.classList.add('no-ble');
    splashScan?.unsupported();
    const notice = document.getElementById('bleUnsupported');
    if (notice) notice.hidden = false;
}

//? Non-blocking message (replaces alert)
function notify(message) {
    const el = document.getElementById('appNotice');
    if (!el) return;
    el.textContent = message;
    el.hidden = false;
    clearTimeout(notify.timer);
    notify.timer = setTimeout(() => { el.hidden = true; }, 6000);
}
window.notify = notify;

//? Resolves true when the user confirms the reboot dialog
function confirmReboot() {
    const dialog = document.getElementById('rebootDialog');
    dialog.returnValue = '';
    dialog.showModal();
    return new Promise(resolve => dialog.addEventListener('close', () => resolve(dialog.returnValue === 'ok'), { once: true }));
}
window.confirmReboot = confirmReboot;

//? Fading FavIcon
const favicon = document.querySelector('link[rel="icon"]')
document.addEventListener("visibilitychange", () => {
    const hidden = document.hidden
    favicon.setAttribute("href", `/favicon${hidden ? "-hidden" : ""}.png`)
})


//? Timer
let timerValue = 0;
let timerInterval;
const timerElement = document.getElementById("timer");

//? Connection status
const statusElement = document.getElementById("status");
const pill = document.getElementById("s-pill");
let connectionActive = false;
let connectionWriting = false;
let visemeWriting = false;
let connectionLoading = false;
let connectionError = '', visemeError = '';
let busyUntil = 0, busyVisible = false, busyTimer = null;
function updateConnectionStatus() {
    clearTimeout(busyTimer);
    const working = connectionActive && (connectionWriting || visemeWriting || connectionLoading);
    const now = performance.now();
    if (working && !busyVisible) busyUntil = now + 200;
    busyVisible = connectionActive && (working || now < busyUntil);
    if (busyVisible && !working) busyTimer = setTimeout(updateConnectionStatus, busyUntil - now);
    const error = connectionError || visemeError;
    const message = !connectionActive ? 'Disconnected' : error ? `BLE operation failed: ${error}` : busyVisible ? 'Updating settings…' : 'Connected';
    document.getElementById('connectionStatus').textContent = message;
    document.getElementById('statusDescription').textContent = message;
    document.getElementById('statusIndicator').setAttribute('aria-label', message);
    document.getElementById('statusIndicator').title = message;
    document.getElementById('statusReconnect').hidden = connectionActive;
    document.getElementById('offlineNotice').hidden = connectionActive;
    pill?.classList.toggle('ble-writing', busyVisible);
    pill?.classList.toggle('ble-error', connectionActive && Boolean(error));
}
window.setVisemeWriting = (writing, error = '') => {
    visemeWriting = writing;
    visemeError = error;
    updateConnectionStatus();
};
window.setConnectionLoading = loading => {
    connectionLoading = loading;
    updateConnectionStatus();
};
window.addEventListener('ble-writing', event => {
    if (event.detail && !connectionWriting) connectionError = '';
    connectionWriting = event.detail;
    updateConnectionStatus();
});
window.addEventListener('ble-error', event => {
    connectionError = event.detail;
    updateConnectionStatus();
});
function isStatusConnected(bool) {
    connectionActive = bool;
    if (!bool) {
        connectionWriting = connectionLoading = visemeWriting = false;
        connectionError = visemeError = '';
        busyUntil = 0;
    }
    updateConnectionStatus();
    if (bool) {
        document.getElementById('disconnectPopup')?.close();
        timerInterval = setInterval(() => {
            timerValue++;
            updateStatusAndTimer();
        }, 1000);
        showControlPanel('fly');
        if (statusElement) {
            statusElement.textContent = "Connected";
        }
        if (pill) {
            pill.classList.remove('inactive');
        }
        // Enable BLE refresh button
        const refreshBleBtn = document.getElementById('refreshBleBtn');
        if (refreshBleBtn) {
            refreshBleBtn.disabled = false;
        }
        // Enable reboot device button
        const rebootDeviceBtn = document.getElementById('rebootDeviceBtn');
        if (rebootDeviceBtn) {
            rebootDeviceBtn.disabled = false;
        }
    } else {
        clearInterval(timerInterval);
        if (statusElement) {
            statusElement.textContent = "Disconnected";
        }
        if (timerElement) {
            timerElement.textContent = "0:00";
        }
        if (pill) {
            pill.classList.add('inactive');
        }
        timerValue = 0;
        // Clear device info
        updateDeviceInfo(null);
        // Disable BLE refresh button
        const refreshBleBtn = document.getElementById('refreshBleBtn');
        if (refreshBleBtn) {
            refreshBleBtn.disabled = true;
        }
        // Disable reboot device button
        const rebootDeviceBtn = document.getElementById('rebootDeviceBtn');
        if (rebootDeviceBtn) {
            rebootDeviceBtn.disabled = true;
        }
    }
}
window.isStatusConnected = isStatusConnected;

//? Store full device ID for toggling
let fullDeviceId = null;
let isShowingFullId = false;

//? Update device information
function updateDeviceInfo(device) {
    const deviceNameStat = document.getElementById('device-name-stat');
    const bleProtocolStat = document.getElementById('ble-protocol-stat');
    const deviceIdItem = document.getElementById('device-id-item');

    if (device) {
        // Update device name
        if (deviceNameStat) {
            deviceNameStat.textContent = device.name || 'KMMX-BLE';
        }

        // Update device ID (show last 6 characters of device ID)
        if (bleProtocolStat && device.id) {
            fullDeviceId = device.id;
            const shortId = device.id.length > 6 ? device.id.slice(-6) : device.id;
            bleProtocolStat.textContent = shortId.toUpperCase();
            isShowingFullId = false;

            // Make the entire item clickable
            if (deviceIdItem) {
                deviceIdItem.style.cursor = 'pointer';
                deviceIdItem.onclick = toggleDeviceId;
            }
        } else if (bleProtocolStat) {
            bleProtocolStat.textContent = '-';
            fullDeviceId = null;
        }
    } else {
        // Clear device info when disconnected
        if (deviceNameStat) {
            deviceNameStat.textContent = '-';
        }
        if (bleProtocolStat) {
            bleProtocolStat.textContent = '-';
        }
        if (deviceIdItem) {
            deviceIdItem.style.cursor = 'default';
            deviceIdItem.onclick = null;
        }
        fullDeviceId = null;
        isShowingFullId = false;
    }
}
window.updateDeviceInfo = updateDeviceInfo;

//? Toggle between short and full device ID
function toggleDeviceId() {
    const bleProtocolStat = document.getElementById('ble-protocol-stat');

    if (!fullDeviceId || !bleProtocolStat) return;

    vibrateDevice();

    if (isShowingFullId) {
        // Show short ID (last 6 characters)
        const shortId = fullDeviceId.length > 6 ? fullDeviceId.slice(-6) : fullDeviceId;
        bleProtocolStat.textContent = shortId.toUpperCase();
        bleProtocolStat.style.fontSize = '1.1rem';
        bleProtocolStat.style.wordBreak = 'normal';
        isShowingFullId = false;
    } else {
        // Show full ID (smaller font to fit screen)
        bleProtocolStat.textContent = fullDeviceId.toUpperCase();
        bleProtocolStat.style.fontSize = '0.95rem';
        bleProtocolStat.style.wordBreak = 'break-all';
        isShowingFullId = true;
    }
}
window.toggleDeviceId = toggleDeviceId;

//? Update timer in stats
function updateStatusAndTimer() {
    if (timerElement) {
        const minutes = Math.floor(timerValue / 60);
        const seconds = timerValue % 60;
        const formattedTimer = `${minutes}:${seconds.toString().padStart(2, '0')}`;
        timerElement.textContent = formattedTimer;
    }
}

//? Show control panel; the splash exits by flying its logo into the header ('fly') or letting it fall ('fall')
function showControlPanel(exit) {
    // document.documentElement.requestFullscreen();
    const statusHeader = document.querySelector('.status-header');
    const staticHeader = document.querySelector('.static-header');
    const hideSplash = () => { splash.style.display = 'none'; };

    mainContent.style.display = 'flex';

    // Show headers with animation
    if (statusHeader) {
        statusHeader.style.display = 'block';
    }
    if (staticHeader) {
        staticHeader.style.display = 'block';
    }

    if (exit === 'fly' && splash.style.display !== 'none' && splashScan) {
        splashScan.handoff(document.querySelector('.static-header .glow-icon'), hideSplash);
    } else if (exit === 'fall' && splash.style.display !== 'none' && splashScan) {
        splashScan.dismiss(hideSplash);
    } else {
        hideSplash();
        splashScan?.stop();
    }
}

//? Skip pairing and go directly to control panel
function skipPairing(event) {
    // Stop the event from bubbling up to the splash screen click handler
    if (event) {
        event.stopPropagation();
    }

    vibrateDevice();
    showControlPanel('fall');
    console.log('Pairing skipped - running in offline mode');
}
window.skipPairing = skipPairing;

//? Disconnect Popup
function showDisconnectPopup() {
    const popup = document.getElementById('disconnectPopup');
    if (popup && !popup.open) {
        popup.showModal();
        vibrateDevice();
    }
}
window.showDisconnectPopup = showDisconnectPopup;

//* ------- Gyroscope ---------
// Initialize gyroscope after DOM is ready
document.addEventListener('DOMContentLoaded', function() {
    // Get the moving element
    var element = document.getElementById("movingElement");

    if (!element) {
        console.warn('movingElement not found for gyroscope');
        return;
    }

    // Initialize variables to store gyroscope data
    var xRotation = 0;
    var yRotation = 0;

    // Function to handle device orientation changes
    function handleOrientation(event) {
        if (!event.beta || !event.gamma) return;

        xRotation = clamp((event.beta - 90) * 0.4, -70, 30); // x-axis rotation (tilt forward/backward)
        yRotation = clamp(event.gamma * 0.6, -100, 20); // y-axis rotation (tilt left/right)

        // Update element's position using CSS translate
        element.style.transform = "translate(" + yRotation + "px, " + xRotation + "px)";
    }


    // Add event listener for device orientation
    window.addEventListener("deviceorientation", handleOrientation);

    console.log('Gyroscope initialized for dotted-array');
});

//* ------- BLE Characteristics Toggle ---------
function toggleBLECharacteristics() {
    const bleCharContent = document.getElementById('bleCharContent');
    const bleCharBtn = document.getElementById('bleCharBtn');

    if (bleCharContent.style.display === 'none') {
        // Show BLE characteristics
        bleCharContent.style.display = 'block';
        bleCharBtn.classList.add('expanded');
        bleCharBtn.setAttribute('aria-expanded', 'true');
    } else {
        // Hide BLE characteristics
        bleCharContent.style.display = 'none';
        bleCharBtn.classList.remove('expanded');
        bleCharBtn.setAttribute('aria-expanded', 'false');
    }

    // Vibrate on toggle
    vibrateDevice();
}
window.toggleBLECharacteristics = toggleBLECharacteristics;

//* ------- Debug Info ---------
function toggleDebugInfo() {
    const debugInfo = document.getElementById('debugInfo');
    const debugBtn = document.getElementById('debugBtn');

    if (debugInfo.style.display === 'none') {
        // Show debug info and populate it
        debugInfo.style.display = 'block';
        debugBtn.classList.add('expanded');
        debugBtn.setAttribute('aria-expanded', 'true');
        populateDebugInfo();
    } else {
        // Hide debug info
        debugInfo.style.display = 'none';
        debugBtn.classList.remove('expanded');
        debugBtn.setAttribute('aria-expanded', 'false');
    }

    // Vibrate on toggle
    vibrateDevice();
}
window.toggleDebugInfo = toggleDebugInfo;

async function populateDebugInfo() {
    // Display Mode (PWA detection)
    const displayMode = getDisplayMode();
    document.getElementById('debug-display-mode').textContent = displayMode;

    // User Agent
    document.getElementById('debug-ua').textContent = navigator.userAgent;

    // Platform
    document.getElementById('debug-platform').textContent = navigator.platform || 'Unknown';

    // Screen Size
    document.getElementById('debug-screen').textContent =
        `${screen.width} × ${screen.height} (${screen.colorDepth}bit)`;

    // Viewport
    document.getElementById('debug-viewport').textContent =
        `${window.innerWidth} × ${window.innerHeight}`;
}

//? Get display mode (PWA detection)
function getDisplayMode() {
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches;
    const isFullscreen = window.matchMedia('(display-mode: fullscreen)').matches;
    const isMinimalUI = window.matchMedia('(display-mode: minimal-ui)').matches;

    // iOS Safari specific check
    const isIOSStandalone = window.navigator.standalone === true;

    if (isFullscreen) return 'Fullscreen (PWA)';
    if (isStandalone || isIOSStandalone) return 'Standalone (PWA)';
    if (isMinimalUI) return 'Minimal UI (PWA)';
    return 'Browser';
}
