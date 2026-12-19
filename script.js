const canvas = document.getElementById('game');
const gl = canvas.getContext('webgl', { antialias: true, alpha: false });
const speedDisplay = document.getElementById('speed');
const speedBar = document.getElementById('speedBar');
const gearDisplay = document.getElementById('gear');
const driveState = document.getElementById('driveState');
const toast = document.getElementById('toast');
const loginScreen = document.getElementById('loginScreen');
const loginForm = document.getElementById('loginForm');
const loginFeedback = document.getElementById('loginFeedback');
const loginTitle = document.getElementById('loginTitle');
const loginSubmit = document.getElementById('loginSubmit');
const signupText = document.getElementById('signupText');
const signupToggle = document.getElementById('signupToggle');
let isSignup = false;

loginForm.addEventListener('submit', event => {
  event.preventDefault();
  loginScreen.classList.add('is-hidden');
});

document.getElementById('googleLogin').addEventListener('click', () => {
  loginFeedback.textContent = 'Login Google belum tersedia. Gunakan email untuk masuk.';
});
document.getElementById('forgotPassword').addEventListener('click', () => {
  loginFeedback.textContent = 'Fitur reset password belum tersedia.';
});
signupToggle.addEventListener('click', () => {
  isSignup = !isSignup;
  loginTitle.textContent = isSignup ? 'Create account' : 'Welcome back';
  loginSubmit.textContent = isSignup ? 'Buat akun' : 'Sign in';
  signupText.textContent = isSignup ? 'Sudah punya akun?' : 'Belum punya akun?';
  signupToggle.textContent = isSignup ? 'Masuk' : 'Daftar';
  document.getElementById('loginPassword').autocomplete = isSignup ? 'new-password' : 'current-password';
  loginFeedback.textContent = '';
});

if (!gl) {
  toast.textContent = 'WEBGL TIDAK TERSEDIA DI BROWSER INI';
  toast.classList.add('show');
  throw new Error('WebGL is not supported');
}

const vertexShaderSource = `
  attribute vec3 aPosition;
  attribute vec3 aColor;
  uniform mat4 uProjection;
  uniform mat4 uView;
  varying vec3 vColor;
  varying float vFog;
  void main() {
    vec4 viewPosition = uView * vec4(aPosition, 1.0);
    gl_Position = uProjection * viewPosition;
    vColor = aColor;
    vFog = clamp((-viewPosition.z - 45.0) / 210.0, 0.0, 0.76);
  }
`;
const fragmentShaderSource = `
  precision mediump float;
  varying vec3 vColor;
  varying float vFog;
  void main() {
    vec3 sky = vec3(0.48, 0.72, 0.83);
    gl_FragColor = vec4(mix(vColor, sky, vFog), 1.0);
  }
`;

function createShader(type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader));
  }
  return shader;
}
const program = gl.createProgram();
gl.attachShader(program, createShader(gl.VERTEX_SHADER, vertexShaderSource));
gl.attachShader(program, createShader(gl.FRAGMENT_SHADER, fragmentShaderSource));
gl.linkProgram(program);
if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
gl.useProgram(program);

const positionLocation = gl.getAttribLocation(program, 'aPosition');
const colorLocation = gl.getAttribLocation(program, 'aColor');
const projectionLocation = gl.getUniformLocation(program, 'uProjection');
const viewLocation = gl.getUniformLocation(program, 'uView');
const vertexBuffer = gl.createBuffer();
gl.enable(gl.DEPTH_TEST);
gl.enable(gl.CULL_FACE);
gl.cullFace(gl.BACK);

