let bleDevice; // Store the connected device
let isConnecting = false; // Prevent multiple simultaneous connection attempts
let settingsStateLoaded = false;
let settingsStateLoading = null;

const characteristicDefinitions = [
  ['eyeState', 'eyeState', true],
  ['displayBrightness', 'display', true],
  ['viseme', 'viseme', true],
  ['mouthState', 'mouthState', true],
  ['hornLedBrightness', 'hornLedBrightness', true],
  ['cheekPanelBrightness', 'cheekPanelBrightness', true],
  ['cheekBgColor', 'cheekBgColor', true, { isColor: true, throttleMs: 150 }],
  ['cheekFadeColor', 'cheekFadeColor', true, { isColor: true, throttleMs: 150 }],
  ['reboot', 'reboot', true],
  ['firmwareCommit', 'firmwareCommit', false],
  ['slotMachineEnable', 'slotMachineEnable', false],
  ['displayColorMode', 'displayColorMode', false],
  ['displayEffectColor1', 'displayEffectColor1', false, { isColor: true, throttleMs: 150 }],
  ['displayEffectColor2', 'displayEffectColor2', false, { isColor: true, throttleMs: 150 }],
  ['displayEffectOption1', 'displayEffectOption1', false],
  ['displayEffectOption2', 'displayEffectOption2', false],
  ['displayEffectOption3', 'displayEffectOption3', false],
  ['glitchTrigger', 'glitchTrigger', false, { isTrigger: true }],
  ['motionEnableFlags', 'motionEnableFlags', false],
  ['tapSensitivity', 'tapSensitivity', false],
  ['glitchIntensity', 'glitchIntensity', false],
  ['fanSpeed', 'fanSpeed', false],
  ['faceSizes', 'faceSizes', false, { throttleMs: 150 }],
  ['visemeSettings', 'visemeSettings', false],
  ['visemeScales', 'visemeScales', false],
  ['visemeScores', 'visemeScores', false],
  ['visemeStatus', 'visemeStatus', false],
  ['orientation', 'orientation', false],
  ['displayFps', 'displayFps', false, undefined,
    event => window.setDeviceFps?.(event.target.value.getUint8(0), event.target.value.getUint8(1))]
];

// Live values of notify characteristics, shown in Device details as #ble-<name lowercased>.
const visemeShapes = ['AH', 'EE', 'OH', 'OO', 'TH'];
const notifyFormatters = {
  displayFps: v => `${v.getUint8(0)} / ${v.getUint8(1)} fps`,
  orientation: v => v.getUint8(1) === 2
    ? `${v.getFloat32(2, true).toFixed(1)}°, ${v.getFloat32(6, true).toFixed(1)}°`
    : ['Unsupported', 'Unavailable'][v.getUint8(1)] ?? '-',
  visemeScores: v => [...new Uint8Array(v.buffer, v.byteOffset, v.byteLength)].join(' '),
  visemeStatus: v => `${visemeShapes[v.getUint8(10)] ?? '-'} · ${v.getUint8(9) ? 'open' : 'closed'}`
};
// One stable listener per name so reconnecting doesn't stack duplicates.
const notifyListeners = Object.fromEntries(Object.entries(notifyFormatters).map(([name, format]) => [name, event => {
  try { updateBLECharValue(`ble-${name.toLowerCase()}`, format(event.target.value)); } catch { /* malformed packet: keep last value */ }
}]));
const resetNotifyValues = () => Object.keys(notifyFormatters).forEach(name => updateBLECharValue(`ble-${name.toLowerCase()}`, '-'));

