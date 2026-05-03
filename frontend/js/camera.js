/**
 * camera.js – webcam management utility
 * Handles start/stop, device switching, canvas snapshot.
 */

const Camera = (() => {
  let stream = null;
  let devices = [];
  let currentDeviceIdx = 0;

  /** Enumerate all video input devices */
  async function loadDevices() {
    const all = await navigator.mediaDevices.enumerateDevices();
    devices = all.filter(d => d.kind === 'videoinput');
  }

  /**
   * Start the camera on a <video> element.
   * @param {HTMLVideoElement} video
   * @param {number} [deviceIdx=0]
   */
  async function start(video, deviceIdx = 0) {
    if (stream) stop();
    
    try {
      // First, try to get ANY video stream to trigger the permission prompt.
      // This ensures that enumerateDevices() returns labels and IDs correctly.
      if (devices.length === 0) {
        const tempStream = await navigator.mediaDevices.getUserMedia({ video: true });
        tempStream.getTracks().forEach(t => t.stop()); // Stop it immediately
        await loadDevices();
      }

      currentDeviceIdx = deviceIdx % (devices.length || 1);
      
      const constraints = {
        video: devices.length > 0
          ? { deviceId: { exact: devices[currentDeviceIdx].deviceId }, width: { ideal: 640 }, height: { ideal: 480 } }
          : { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
        audio: false,
      };

      console.log('Starting camera with constraints:', constraints);
      stream = await navigator.mediaDevices.getUserMedia(constraints);
      video.srcObject = stream;
      
      await new Promise((resolve, reject) => {
        video.onloadedmetadata = () => resolve();
        video.onerror = (err) => reject(err);
        // Timeout just in case
        setTimeout(() => resolve(), 3000);
      });

      await video.play();
      return stream;
    } catch (err) {
      console.error('Camera start error:', err);
      // Fallback: try simplest possible constraints
      if (deviceIdx === 0) {
        console.warn('Attempting fallback to simple video constraints...');
        stream = await navigator.mediaDevices.getUserMedia({ video: true });
        video.srcObject = stream;
        await video.play();
        return stream;
      }
      throw err;
    }
  }

  /** Switch to the next available camera */
  async function switchCamera(video) {
    const nextIdx = (currentDeviceIdx + 1) % Math.max(devices.length, 1);
    return start(video, nextIdx);
  }

  /** Stop all tracks */
  function stop() {
    if (stream) {
      stream.getTracks().forEach(t => t.stop());
      stream = null;
    }
  }

  /**
   * Capture a frame from video onto a <canvas> and return a base64 JPEG.
   * @param {HTMLVideoElement} video
   * @param {number} [quality=0.85]
   * @returns {string} base64 data-URL
   */
  function captureFrame(video, quality = 0.85) {
    const canvas = document.createElement('canvas');
    canvas.width  = video.videoWidth  || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext('2d');
    // Un-mirror so the server sees the correct orientation
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', quality);
  }

  /**
   * Draw a face detection box on the overlay canvas.
   * @param {HTMLCanvasElement} overlay
   * @param {HTMLVideoElement}  video
   * @param {{x,y,w,h}|null}   box  – null to clear
   * @param {string}            color
   */
  function drawBox(overlay, video, box, color = '#00dcff') {
    overlay.width  = video.videoWidth  || 640;
    overlay.height = video.videoHeight || 480;
    const ctx = overlay.getContext('2d');
    ctx.clearRect(0, 0, overlay.width, overlay.height);
    if (!box) return;

    ctx.strokeStyle = color;
    ctx.lineWidth   = 2;
    ctx.shadowColor = color;
    ctx.shadowBlur  = 8;
    ctx.strokeRect(box.x, box.y, box.w, box.h);

    // Corner accents
    const c = 14;
    ctx.lineWidth = 3;
    [[box.x, box.y, c, 0, 0, c], [box.x+box.w, box.y, -c, 0, 0, c],
     [box.x, box.y+box.h, c, 0, 0, -c], [box.x+box.w, box.y+box.h, -c, 0, 0, -c]]
    .forEach(([x,y,dx1,dy1,dx2,dy2]) => {
      ctx.beginPath();
      ctx.moveTo(x+dx1, y+dy1);
      ctx.lineTo(x, y);
      ctx.lineTo(x+dx2, y+dy2);
      ctx.stroke();
    });
  }

  return { start, stop, switchCamera, captureFrame, drawBox };
})();

window.Camera = Camera;