const keys = Object.create(null);
const touch = { left: false, right: false, gas: false, brake: false };
const vehicleLights = { headlights: false, left: false, right: false, hazard: false };
const car = { speed: 0, x: 0, steer: 0, yaw: 0, distance: 0, slip: 0 };
const transmission = { mode: 'auto', gear: 'D' };
const manualGearMaxSpeeds = [0, 45, 80, 120, 160, 205, 250];
const traffic = Array.from({ length: 20 }, (_, i) => ({
  distance: 1100 + i * 1050,
  lane: i % 2 ? -1 : 1,
  speed: 100 + (i * 17) % 71,
  color: [[0.10,0.40,0.73],[0.90,0.63,0.12],[0.12,0.58,0.43],[0.58,0.20,0.66],[0.83,0.83,0.78]][i % 5]
}));
let lastCollision = 0;
let width = 0;
let height = 0;
let previousTime = 0;
let toastTimer = 0;
let lastDriftToast = 0;

function resize() {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  width = rect.width;
  height = rect.height;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  gl.viewport(0, 0, canvas.width, canvas.height);
}
window.addEventListener('resize', resize);
resize();

function setKey(event, down) {
  const key = event.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) event.preventDefault();
  const justPressed = down && !keys[key];
  keys[key] = down;
  if (!justPressed) return;
  if (key === 'r') resetCar();
  if (key === 'h') startHorn();
  if (key === 'm') {
    transmission.mode = transmission.mode === 'auto' ? 'manual' : 'auto';
    if (transmission.mode === 'auto') transmission.gear = 'D';
    else transmission.gear = String(Math.max(1, Math.min(6, Math.floor(car.speed / 43) + 1)));
    showToast(transmission.mode === 'manual' ? 'MODE MANUAL' : 'MODE OTOMATIS');
  }
  if (key === 'q') {
    if (transmission.mode === 'auto') {
      transmission.gear = transmission.gear === 'D' ? 'N' : transmission.gear === 'N' ? 'R' : 'D';
    } else if (transmission.gear === 'R' || transmission.gear === '1') {
      transmission.gear = 'R';
    } else {
      transmission.gear = String(Number(transmission.gear) - 1);
    }
  }
  if (key === 'e') {
    if (transmission.mode === 'manual') {
      transmission.gear = transmission.gear === 'R' ? '1' : String(Math.min(6, Number(transmission.gear) + 1));
    } else if (transmission.gear === 'R' || transmission.gear === 'N') {
      transmission.gear = 'D';
    }
  }
  if (key === 'l') {
    vehicleLights.headlights = !vehicleLights.headlights;
    showToast(vehicleLights.headlights ? 'LAMPU UTAMA MENYALA' : 'LAMPU UTAMA MATI');
  }
  if (key === 'z') {
    vehicleLights.left = !vehicleLights.left;
    vehicleLights.right = false;
    vehicleLights.hazard = false;
  }
  if (key === 'c') {
    vehicleLights.right = !vehicleLights.right;
    vehicleLights.left = false;
    vehicleLights.hazard = false;
  }
  if (key === 'x') {
    vehicleLights.hazard = !vehicleLights.hazard;
    vehicleLights.left = false;
    vehicleLights.right = false;
  }
}
window.addEventListener('keydown', event => setKey(event, true));
window.addEventListener('keyup', event => {
  setKey(event, false);
  if (event.key.toLowerCase() === 'h') stopHorn();
});
window.addEventListener('blur', () => {
  Object.keys(keys).forEach(key => keys[key] = false);
  Object.keys(touch).forEach(key => touch[key] = false);
  stopHorn();
});

document.querySelectorAll('[data-control]').forEach(button => {
  const control = button.dataset.control;
  button.addEventListener('pointerdown', event => {
    event.preventDefault();
    touch[control] = true;
    button.setPointerCapture(event.pointerId);
  });
  const release = () => touch[control] = false;
  button.addEventListener('pointerup', release);
  button.addEventListener('pointercancel', release);
  button.addEventListener('lostpointercapture', release);
});