// Returns the names of optional characteristics the firmware doesn't offer.
async function discoverCharacteristics(service) {
  const missing = [];
  for (const [name, uuidKey, required, options, notificationHandler] of characteristicDefinitions) {
    let characteristic;
    try {
      characteristic = await service.getCharacteristic(bleUUID.characteristic[uuidKey]);
    } catch (error) {
      if (required) throw error;
      console.warn(`${name} characteristic not available:`, error);
      if (notifyFormatters[name]) updateBLECharValue(`ble-${name.toLowerCase()}`, 'Not found');
      missing.push(name);
      continue;
    }

    bleManager.register(name, characteristic, options);
    if (notifyListeners[name]) characteristic.addEventListener('characteristicvaluechanged', notifyListeners[name]);
    console.log(`✓ ${name} characteristic found`);

    if (notificationHandler) {
      try {
        await characteristic.startNotifications();
        characteristic.addEventListener('characteristicvaluechanged', notificationHandler);
        console.log(`✓ ${name} notifications enabled`);
      } catch (error) {
        console.warn(`Could not enable ${name} notifications:`, error);
      }
    }
  }
  return missing;
}

const readCharacteristic = name => bleManager.enqueue(() => bleManager.get(name)?.readValue());
window.writeBLE = (name, ...values) => bleManager.write(name, values.length === 1 ? values[0] : values);

async function readFirmwareCommit() {
  const characteristic = bleManager.get('firmwareCommit');
  if (!characteristic) return 'Unavailable';

  return bleManager.enqueue(async () => {
    try {
      const value = await characteristic.readValue();
      const commit = new TextDecoder().decode(value);
      return /^[0-9a-f]{12}(-dirty)?$/.test(commit) ? commit : 'Unavailable';
    } catch (error) {
      console.warn('Could not read firmware commit:', error);
      return 'Unavailable';
    }
  });
}

function setSettingsBleLoading(isLoading) {
  window.setConnectionLoading?.(isLoading);
  document.getElementById('s-pill')?.classList.toggle('ble-loading', isLoading);
  const settingsPage = document.getElementById('page-settings');
  settingsPage?.classList.toggle('settings-loading', isLoading);
  settingsPage?.querySelectorAll('input, button').forEach(element => {
    if (isLoading) {
      element.dataset.wasDisabled = String(element.disabled);
      element.disabled = true;
    } else {
      element.disabled = element.dataset.wasDisabled === 'true';
      delete element.dataset.wasDisabled;
    }
  });
}

async function readFaceState() {
  const eyeStateValue = await readCharacteristic('eyeState');
  const visemeValue = await readCharacteristic('viseme');
  const mouthStateValue = await readCharacteristic('mouthState');
  const slotMachineEnableValue = await readCharacteristic('slotMachineEnable');

  setExpression(eyeStateValue.getUint8(0));
  window.bleVisemeValue = visemeValue.getUint8(0);
  window.setViseme?.(window.bleVisemeValue);
  setMouthState(mouthStateValue.getUint8(0));
  if (slotMachineEnableValue) setSlotMachineEnabledValue(slotMachineEnableValue.getUint8(0));
  updateBLECharacteristicsDisplay(eyeStateValue.getUint8(0), '-', visemeValue.getUint8(0), mouthStateValue.getUint8(0), '-', '-', null, null, slotMachineEnableValue?.getUint8(0) ?? '-');
}

