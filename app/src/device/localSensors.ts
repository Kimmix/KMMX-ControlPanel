// Demo mode only: this phone or computer's own motion sensor and microphone standing in for the suit's
// (device dialog › Simulate). Each start must run inside the click that asked for it, because iOS only
// grants motion access and browsers only show the microphone prompt from a user gesture.

export type LocalSensor = 'motion' | 'mic';

export interface MotionSource {
  /** The latest head angles in degrees (nose up and right ear down are positive), or null before the first reading. */
  read(): { pitch: number; roll: number } | null;
  stop(): void;
}

export interface MicSource {
  /** RMS of the latest audio frame on the suit's scale (16-bit sample units, 0–10000). */
  read(): number;
  stop(): void;
}

/** How long a sensor gets to send its first reading before it counts as missing. */
export const FIRST_READING_MS = 1500;

const degrees = (radians: number) => radians * 180 / Math.PI;
const radians = (deg: number) => deg * Math.PI / 180;

/**
 * Head angles from a deviceorientation reading, for a phone held upright in front of the face with the
 * screen towards you: the back camera looks where the head looks. Worked from the gravity direction, so
 * an upright phone (beta near 90°, where gamma is unstable) still gives a steady roll.
 */
export function headAngles(beta: number, gamma: number): { pitch: number; roll: number } {
  const b = radians(beta), g = radians(gamma);
  // "Up" in the phone's frame (x right, y top, z out of the screen).
  const ux = -Math.cos(b) * Math.sin(g), uy = Math.sin(b), uz = Math.cos(b) * Math.cos(g);
  return { pitch: degrees(Math.asin(Math.max(-1, Math.min(1, -uz)))), roll: degrees(Math.atan2(-ux, uy)) };
}

interface OrientationPermission { requestPermission?: () => Promise<'granted' | 'denied'> }

export function startMotion(): Promise<MotionSource> {
  if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) return Promise.reject(new Error('This browser has no motion sensor access.'));
  // iOS asks first; called before any await so the click still counts as the gesture.
  const ask = (DeviceOrientationEvent as unknown as OrientationPermission).requestPermission?.();
  return Promise.resolve(ask).then(answer => {
    if (answer && answer !== 'granted') throw new Error('Motion sensor access was denied.');
    return new Promise<MotionSource>((resolve, reject) => {
      let latest: { pitch: number; roll: number } | null = null;
      const onReading = (event: DeviceOrientationEvent) => {
        if (event.beta === null || event.gamma === null) return;
        latest = headAngles(event.beta, event.gamma);
        if (timer !== undefined) { clearTimeout(timer); timer = undefined; resolve(source); }
      };
      const stop = () => { clearTimeout(timer); window.removeEventListener('deviceorientation', onReading); };
      const source: MotionSource = { read: () => latest, stop };
      // Desktops expose the event but never send a reading (or send nulls once).
      let timer: ReturnType<typeof setTimeout> | undefined = setTimeout(() => {
        timer = undefined;
        stop();
        reject(new Error('This device has no motion sensor.'));
      }, FIRST_READING_MS);
      window.addEventListener('deviceorientation', onReading);
    });
  });
}

export async function startMic(): Promise<MicSource> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) throw new Error('This browser has no microphone access here.');
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  } catch (error) {
    const name = (error as DOMException).name;
    throw new Error(name === 'NotAllowedError' ? 'Microphone access was denied.' : name === 'NotFoundError' ? 'This device has no microphone.' : 'The microphone could not start.', { cause: error });
  }
  const context = new AudioContext();
  const analyser = context.createAnalyser();
  analyser.fftSize = 1024;
  context.createMediaStreamSource(stream).connect(analyser);
  void context.resume();
  const frame = new Float32Array(analyser.fftSize);
  return {
    read() {
      analyser.getFloatTimeDomainData(frame);
      let sum = 0;
      for (const sample of frame) sum += sample * sample;
      return Math.min(10000, Math.round(Math.sqrt(sum / frame.length) * 32768));
    },
    stop() {
      for (const track of stream.getTracks()) track.stop();
      void context.close();
    },
  };
}