let audioContext;
let hornOscillators = [];
let hornGain;
function startHorn() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass || hornOscillators.length) return;
  if (!audioContext) audioContext = new AudioContextClass();
  if (audioContext.state === 'suspended') audioContext.resume();

  const now = audioContext.currentTime;
  hornGain = audioContext.createGain();
  hornGain.gain.setValueAtTime(0.001, now);
  hornGain.gain.linearRampToValueAtTime(0.16, now + 0.04);
  hornGain.connect(audioContext.destination);
  [390, 490].forEach(frequency => {
    const oscillator = audioContext.createOscillator();
    oscillator.type = 'triangle';
    oscillator.frequency.setValueAtTime(frequency, now);
    oscillator.connect(hornGain);
    oscillator.start(now);
    hornOscillators.push(oscillator);
  });
}
function stopHorn() {
  if (!audioContext || !hornOscillators.length) return;
  const now = audioContext.currentTime;
  hornGain.gain.cancelScheduledValues(now);
  hornGain.gain.setTargetAtTime(0.001, now, 0.035);
  const oscillators = hornOscillators;
  hornOscillators = [];
  setTimeout(() => oscillators.forEach(oscillator => {
    try { oscillator.stop(); } catch (_) {}
    oscillator.disconnect();
  }), 180);
}

function resetCar() {
  car.speed = 0;
  car.x = 0;
  car.steer = 0;
  car.yaw = 0;
  car.slip = 0;
  showToast('MOBIL DI-RESET — SIAP MELAJU!');
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 1700);
}

function trackCurve(z) {
  return 0;
}

const vertices = [];
function triangle(a, b, c, color) {
  vertices.push(...a, ...color, ...b, ...color, ...c, ...color);
}
function quad(a, b, c, d, color) {
  triangle(a, b, c, color);
  triangle(a, c, d, color);
}
function box(x, y, z, sx, sy, sz, color) {
  const x0 = x - sx / 2, x1 = x + sx / 2;
  const y0 = y - sy / 2, y1 = y + sy / 2;
  const z0 = z - sz / 2, z1 = z + sz / 2;
  quad([x0,y0,z0],[x0,y1,z0],[x1,y1,z0],[x1,y0,z0], color);
  quad([x1,y0,z1],[x1,y1,z1],[x0,y1,z1],[x0,y0,z1], color);
  quad([x0,y0,z1],[x0,y1,z1],[x0,y1,z0],[x0,y0,z0], color);
  quad([x1,y0,z0],[x1,y1,z0],[x1,y1,z1],[x1,y0,z1], color);
  quad([x0,y1,z0],[x0,y1,z1],[x1,y1,z1],[x1,y1,z0], color);
  quad([x0,y0,z1],[x0,y0,z0],[x1,y0,z0],[x1,y0,z1], color);
}
function cone(x, y, z, radius, h, color, sides = 6) {
  const top = [x, y + h, z];
  for (let i = 0; i < sides; i++) {
    const a = i * Math.PI * 2 / sides;
    const b = (i + 1) * Math.PI * 2 / sides;
    const p1 = [x + Math.cos(a) * radius, y, z + Math.sin(a) * radius];
    const p2 = [x + Math.cos(b) * radius, y, z + Math.sin(b) * radius];
    triangle(p1, p2, top, color);
  }
}
function addTree(x, z, size, variant) {
  const colors = variant ? [[0.16,0.34,0.24],[0.22,0.43,0.29],[0.28,0.49,0.32]] : [[0.20,0.39,0.26],[0.28,0.49,0.31],[0.36,0.55,0.34]];
  box(x, size * 0.55, z, size * 0.18, size * 1.1, size * 0.18, [0.34,0.25,0.15]);
  cone(x, size * 0.55, z, size * 0.55, size * 1.25, colors[0]);
  cone(x, size * 1.1, z, size * 0.43, size * 1.1, colors[1]);
  cone(x, size * 1.62, z, size * 0.31, size * 0.95, colors[2]);
}