async function readSettingsState({ force = false } = {}) {
  if (!bleDevice || !bleDevice.gatt.connected) return;
  if (settingsStateLoaded && !force) return;
  if (settingsStateLoading) return settingsStateLoading;

  settingsStateLoading = (async () => {
    setSettingsBleLoading(true);
    try {
      const displayBrightnessValue = await readCharacteristic('displayBrightness');
      const hornLedBrightnessValue = await readCharacteristic('hornLedBrightness');
      const cheekPanelBrightnessValue = await readCharacteristic('cheekPanelBrightness');
      const cheekBgColorValue = await readCharacteristic('cheekBgColor');
      const cheekFadeColorValue = await readCharacteristic('cheekFadeColor');
      const displayColorModeValue = await readCharacteristic('displayColorMode');
      const displayEffectColor1Value = await readCharacteristic('displayEffectColor1');
      const displayEffectColor2Value = await readCharacteristic('displayEffectColor2');
      const displayEffectOption1Value = await readCharacteristic('displayEffectOption1');
      const displayEffectOption2Value = await readCharacteristic('displayEffectOption2');
      const displayEffectOption3Value = await readCharacteristic('displayEffectOption3');
      const motionEnableFlagsValue = await readCharacteristic('motionEnableFlags');
      const tapSensitivityValue = await readCharacteristic('tapSensitivity');
      const glitchIntensityValue = await readCharacteristic('glitchIntensity');
      const fanSpeedValue = await readCharacteristic('fanSpeed');
      const faceSizesValue = await readCharacteristic('faceSizes');

      setHornLedBrightnessValue(hornLedBrightnessValue.getUint8(0));
      setCheekPanelBrightnessValue(cheekPanelBrightnessValue.getUint8(0));
      setCheekBgColorValue(cheekBgColorValue.getUint8(0), cheekBgColorValue.getUint8(1), cheekBgColorValue.getUint8(2));
      setCheekFadeColorValue(cheekFadeColorValue.getUint8(0), cheekFadeColorValue.getUint8(1), cheekFadeColorValue.getUint8(2));

      if (displayColorModeValue) setDisplayColorModeValue(displayColorModeValue.getUint8(0));
      if (displayEffectColor1Value) setDisplayEffectColor1Value(displayEffectColor1Value.getUint8(0), displayEffectColor1Value.getUint8(1), displayEffectColor1Value.getUint8(2));
      if (displayEffectColor2Value) setDisplayEffectColor2Value(displayEffectColor2Value.getUint8(0), displayEffectColor2Value.getUint8(1), displayEffectColor2Value.getUint8(2));
      if (displayEffectOption1Value) setDisplayEffectOption1Value(displayEffectOption1Value.getUint8(0));
      if (displayEffectOption2Value) setDisplayEffectOption2Value(displayEffectOption2Value.getUint8(0));
      if (displayEffectOption3Value) setDisplayEffectOption3Value(displayEffectOption3Value.getUint8(0));
      if (motionEnableFlagsValue) setMotionEnableFlagsValue(motionEnableFlagsValue.getUint8(0));
      if (tapSensitivityValue) setTapSensitivityValue(tapSensitivityValue.getUint8(0));
      if (glitchIntensityValue) setGlitchIntensityValue(glitchIntensityValue.getUint8(0));
      if (fanSpeedValue) setFanSpeedValue(fanSpeedValue.getUint8(0));
      const faceSizeSection = document.getElementById('faceSizeSection');
      if (faceSizeSection) faceSizeSection.hidden = faceSizesValue?.byteLength !== 3;
      if (faceSizesValue?.byteLength === 3) window.setFaceSizesValue?.([0, 1, 2].map(i => faceSizesValue.getUint8(i)));

      if (typeof updateFanControlVisibility === 'function') {
        updateFanControlVisibility(Boolean(bleManager.get('fanSpeed')));
      }

      updateBLECharValue('ble-brightness', displayBrightnessValue.getUint8(0));
      updateBLECharValue('ble-hornled', hornLedBrightnessValue.getUint8(0));
      updateBLECharValue('ble-cheekpanel', cheekPanelBrightnessValue.getUint8(0));
      updateBLECharColorValue('ble-cheekbgcolor', cheekBgColorValue.getUint8(0), cheekBgColorValue.getUint8(1), cheekBgColorValue.getUint8(2));
      updateBLECharColorValue('ble-cheekfadecolor', cheekFadeColorValue.getUint8(0), cheekFadeColorValue.getUint8(1), cheekFadeColorValue.getUint8(2));
      if (displayColorModeValue) updateBLECharValue('ble-displaycolormode', displayColorModeValue.getUint8(0));
      if (displayEffectColor1Value) updateBLECharColorValue('ble-displayeffectcolor1', displayEffectColor1Value.getUint8(0), displayEffectColor1Value.getUint8(1), displayEffectColor1Value.getUint8(2));
      if (displayEffectColor2Value) updateBLECharColorValue('ble-displayeffectcolor2', displayEffectColor2Value.getUint8(0), displayEffectColor2Value.getUint8(1), displayEffectColor2Value.getUint8(2));
      if (displayEffectOption1Value) updateBLECharValue('ble-displayeffectoption1', displayEffectOption1Value.getUint8(0));
      if (displayEffectOption2Value) updateBLECharValue('ble-displayeffectoption2', displayEffectOption2Value.getUint8(0));
      if (displayEffectOption3Value) updateBLECharValue('ble-displayeffectoption3', displayEffectOption3Value.getUint8(0));
      if (motionEnableFlagsValue) updateBLECharValue('ble-motionenableflags', `0x${motionEnableFlagsValue.getUint8(0).toString(16)}`);
      if (tapSensitivityValue) updateBLECharValue('ble-tapsensitivity', tapSensitivityValue.getUint8(0));
      if (glitchIntensityValue) updateBLECharValue('ble-glitchintensity', glitchIntensityValue.getUint8(0));

      settingsStateLoaded = true;
    } finally {
      settingsStateLoading = null;
      setSettingsBleLoading(false);
      renderVisemeTuning(visemeClient);
    }
  })();

  return settingsStateLoading;
}
window.loadBLESettingsState = () => readSettingsState().catch(error => {
  console.warn('Could not load BLE settings:', error);
});

