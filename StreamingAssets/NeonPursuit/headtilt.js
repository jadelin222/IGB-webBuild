// Neon Pursuit: head-tilt steering in the browser.
// Webcam -> MediaPipe Face Landmarker -> the line between the outer eye corners -> head roll in degrees.
// Results go to window.__headTilt (state, roll), which the game polls through HeadTilt.jslib.
// A small mirrored camera preview in the corner shows the player what the game sees.
import { FaceLandmarker, FilesetResolver } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs";

const WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";
const MODEL = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
const RIGHT_EYE_OUTER = 33, LEFT_EYE_OUTER = 263; // the subject's own right / left

const ht = window.__headTilt = window.__headTilt || { state: 0, roll: 0, running: false, error: "" };
let landmarker = null, video = null, stream = null, preview = null, ctx = null, looping = false, lastFrame = -1;

async function createLandmarker(delegate) {
  const files = await FilesetResolver.forVisionTasks(WASM);
  return FaceLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: MODEL, delegate },
    runningMode: "VIDEO",
    numFaces: 1,
  });
}

async function start() {
  ht.state = 1;
  ht.granted = false;
  try {
    // Ask for the camera first, so the browser's permission prompt shows at once (the face model is a few MB).
    stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: "user" }, audio: false });
    ht.granted = true; // the game waits for this answer before it begins
    if (!ht.running) { stopStream(); return; } // switched off while starting
    if (!landmarker) {
      try { landmarker = await createLandmarker("GPU"); }
      catch (e) { landmarker = await createLandmarker("CPU"); }
    }
    if (!ht.running) { stopStream(); return; }
    if (!video) {
      video = document.createElement("video");
      video.playsInline = true;
      video.muted = true;
    }
    video.srcObject = stream;
    await video.play();
    showPreview(true);
    ht.state = 3;
    if (!looping) { looping = true; requestAnimationFrame(loop); }
  } catch (e) {
    console.warn("Head tilt steering:", e);
    ht.error = (e && (e.name || e.message)) || String(e);
    ht.state = -1;
    ht.running = false;
    stopStream();
  }
}

function loop() {
  if (!ht.running) { looping = false; return; }
  if (video && video.readyState >= 2 && video.currentTime !== lastFrame) {
    lastFrame = video.currentTime;
    const result = landmarker.detectForVideo(video, performance.now());
    const face = result.faceLandmarks && result.faceLandmarks[0];
    if (face) {
      const a = face[RIGHT_EYE_OUTER], b = face[LEFT_EYE_OUTER];
      const dx = (b.x - a.x) * video.videoWidth, dy = (b.y - a.y) * video.videoHeight;
      ht.roll = Math.atan2(dy, dx) * 180 / Math.PI; // tilting toward your right shoulder makes this negative
      ht.state = 2;
      draw(a, b);
    } else {
      ht.state = 3;
      draw(null, null);
    }
  }
  requestAnimationFrame(loop);
}

function showPreview(on) {
  if (on && !preview) {
    preview = document.createElement("canvas");
    preview.width = 192; preview.height = 144;
    Object.assign(preview.style, {
      position: "fixed", left: "12px", bottom: "12px", width: "192px", height: "144px", zIndex: 1000,
      border: "2px solid #ffb02e", borderRadius: "6px", opacity: "0.9", pointerEvents: "none", background: "#000",
    });
    ctx = preview.getContext("2d");
  }
  if (!preview) return;
  if (on && !preview.parentNode) document.body.appendChild(preview);
  if (!on && preview.parentNode) preview.parentNode.removeChild(preview);
}

function draw(a, b) {
  if (!ctx) return;
  const w = preview.width, h = preview.height;
  // Mirrored, like a mirror: tilt right and the picture tilts right.
  ctx.save();
  ctx.translate(w, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(video, 0, 0, w, h);
  if (a && b) {
    ctx.strokeStyle = "#ffb02e";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(a.x * w, a.y * h);
    ctx.lineTo(b.x * w, b.y * h);
    ctx.stroke();
  }
  ctx.restore();
  ctx.fillStyle = "rgba(0,0,0,0.55)";
  ctx.fillRect(0, h - 18, w, 18);
  ctx.fillStyle = a ? "#ffb02e" : "#ff5050";
  ctx.font = "bold 12px sans-serif";
  ctx.fillText(a ? "HEAD TILT STEERING" : "NO FACE - LOOK AT THE CAMERA", 6, h - 5);
}

function stopStream() {
  if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
  showPreview(false);
}

function stop() {
  ht.running = false;
  ht.state = 0;
  stopStream();
}

ht.start = start;
ht.stop = stop;
ht.loading = false;
if (ht.running) start();