function addVehicle(x, z, bodyColor, yaw = 0, bob = 0, scale = 1, isPlayer = false) {
  const save = vertices.splice(0);
  const local = [];
  const dark = [0.07,0.08,0.09];
  box(0, 0.54, 0, 2.15, 0.55, 4.1, bodyColor);
  box(0, 0.79, 0.22, 1.88, 0.38, 2.55, bodyColor.map(v => Math.min(1, v * 1.12)));
  box(0, 1.08, 0.53, 1.42, 0.58, 1.55, [0.14,0.25,0.30]);
  box(0, 1.08, -1.25, 1.36, 0.52, 0.78, [0.13,0.23,0.28]);
  box(-0.79, 0.46, 0.72, 0.20, 0.48, 0.72, dark);
  box(0.79, 0.46, 0.72, 0.20, 0.48, 0.72, dark);
  box(-0.79, 0.46, -1.22, 0.20, 0.48, 0.72, dark);
  box(0.79, 0.46, -1.22, 0.20, 0.48, 0.72, dark);
  box(-0.72, 0.61, -2.08, 0.40, 0.18, 0.08, [0.98,0.12,0.08]);
  box(0.72, 0.61, -2.08, 0.40, 0.18, 0.08, [0.98,0.12,0.08]);
  const blinkOn = Math.floor(performance.now() / 420) % 2 === 0;
  const leftSignalOn = isPlayer && blinkOn && (vehicleLights.left || vehicleLights.hazard);
  const rightSignalOn = isPlayer && blinkOn && (vehicleLights.right || vehicleLights.hazard);
  const signalBright = [1.00,0.48,0.04], signalDim = [0.24,0.13,0.04];
  box(0.91, 0.62, -2.11, 0.22, 0.17, 0.09, leftSignalOn ? signalBright : signalDim);
  box(-0.91, 0.62, -2.11, 0.22, 0.17, 0.09, rightSignalOn ? signalBright : signalDim);
  box(-0.72, 0.69, 2.08, 0.42, 0.16, 0.08, isPlayer && !vehicleLights.headlights ? [0.42,0.38,0.25] : [1.00,0.91,0.65]);
  box(0.72, 0.69, 2.08, 0.42, 0.16, 0.08, isPlayer && !vehicleLights.headlights ? [0.42,0.38,0.25] : [1.00,0.91,0.65]);
  box(0.91, 0.69, 2.11, 0.22, 0.15, 0.09, isPlayer && blinkOn && (vehicleLights.left || vehicleLights.hazard) ? signalBright : signalDim);
  box(-0.91, 0.69, 2.11, 0.22, 0.15, 0.09, isPlayer && blinkOn && (vehicleLights.right || vehicleLights.hazard) ? signalBright : signalDim);
  box(0, 0.91, -2.10, 1.62, 0.12, 0.12, dark);
  local.push(...vertices);
  vertices.length = 0;
  vertices.push(...save);
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  for (let i = 0; i < local.length; i += 6) {
    const lx = local[i] * scale, lz = local[i + 2] * scale;
    vertices.push(
      (lx * cos + lz * sin) + x,
      local[i + 1] * scale + bob,
      -lx * sin + lz * cos + z,
      local[i + 3], local[i + 4], local[i + 5]
    );
  }
}
function addCar() {
  const bob = Math.sin(car.distance * 0.0016) * Math.min(car.speed / 300, 2) * 0.035;
  // A stronger body rotation makes steering visible from the chase camera.
  addVehicle(car.x * 5, 0, [0.82,0.12,0.08], car.yaw * 0.52 + car.slip * 0.22, bob, 1, true);
}