//? Connect to a BLE device (new or existing)
async function connectToDevice(device, isReconnect = false, retryCount = 0) {
  // Prevent concurrent connection attempts
  if (isConnecting && retryCount === 0) {
    console.log('Connection already in progress, please wait...');
    throw new Error('Connection already in progress');
  }

  isConnecting = true;
  const MAX_RETRIES = 2;
  if (retryCount === 0) window.splashScan?.log(`device: ${device.name || 'unnamed'}`);

  // Progress update helper
  const updateBLEProgress = (percent, text) => {
    if (typeof updateProgress === 'function') {
      updateProgress(percent, text);
    }
  };

  try {
    if (!isReconnect) {
      updateBLEProgress(50, retryCount > 0 ? `Retrying (${retryCount}/${MAX_RETRIES})...` : 'Connecting...');
    }

    // Check if already connected, if not connect
    let server;
    if (device.gatt && device.gatt.connected) {
      console.log('Device already connected');
      server = device.gatt;
    } else {
      console.log('Connecting to device...');

      // Ensure device GATT is available
      if (!device.gatt) {
        throw new Error('Device GATT not available');
      }

      server = await device.gatt.connect();

      // Small delay to let connection stabilize
      await new Promise(resolve => setTimeout(resolve, 200));
    }

    // Verify connection before proceeding
    if (!server || !server.connected) {
      throw new Error('GATT Server disconnected after connection attempt');
    }

    console.log('Connected to GATT Server');

    if (!isReconnect) {
      updateBLEProgress(65, 'Loading...');
    }

    // Verify still connected before getting service
    if (!device.gatt || !device.gatt.connected) {
      throw new Error('Device disconnected before service retrieval');
    }

    const service = await server.getPrimaryService(bleUUID.service);

    console.log('Getting service...');
    if (!isReconnect) {
      updateBLEProgress(75, 'Syncing...');
    }

    const outdated = (await discoverCharacteristics(service))
      .filter(name => name !== 'fanSpeed' && name !== 'firmwareCommit');
    await visemeClient.connect();
    await orientationClient.connect();
    settingsStateLoaded = false;

    console.log('Reading value...');
    if (!isReconnect) {
      updateBLEProgress(90, 'Reading...');
    }

    await readFaceState();
    const firmwareCommit = await readFirmwareCommit();
    if (!server.connected) throw new Error('Device disconnected while reading firmware commit');

    if (outdated.length) {
      window.splashScan?.log(`firmware lacks ${outdated.length} features, update it`, { warn: true });
      notify(`Your suit's firmware is missing ${outdated.length} features. Update it to use them.`);
    }
    if (!isReconnect) {
      updateBLEProgress(100, 'Connected!');
    }

    isStatusConnected(true);
    updateBLECharValue('ble-firmwarecommit', firmwareCommit);
    // Update device info in About page
    if (typeof updateDeviceInfo === 'function') {
      updateDeviceInfo(device);
    }
    if (document.getElementById('page-settings')?.classList.contains('active')) {
      window.loadBLESettingsState();
    }
    // Connection successful - clear the flag
    isConnecting = false;

  } catch (error) {
    console.error('Error during BLE connection:', error);
    window.orientationClient?.disconnect();
    window.setDeviceFps?.(null);

    // Check if it's a disconnection error and we should retry
    const isDisconnectionError = /^disconnected$|gatt server.*disconnect|device disconnected/i.test(error.message || '');

    if (isDisconnectionError && retryCount < MAX_RETRIES) {
      console.log(`Retry attempt ${retryCount + 1}/${MAX_RETRIES}`);

      // Wait before retrying (exponential backoff)
      const delayMs = 500 * Math.pow(2, retryCount);
      window.splashScan?.log(`link dropped, retrying in ${delayMs / 1000} s`);
      await new Promise(resolve => setTimeout(resolve, delayMs));

      // Retry the connection (don't clear isConnecting flag yet)
      return await connectToDevice(device, isReconnect, retryCount + 1);
    }

    // If we've exhausted retries or it's a different error, clear the flag
    isConnecting = false;

    if (isDisconnectionError) {
      console.log('Device disconnected during connection process - retries exhausted');
    }
    // Any error that ends the attempt is a failure, not only a dropped link.
    window.splashScan?.log(error.message || String(error));
    if (!isReconnect && typeof updateProgress === 'function') {
      updateProgress(0, 'Connection Failed');
    }

    // Re-throw the error to be handled by the caller
    throw error;
  }
}

