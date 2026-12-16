import { selectRegion, cropFrame } from './region.js';

// Keep the picker in the clicked window so it has focus and user activation.
export class CaptureSession {
  stream = null;
  target = null;
  busy = false;
  generation = 0;
  region = null;
  picker = null;

  constructor(onChange, onFrame, onError) {
    this.onChange = onChange;
    this.onFrame = onFrame;
    this.onError = onError;
  }

  stop() {
    if (this.busy && !this.stream) window.floatshot?.cancelPicker();
    this.generation++;
    this.picker?.abort();
    this.picker = null;
    this.region = null;
    this.stream?.getTracks().forEach(track => track.stop());
    this.stream = null;
    this.target = null;
    this.busy = false;
    this.onChange();
  }

  async shoot(source, continuous, select = false, manual = false) {
    if (this.busy) return;
    const current = ++this.generation;
    let first = !this.stream;
    this.busy = true;
    this.onChange();
    try {
      if (window.floatshot) {
        const target = await window.floatshot.target(manual || this.target === 'manual', this.target);
        if (current !== this.generation || source.closed) return;
        if (this.stream && target !== this.target) {
          // On another display even a same-sized frame represents different content.
          this.stream.getTracks().forEach(track => track.stop());
          this.stream = null;
          first = true;
          select = select || !!this.region;
          this.region = null;
        }
        this.target = target;
      }
      if (!this.stream) {
        const options = { video: { displaySurface: 'monitor' }, audio: false, surfaceSwitching: 'exclude' };
        if (source.CaptureController?.prototype.setFocusBehavior) {
          try {
            const controller = new source.CaptureController();
            controller.setFocusBehavior('no-focus-change');
            options.controller = controller;
          } catch {
            // Browsers with older focus options can still display the native chooser.
          }
        }
        const stream = await source.navigator.mediaDevices.getDisplayMedia(options);
        if (current !== this.generation || source.closed) {
          stream.getTracks().forEach(track => track.stop());
          return;
        }
        this.stream = stream;
        const [track] = stream.getVideoTracks();
        track.addEventListener('ended', () => {
          if (this.stream === stream) this.stop();
        }, { once: true });
        this.onChange();
      }
      const [track] = this.stream.getVideoTracks();
      if (track.readyState !== 'live' || !track.enabled) throw new Error('共享已结束，请重新截图。');
      let image;
      try {
        if (window.floatshot) await window.floatshot.prepareFrame();
        if (current !== this.generation) return;
        image = await takeFrame(source, this.stream, track);
      } finally {
        if (window.floatshot) await window.floatshot.restore();
      }
      if (current !== this.generation) return;
      const changed = this.region && (image.width !== this.region.sourceWidth || image.height !== this.region.sourceHeight);
      if (select || changed) {
        // A single capture needs no live stream while the user selects the frozen frame.
        if (!continuous) {
          this.stream.getTracks().forEach(t => t.stop());
          this.stream = null;
        }
        this.picker = new AbortController();
        this.onChange();
        const region = await selectRegion(source, image, {
          changed, stop: continuous ? () => this.stop() : null, signal: this.picker.signal,
        });
        if (current !== this.generation) return;
        this.picker = null;
        if (!region) {
          if (first) this.stop();
          return;
        }
        this.region = region;
      }
      if (!this.region) return this.onFrame(image);
      const cropped = cropFrame(image, this.region);
      image.width = 0;
      this.onFrame(cropped);
    } catch (error) {
      if (current !== this.generation) return;
      this.stop();
      this.onError(error);
    } finally {
      if (current === this.generation) {
        if (!continuous) this.stop();
        else {
          this.busy = false;
          this.onChange();
        }
      }
    }
  }
}

async function takeFrame(source, stream, track) {
  const video = source.document.createElement('video');
  let bitmap, timer;
  const timeout = new Promise((_, reject) => {
    timer = source.setTimeout(() => reject(new Error('等待画面超时，请重新选择共享窗口。')), 10000);
  });
  try {
    if (source.ImageCapture) {
      try {
        bitmap = await Promise.race([new source.ImageCapture(track).grabFrame(), timeout]);
      } catch {
        // Some display capture tracks only support video playback.
      }
    }
    if (!bitmap) {
      video.muted = true;
      video.playsInline = true;
      video.srcObject = stream;
      await Promise.race([video.play(), timeout]);
      if (video.readyState < 2) {
        await Promise.race([new Promise(resolve => video.addEventListener('loadeddata', resolve, { once: true })), timeout]);
      }
    }
    const canvas = document.createElement('canvas');
    canvas.width = bitmap?.width || video.videoWidth;
    canvas.height = bitmap?.height || video.videoHeight;
    if (!canvas.width || !canvas.height || track.muted) throw new Error('共享画面不可用，请重新选择。');
    canvas.getContext('2d').drawImage(bitmap || video, 0, 0);
    return canvas;
  } finally {
    source.clearTimeout(timer);
    bitmap?.close();
    video.srcObject = null;
  }
}