function addScene() {
  vertices.length = 0;
  // Wide terrain plane beneath the road.
  quad([-180,-0.12,250],[180,-0.12,250],[180,-0.12,-18],[-180,-0.12,-18],[0.31,0.43,0.25]);
  const cameraCurve = trackCurve(car.distance);
  const roadHalf = 5.5;
  for (let z = -18; z < 250; z += 4) {
    const z2 = z + 4;
    const center1 = (trackCurve(car.distance + z * 70) - cameraCurve) * 0.006;
    const center2 = (trackCurve(car.distance + z2 * 70) - cameraCurve) * 0.006;
    const stripe = Math.floor((car.distance / 10 + z) / 8) % 2;
    const roadColor = stripe ? [0.25,0.27,0.28] : [0.28,0.30,0.31];
    const grassColor = stripe ? [0.37,0.51,0.28] : [0.32,0.46,0.25];
    quad([center1-20,-0.08,z],[center2-20,-0.08,z2],[center2-6,-0.08,z2],[center1-6,-0.08,z],grassColor);
    quad([center1+6,-0.08,z],[center2+6,-0.08,z2],[center2+20,-0.08,z2],[center1+20,-0.08,z],grassColor);
    quad([center1-roadHalf-0.55,0.005,z],[center2-roadHalf-0.55,0.005,z2],[center2+roadHalf+0.55,0.005,z2],[center1+roadHalf+0.55,0.005,z],[0.72,0.69,0.56]);
    quad([center1-roadHalf,0.025,z],[center2-roadHalf,0.025,z2],[center2+roadHalf,0.025,z2],[center1+roadHalf,0.025,z],roadColor);
    const markOn = Math.floor((car.distance / 10 + z) / 13) % 2 === 0;
    if (markOn) {
      quad([center1-0.09,0.04,z],[center2-0.09,0.04,z2],[center2+0.09,0.04,z2],[center1+0.09,0.04,z],[0.88,0.86,0.72]);
    }
    for (const side of [-1,1]) {
      const edgeX1 = center1 + side * (roadHalf - 0.22);
      const edgeX2 = center2 + side * (roadHalf - 0.22);
      quad([edgeX1-0.08,0.045,z],[edgeX2-0.08,0.045,z2],[edgeX2+0.08,0.045,z2],[edgeX1+0.08,0.045,z],[0.91,0.87,0.73]);
    }
  }

  // Distant, faceted hills add depth to the horizon.
  for (let i = 0; i < 15; i++) {
    const x = -115 + i * 16;
    const peak = 20 + (Math.sin(i * 3.1) + 1) * 8;
    const shade = 0.34 + (i % 3) * 0.035;
    triangle([x-13,0,185],[x,peak,185],[x+17,0,185],[shade,shade+0.12,shade+0.10]);
  }

  const firstTree = Math.floor(car.distance / 180);
  for (let i = 0; i < 15; i++) {
    const segment = firstTree + i;
    const z = 12 + i * 16 - (car.distance % 180) / 11.25;
    if (z < 5 || z > 235) continue;
    const roadCenter = (trackCurve(car.distance + z * 70) - cameraCurve) * 0.006;
    const size = 1.4 + Math.min(z / 90, 1.2);
    const sway = Math.sin(segment * 12.45) * 1.8;
    addTree(roadCenter - 9.5 - sway, z, size, segment % 2);
    addTree(roadCenter + 9.5 + sway, z, size * 0.86, (segment + 1) % 2);
  }

  // A small city corridor gives the road a lived-in skyline.
  const cityStart = Math.floor(car.distance / 1750);
  for (let i = 0; i < 11; i++) {
    const z = 18 + i * 22 - (car.distance % 1750) / 70;
    if (z < 8 || z > 238) continue;
    const segment = cityStart + i;
    const roadCenter = (trackCurve(car.distance + z * 70) - cameraCurve) * 0.006;
    for (const side of [-1, 1]) {
      const seed = Math.abs(Math.sin(segment * 12.7 + side * 4.1));
      const w = 5 + seed * 4.5;
      const h = 7 + Math.abs(Math.sin(segment * 3.8 + side)) * 17;
      const bx = roadCenter + side * (13 + seed * 5 + w * 0.35);
      const facade = [0.31 + seed * 0.18, 0.36 + seed * 0.16, 0.39 + seed * 0.17];
      box(bx, h / 2, z, w, h, 12 + seed * 5, facade);
      box(bx, h + 0.18, z, w + 0.25, 0.36, 12.3 + seed * 5, [0.22,0.27,0.29]);
      const faceX = bx - side * (w / 2 + 0.04);
      for (let floor = 1.5; floor < h - 0.5; floor += 3.1) {
        for (let column = -1; column <= 1; column++) {
          box(faceX, floor, z + column * 2.5, 0.07, 1.25, 1.35,
            seed > 0.5 ? [0.62,0.76,0.76] : [0.31,0.49,0.57]);
        }
      }
    }
  }

  if (vehicleLights.headlights) {
    for (const side of [-1, 1]) {
      const nearCenter = (trackCurve(car.distance + 3 * 70) - cameraCurve) * 0.006;
      const farCenter = (trackCurve(car.distance + 34 * 70) - cameraCurve) * 0.006;
      const nearX = car.x * 5 + nearCenter + side * 0.72;
      const farX = farCenter + car.x * 5 + side * 2.8;
      quad([nearX - 0.32,0.048,3],[nearX + 0.32,0.048,3],[farX + side * 2.1,0.048,34],[farX - side * 2.1,0.048,34],[0.37,0.36,0.25]);
    }
  }

  for (const vehicle of traffic) {
    const z = (vehicle.distance - car.distance) / 70;
    if (z < -8 || z > 240) continue;
    const roadCenter = (trackCurve(vehicle.distance) - cameraCurve) * 0.006;
    const x = roadCenter + vehicle.lane * 3.0;
    const curveAhead = (trackCurve(vehicle.distance + 80) - trackCurve(vehicle.distance - 80)) * 0.006;
    addVehicle(x, z, vehicle.color, Math.atan(curveAhead) * 0.55, 0, 0.88);
  }
  addCar();
}