async function startBLE() {
  let pairing = false; // once connectToDevice runs, it logs and reports its own errors
  try {
    // Progress update helper
    const updateBLEProgress = (percent, text) => {
      if (typeof updateProgress === 'function') {
        updateProgress(percent, text);
      }
    };

    updateBLEProgress(30, 'Searching...');

    if (await reconnectBLE()) return;

    const device = await navigator.bluetooth.requestDevice({
      filters: [{ services: [bleUUID.service] }],
    });

    bleDevice = device; // Store the device reference
    console.log(device.name);

    device.addEventListener('gattserverdisconnected', onDisconnected);

    // Use the shared connection function
    pairing = true;
    await connectToDevice(device, false);

  } catch (error) {
    // Silently handle user cancellation (when they close the pairing dialog)
    if (error.name === 'NotFoundError' && error.message?.includes('User cancelled the requestDevice() chooser')) {
      console.log('User cancelled device selection');
      if (typeof updateProgress === 'function') updateProgress(0, 'Cancelled');
      return;
    }

    console.error('Error:', error);
    // Chrome's own messages are the only way to tell these apart; all are NotFoundError or SecurityError.
    const message = error.message || String(error);
    const status = /adapter not available|low energy not available/i.test(message) ? 'Bluetooth off'
      : /blocked|denied|globally disabled/i.test(message) ? 'Bluetooth blocked' : 'Connection Failed';
    if (!pairing) window.splashScan?.log(message);
    if (typeof updateProgress === 'function') updateProgress(0, status);
    notify(`Couldn't connect: ${error.message || error}`);
  }
}

async function reconnectBLE() {
  if (!navigator.bluetooth?.getDevices) return false;

  const devices = await navigator.bluetooth.getDevices();
  const device = devices.find(({ name }) => name === 'KMMX-Fursuit')
    || (devices.length === 1 ? devices[0] : null);
  if (!device) return false;

  bleDevice = device;
  device.addEventListener('gattserverdisconnected', onDisconnected);
  await connectToDevice(device, false);
  return true;
}
window.reconnectBLE = reconnectBLE;

function onDisconnected(event) {
  const device = event.target;
  console.log(`Device ${device.name} is disconnected.`);

  window.disconnectViseme?.();
  window.orientationClient?.disconnect();
  window.setDeviceFps?.(null);
  bleManager.clear();
  updateBLECharValue('ble-firmwarecommit', '-');
  settingsStateLoaded = false;
  if (isConnecting) return;

  isStatusConnected(false);
  updateBLECharacteristicsDisplay('-', '-', '-', '-', '-', '-', null, null, '-');
  resetNotifyValues();
  showDisconnectPopup();
}