function perspective(fov, aspect, near, far) {
  const f = 1 / Math.tan(fov / 2);
  const nf = 1 / (near - far);
  return new Float32Array([
    f / aspect,0,0,0, 0,f,0,0, 0,0,(far + near) * nf,-1, 0,0,(2 * far * near) * nf,0
  ]);
}
function lookAt(eye, target, up) {
  let zx = eye[0]-target[0], zy = eye[1]-target[1], zz = eye[2]-target[2];
  let length = Math.hypot(zx,zy,zz) || 1; zx/=length; zy/=length; zz/=length;
  let xx = up[1]*zz-up[2]*zy, xy = up[2]*zx-up[0]*zz, xz = up[0]*zy-up[1]*zx;
  length = Math.hypot(xx,xy,xz) || 1; xx/=length; xy/=length; xz/=length;
  const yx = zy*xz-zz*xy, yy = zz*xx-zx*xz, yz = zx*xy-zy*xx;
  return new Float32Array([
    xx,yx,zx,0, xy,yy,zy,0, xz,yz,zz,0,
    -(xx*eye[0]+xy*eye[1]+xz*eye[2]),
    -(yx*eye[0]+yy*eye[1]+yz*eye[2]),
    -(zx*eye[0]+zy*eye[1]+zz*eye[2]),1
  ]);
}

function update(dt) {
  const gas = keys.w || keys.arrowup || touch.gas;
  const brake = keys.s || keys.arrowdown || touch.brake;
  const left = keys.a || keys.arrowleft || touch.left;
  const right = keys.d || keys.arrowright || touch.right;
  const handbrake = keys[' '];
  const reverse = transmission.gear === 'R';
  const inGear = transmission.gear !== 'N';
  const gearLimit = transmission.mode === 'manual'
    ? (reverse ? 35 : manualGearMaxSpeeds[Number(transmission.gear)] || 250)
    : reverse ? 35 : 250;
  if (gas && inGear) car.speed += (28 + Math.max(0, gearLimit - car.speed) * 0.12) * dt;
  else car.speed -= 5 * dt;
  if (brake) car.speed -= (car.speed > 4 ? 120 : 65) * dt;
  car.speed = Math.max(0, Math.min(gearLimit, car.speed));
  const steerInput = (left ? 1 : 0) - (right ? 1 : 0);
  car.speed -= Math.abs(steerInput) * Math.max(0, car.speed - 70) * 0.075 * dt;
  car.speed = Math.max(0, Math.min(250, car.speed));
  car.steer += (steerInput - car.steer) * Math.min(1, dt * 4.5);
  const turnPower = 0.42 + car.speed / 235;
  // Steering changes the car's lane position; releasing the keys keeps that position.
  car.x += car.steer * turnPower * dt * (car.speed / 62 + 0.15);
  car.x = Math.max(-1.55, Math.min(1.55, car.x));
  car.yaw += (car.steer * Math.min(1, car.speed / 100) * 0.92 - car.yaw) * Math.min(1, dt * (handbrake ? 2 : 5));
  car.slip += ((handbrake ? car.steer * Math.min(1, car.speed / 90) : 0) - car.slip) * Math.min(1, dt * 2.4);
  if (car.x > 0.91 || car.x < -0.91) {
    car.speed = Math.max(0, car.speed - 42 * dt);
    car.x = Math.max(-1.2, Math.min(1.2, car.x));
  }
  car.distance += car.speed * dt * 1.42 * (reverse ? -1 : 1);
  for (let i = 0; i < traffic.length; i++) {
    const vehicle = traffic[i];
    vehicle.distance += vehicle.speed * dt * 1.42;
    // Recycle bots well beyond the visible horizon so traffic never pops in nearby.
    if (vehicle.distance < car.distance - 500) vehicle.distance = car.distance + 28000 + i * 1400;
    const z = (vehicle.distance - car.distance) / 70;
    if (Math.abs(z) < 3.4 && Math.abs(car.x * 5 - vehicle.lane * 3) < 2.0 && Date.now() - lastCollision > 850) {
      const impactSide = Math.sign(car.x * 5 - vehicle.lane * 3) || (vehicle.lane > 0 ? -1 : 1);
      car.speed *= 0.62;
      car.x = Math.max(-1.55, Math.min(1.55, car.x + impactSide * 0.32));
      car.yaw += impactSide * 0.16;
      vehicle.speed = Math.max(35, vehicle.speed - 12);
      vehicle.distance += 150;
      lastCollision = Date.now();
      showToast('TABRAKAN! HATI-HATI DI JALAN');
    }
  }
  const kmh = Math.round(car.speed);
  speedDisplay.textContent = kmh;
  speedBar.style.width = `${Math.min(100, kmh / 250 * 100)}%`;
  if (transmission.mode === 'auto' && transmission.gear === 'D') {
    transmission.gear = 'D';
  }
  gearDisplay.textContent = transmission.mode === 'auto'
    ? transmission.gear === 'D' && kmh > 0 ? String(Math.min(6, Math.floor(kmh / 43) + 1)) : transmission.gear
    : transmission.gear;
  const driveStatus = car.x > 0.88 || car.x < -0.88 ? 'DI LUAR JALUR' : handbrake && kmh > 20 ? 'DRIFT MODE' : kmh < 2 ? 'SIAP JALAN' : 'SPORT MODE';
  driveState.textContent = `${transmission.mode === 'manual' ? 'MANUAL' : 'OTOMATIS'} • ${driveStatus}`;
  if (handbrake && car.speed > 45 && Date.now() - lastDriftToast > 1300) {
    showToast('DRIFT! TAHAN ARAH UNTUK MELUNCUR');
    lastDriftToast = Date.now();
  }
}

function draw() {
  const sky = [0.48,0.72,0.83,1];
  gl.clearColor(...sky);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  addScene();
  const aspect = width / Math.max(1, height);
  gl.uniformMatrix4fv(projectionLocation, false, perspective(Math.PI / 3.2, aspect, 0.1, 320));
  const cameraY = height < 520 ? 2.05 : 2.45;
  gl.uniformMatrix4fv(viewLocation, false, lookAt([0,cameraY,-7],[0,0.8,22],[0,1,0]));
  const data = new Float32Array(vertices);
  const vertexCount = data.length / 6;
  gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(positionLocation);
  gl.vertexAttribPointer(positionLocation, 3, gl.FLOAT, false, 24, 0);
  gl.enableVertexAttribArray(colorLocation);
  gl.vertexAttribPointer(colorLocation, 3, gl.FLOAT, false, 24, 12);
  gl.drawArrays(gl.TRIANGLES, 0, vertexCount);
}

function frame(time) {
  const dt = Math.min((time - previousTime) / 1000 || 0, 0.04);
  previousTime = time;
  update(dt);
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