const throttledWrite = name => value => bleManager.getThrottledWrite(name)(value);
const throttledColorWrite = name => (r, g, b) => bleManager.getThrottledWrite(name)([r, g, b]);

const throttledAndDebouncedSetDisplayBrightness = throttledWrite('displayBrightness');
const throttledAndDebouncedSetHornLedBrightness = throttledWrite('hornLedBrightness');
const throttledAndDebouncedSetCheekPanelBrightness = throttledWrite('cheekPanelBrightness');
const throttledAndDebouncedSetCheekBgColor = throttledColorWrite('cheekBgColor');
const throttledAndDebouncedSetCheekFadeColor = throttledColorWrite('cheekFadeColor');
const throttledAndDebouncedSetDisplayEffectColor1 = throttledColorWrite('displayEffectColor1');
const throttledAndDebouncedSetDisplayEffectColor2 = throttledColorWrite('displayEffectColor2');
const throttledAndDebouncedSetDisplayEffectOption1 = throttledWrite('displayEffectOption1');
const throttledAndDebouncedSetDisplayEffectOption2 = throttledWrite('displayEffectOption2');
const throttledAndDebouncedSetDisplayEffectOption3 = throttledWrite('displayEffectOption3');
const throttledAndDebouncedSetTapSensitivity = throttledWrite('tapSensitivity');
const throttledAndDebouncedSetGlitchIntensity = throttledWrite('glitchIntensity');
const throttledAndDebouncedSetFaceSizes = throttledWrite('faceSizes');
Object.assign(window, {
  throttledAndDebouncedSetDisplayBrightness,
  throttledAndDebouncedSetHornLedBrightness,
  throttledAndDebouncedSetCheekPanelBrightness,
  throttledAndDebouncedSetCheekBgColor,
  throttledAndDebouncedSetCheekFadeColor,
  throttledAndDebouncedSetDisplayEffectColor1,
  throttledAndDebouncedSetDisplayEffectColor2,
  throttledAndDebouncedSetDisplayEffectOption1,
  throttledAndDebouncedSetDisplayEffectOption2,
  throttledAndDebouncedSetDisplayEffectOption3,
  throttledAndDebouncedSetTapSensitivity,
  throttledAndDebouncedSetGlitchIntensity,
  throttledAndDebouncedSetFaceSizes
});

// Update BLE characteristics display on About page
function updateBLECharacteristicsDisplay(eyeState, brightness, viseme, mouthState, hornLed, cheekPanel, cheekBgColor, cheekFadeColor, slotMachineEnable = '-') {
  updateBLECharValue('ble-eyestate', eyeState);
  updateBLECharValue('ble-brightness', brightness);
  updateBLECharValue('ble-viseme', viseme);
  updateBLECharValue('ble-mouthstate', mouthState);
  updateBLECharValue('ble-hornled', hornLed);
  updateBLECharValue('ble-cheekpanel', cheekPanel);
  updateBLECharValue('ble-slotmachine', slotMachineEnable);

  if (cheekBgColor) {
    updateBLECharColorValue('ble-cheekbgcolor', cheekBgColor.getUint8(0), cheekBgColor.getUint8(1), cheekBgColor.getUint8(2));
  }
  if (cheekFadeColor) {
    updateBLECharColorValue('ble-cheekfadecolor', cheekFadeColor.getUint8(0), cheekFadeColor.getUint8(1), cheekFadeColor.getUint8(2));
  }
}

function updateBLECharValue(elementId, value) {
  const element = document.getElementById(elementId);
  if (element) {
    element.textContent = value;
  }
}

function updateBLECharColorValue(elementId, r, g, b) {
  const element = document.getElementById(elementId);
  if (element) {
    const hexColor = rgbToHex(r, g, b);
    element.textContent = hexColor;
    element.style.color = hexColor;
  }
}

// Refresh BLE characteristics from device
async function refreshBLECharacteristics() {
  if (!bleDevice || !bleDevice.gatt.connected) {
    notify('Device not connected');
    return;
  }

  try {
    const refreshBtn = document.getElementById('refreshBleBtn');
    if (refreshBtn) {
      refreshBtn.disabled = true;
      refreshBtn.innerHTML = `
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width: 16px; height: 16px; margin-right: 6px; animation: spin 1s linear infinite;">
          <polyline points="23 4 23 10 17 10"></polyline>
          <polyline points="1 20 1 14 7 14"></polyline>
          <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path>
        </svg>
        Refreshing...
      `;
    }

    await readFaceState();
    await readSettingsState({ force: true });
    const firmwareCommit = await readFirmwareCommit();
    if (bleDevice?.gatt.connected) updateBLECharValue('ble-firmwarecommit', firmwareCommit);

    console.log('BLE characteristics refreshed');
    vibrateDevice();

    if (refreshBtn) {
      refreshBtn.disabled = false;
      refreshBtn.innerHTML = `
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width: 16px; height: 16px; margin-right: 6px;">
          <polyline points="23 4 23 10 17 10"></polyline>
          <polyline points="1 20 1 14 7 14"></polyline>
          <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path>
        </svg>
        Refresh values
      `;
    }
  } catch (error) {
    console.error('Error refreshing BLE characteristics:', error);
    notify(`Couldn't refresh values: ${error.message || error}`);

    const refreshBtn = document.getElementById('refreshBleBtn');
    if (refreshBtn) {
      refreshBtn.disabled = false;
      refreshBtn.innerHTML = `
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width: 16px; height: 16px; margin-right: 6px;">
          <polyline points="23 4 23 10 17 10"></polyline>
          <polyline points="1 20 1 14 7 14"></polyline>
          <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path>
        </svg>
        Refresh values
      `;
    }
  }
}

// Reboot device
async function rebootDevice() {
  if (!bleDevice || !bleDevice.gatt.connected) {
    notify('Device not connected');
    return;
  }

  // Confirm before rebooting
  if (!(await confirmReboot())) {
    return;
  }

  try {
    const rebootBtn = document.getElementById('rebootDeviceBtn');
    if (rebootBtn) {
      rebootBtn.disabled = true;
      rebootBtn.innerHTML = `
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width: 16px; height: 16px; margin-right: 6px; animation: spin 1s linear infinite;">
          <path d="M21.5 2v6h-6M2.5 22v-6h6M2 11.5a10 10 0 0 1 18.8-4.3M22 12.5a10 10 0 0 1-18.8 4.2"/>
        </svg>
        Rebooting...
      `;
    }

    // Write non-zero value to trigger reboot
    await bleManager.get('reboot').writeValue(Uint8Array.of(1));
    console.log('Reboot command sent to device');

    // Vibrate to confirm
    if (typeof vibrateDevice === 'function') {
      vibrateDevice('success');
    }

    // Reset button after a delay
    setTimeout(() => {
      if (rebootBtn) {
        rebootBtn.disabled = false;
        rebootBtn.innerHTML = `
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width: 16px; height: 16px; margin-right: 6px;">
            <path d="M21.5 2v6h-6M2.5 22v-6h6M2 11.5a10 10 0 0 1 18.8-4.3M22 12.5a10 10 0 0 1-18.8 4.2"/>
          </svg>
          Reboot device
        `;
      }
    }, 3000);

  } catch (error) {
    console.error('Error rebooting device:', error);
    notify(`Couldn't reboot device: ${error.message || error}`);

    const rebootBtn = document.getElementById('rebootDeviceBtn');
    if (rebootBtn) {
      rebootBtn.disabled = false;
      rebootBtn.innerHTML = `
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width: 16px; height: 16px; margin-right: 6px;">
          <path d="M21.5 2v6h-6M2.5 22v-6h6M2 11.5a10 10 0 0 1 18.8-4.3M22 12.5a10 10 0 0 1-18.8 4.2"/>
        </svg>
        Reboot device
      `;
    }
  }
}
