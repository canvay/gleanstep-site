import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

// ============================================================
// 基础工具
// ============================================================
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
function hash(a, b = 0, c = 0) {
  const n = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}
const C = (hex) => new THREE.Color(hex);

// 主题调色板（宣纸薄雾 / 深墨月夜）；雾色与全站底色令牌一致，透明背景下方混色无接缝（B5/B10）
const DAY = {
  bg: C(0xF7F2E7), fog: C(0xF7F2E7), fogDensity: 0.0105,
  hemiSky: C(0xEDF2F1), hemiGround: C(0xC2B5A0), hemiI: 1.22,
  sun: C(0xFFF8EC), sunI: 1.95
};
const NIGHT = {
  bg: C(0x101922), fog: C(0x101922), fogDensity: 0.0175,
  hemiSky: C(0x2B4258), hemiGround: C(0x0D151B), hemiI: 0.62,
  sun: C(0x9BB6D6), sunI: 0.88
};

// ============================================================
// 渲染器 / 场景 / 正交相机（背景透明，透出全屏 InkCanvas：A6/B5）
// ============================================================
const wrap = document.querySelector('[data-diorama-canvas]');
if (!(wrap instanceof HTMLElement)) throw new Error('缺少 diorama 画布容器');
const measure = () => ({ w: Math.max(1, wrap.clientWidth), h: Math.max(1, wrap.clientHeight) });
let { w, h } = measure();
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.setClearColor(0x000000, 0);
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(w, h);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
wrap.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(DAY.fog.getHex(), DAY.fogDensity);

// 视锥留足宣纸留白，画面重心略上提，底部预留清爽空间
const BASE_FRUSTUM = 21.0;
let aspect = w / h;
const frustumFor = (a) => Math.max(BASE_FRUSTUM, 22.0 / a);
let frustum = frustumFor(aspect);
const camera = new THREE.OrthographicCamera(
  -frustum * aspect / 2, frustum * aspect / 2,
  frustum / 2, -frustum / 2, 0.1, 120
);
camera.position.set(17, 16.2, 17);
camera.lookAt(0, 1.6, 0);

const MIN_ZOOM = 0.7;
const FIT_MARGIN = 0.98; // 内容在每个半轴方向上最多占用 98%，留 2% 画布呼吸边距
const hintEl = document.querySelector('[data-diorama-hint]');
let hintFaded = false;
const fadeHint = () => {
  if (hintFaded || !hintEl) return;
  hintFaded = true;
  hintEl.classList.add('is-faded');
};

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 1.6, 0);
controls.enableDamping = true;
controls.dampingFactor = 0.065;
controls.enablePan = false;
controls.minPolarAngle = 0.42;
controls.maxPolarAngle = 1.36;
controls.enableZoom = true; // 滚轮/双指缩放，上限随内容与视角动态计算使全景不切边，到边界后放行页面滚动
controls.minZoom = MIN_ZOOM;
controls.enableRotate = true;
// 移动端单指拖拽旋转、双指缩放
controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
renderer.domElement.style.touchAction = 'none';
controls.rotateSpeed = 0.72;
controls.update();
controls.addEventListener('start', fadeHint); // 首次拖拽或双指交互后提示淡出

// 捕获阶段接管滚轮：范围内缩放，到达上下边界后不 preventDefault，放行页面滚动
wrap.addEventListener('wheel', (e) => {
  e.stopPropagation();
  const delta = clamp(e.deltaY, -120, 120);
  const next = clamp(camera.zoom * Math.exp(-delta * 0.0015), MIN_ZOOM, zoomFit().max);
  if (Math.abs(next - camera.zoom) < 1e-4) return;
  e.preventDefault();
  camera.zoom = next;
  camera.updateProjectionMatrix();
  controls.update();
  requestStaticRender();
  fadeHint();
}, { capture: true, passive: false });

// 光影
const hemi = new THREE.HemisphereLight(DAY.hemiSky.clone(), DAY.hemiGround.clone(), DAY.hemiI);
scene.add(hemi);

const sun = new THREE.DirectionalLight(DAY.sun.clone(), DAY.sunI);
sun.position.set(13, 19, 11);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -13;
sun.shadow.camera.right = 13;
sun.shadow.camera.top = 14;
sun.shadow.camera.bottom = -11;
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 55;
sun.shadow.bias = -0.00045;
sun.shadow.normalBias = 0.025;
sun.shadow.radius = 3;
scene.add(sun);
scene.add(sun.target);
sun.target.position.set(0, 2.2, 0);

// 材质工厂：所有材质 flatShading
function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({
    color, flatShading: true, roughness: 0.92, metalness: 0.0, ...opts
  });
}
function vcolMat(opts = {}) {
  return new THREE.MeshStandardMaterial({
    vertexColors: true, flatShading: true, roughness: 0.94, metalness: 0.0, ...opts
  });
}

// 线性插值构建三角面（非索引几何体 → 天然硬切面）
function addTri(pos, col, a, b, c, color) {
  pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  if (col) for (let k = 0; k < 3; k++) col.push(color.r, color.g, color.b);
}
function finishGeo(pos, col) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (col) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

// 需要在昼夜切换时做色彩插值的材质（日色取材质自身基色）
const tintPairs = [];
function tintable(m, nightHex) {
  tintPairs.push({ m, day: m.color.clone(), night: C(nightHex) });
  return m;
}

// ============================================================
// 山体轮廓数学模型（山体与石阶共享同一坐标函数）
// ============================================================
const PEAK_H = 10.30;
// 陡缓交替、收束为尖顶的非对称喀斯特山体轮廓
const MAIN_PROFILE = [
  { y: 0.00, r: 5.15 }, { y: 1.05, r: 4.85 }, { y: 1.90, r: 3.60 },
  { y: 2.75, r: 3.45 }, { y: 3.95, r: 2.65 }, { y: 4.70, r: 1.95 },
  { y: 5.75, r: 1.85 }, { y: 7.10, r: 1.28 }, { y: 8.05, r: 1.16 },
  { y: 9.20, r: 0.74 }, { y: 10.30, r: 0.36 }
];
function mainCenter(y) {
  const t = y / PEAK_H;
  return {
    x: Math.sin(t * 1.9) * 0.68 + t * 0.42 + Math.sin(t * 4.2) * 0.10,
    z: -t * 0.48 + Math.cos(t * 2.3) * 0.20 - 0.20
  };
}
function mainMod(theta, y) {
  const t = y / PEAK_H;
  return 1 + 0.13 * Math.sin(3 * theta + 0.65 + t * 1.2)
           + 0.065 * Math.cos(5 * theta - 1.2 - t * 0.8)
           + 0.04 * Math.sin(2 * theta + 2.1 + t * 1.6)
           + 0.02 * Math.cos(7 * theta + 0.4 + t * 1.2);
}
function radiusAtY(y, theta, profile, centerFn, modFn) {
  y = clamp(y, profile[0].y, profile[profile.length - 1].y);
  let idx = 0;
  for (let i = 0; i < profile.length - 1; i++) if (y >= profile[i].y) idx = i;
  const p0 = profile[idx], p1 = profile[idx + 1];
  const t = (y - p0.y) / Math.max(1e-4, p1.y - p0.y);
  // 略有阶地转折的连续坡面，陡段与缓段交替
  const e = smoothstep(0.18, 1.0, t);
  return (p0.r + (p1.r - p0.r) * e) * modFn(theta, y);
}
const mainRadius = (y, theta) => radiusAtY(y, theta, MAIN_PROFILE, mainCenter, mainMod);
function surfacePoint(y, theta, offset = 0) {
  const c = mainCenter(y), r = mainRadius(y, theta) + offset;
  return new THREE.Vector3(c.x + Math.cos(theta) * r, y, c.z + Math.sin(theta) * r);
}

// ============================================================
// 共享坐标的盘山石阶 stairSteps[]  —— 少年动画唯一数据源
// 每项 { pos: THREE.Vector3(脚底落点), yaw: 上行切线朝向 }
// 石阶先于山体构建，以便沿同一轨迹在岩壁凿出石磴凹槽
// ============================================================
const diorama = new THREE.Group();
scene.add(diorama);

const stairSteps = [];
const stairTrack = [];      // { y, th } 盘山轨迹采样，供岩壁凿槽查询
const N_STEPS = 72;
const GROUND_STEPS = 6;      // 山脚草地上从地面起步的缓坡石阶
const STEP_THICK = 0.055;    // 相邻石块垂直面的搭接高度
const STEP_RUN = 0.27;
const STEP_WIDTH = 0.52;     // 草地起步级踏面宽（岩壁级按局部半径自适应加深）
const GROUND_START_Y = 0.16; // 与草地表面齐平的起步高度
const STEP_TOP_Y = 9.30;     // 末级石阶接前方小石亭，亭台不再高过峰尖
const STEP_RISE = (STEP_TOP_Y - GROUND_START_Y) / (N_STEPS - 1);
const STEP_H = STEP_RISE + STEP_THICK; // 所有石阶完全一致的块高
const GROUND_RISE = STEP_RISE;
const BASE_Y = GROUND_START_Y + GROUND_STEPS * STEP_RISE;
const FOOT_OFFSET = 0.02;    // 脚底落在贴近岩面的外露踏面上
const START_FOOT_OFFSET = 0.58; // 起步几级踏上山脚草地

function stepY(i) {
  return GROUND_START_Y + i * STEP_RISE;
}
function stepOffsets(i) {
  const k = clamp(1 - i / GROUND_STEPS, 0, 1);
  const e = k * k * (3 - 2 * k);
  return { foot: lerp(FOOT_OFFSET, START_FOOT_OFFSET, e) };
}

// 石阶采用区别于墨灰山岩的浅暖石色，双色交替呈凿石质感
const stepMat = tintable(mat(0xC8C1B2, { roughness: 0.96 }), 0x7A8894);
const stepMatAlt = tintable(mat(0xBAB3A4, { roughness: 0.96 }), 0x6E7C88);
const stepSideMat = tintable(mat(0x9E9687, { roughness: 0.98 }), 0x5A6874);
const postGeo = new THREE.BoxGeometry(0.06, 0.13, 0.06);

// 先生成原始盘山路径，再做平滑与表面贴合，避免陡缓突变处朝向跳变
const rawSteps = [];
let stheta = -0.82;
for (let i = 0; i < N_STEPS; i++) {
  const y = stepY(i), fo = stepOffsets(i).foot;
  const c = mainCenter(y), r = mainRadius(y, stheta);
  stairTrack.push({ y, th: stheta });
  rawSteps.push({ x: c.x + Math.cos(stheta) * (r + fo), y, z: c.z + Math.sin(stheta) * (r + fo) });
  const dth = STEP_RUN / Math.max(r, 1.55);
  stheta += dth;
}
for (let pass = 0; pass < 6; pass++) {
  const next = rawSteps.map(s => ({ ...s }));
  for (let i = 1; i < N_STEPS - 1; i++) {
    next[i].x = rawSteps[i].x * 0.5 + (rawSteps[i - 1].x + rawSteps[i + 1].x) * 0.25;
    next[i].z = rawSteps[i].z * 0.5 + (rawSteps[i - 1].z + rawSteps[i + 1].z) * 0.25;
  }
  rawSteps.splice(0, rawSteps.length, ...next);
}
// 将平滑后的最终落点写回 stairTrack，使岩壁凿槽与石阶严格同轴
const footPts = [];
for (let i = 0; i < N_STEPS; i++) {
  const s = rawSteps[i], fo = stepOffsets(i).foot;
  const c = mainCenter(s.y);
  const ang = Math.atan2(s.z - c.z, s.x - c.x);
  const r = mainRadius(s.y, ang);
  footPts.push({ x: c.x + Math.cos(ang) * (r + fo), y: s.y, z: c.z + Math.sin(ang) * (r + fo), fo });
  stairTrack[i].th = ang;
}

// 相邻两级石阶共用同一道分界垂直面：石块只在垂直面相接，踏面与体积零重合
function boundaryAt(k) {
  const kk = clamp(k, 0, N_STEPS);
  let px, pz, y, fo;
  if (kk === 0) {
    const a = footPts[0], b = footPts[1];
    px = a.x - (b.x - a.x) * 0.5; pz = a.z - (b.z - a.z) * 0.5; y = a.y - (b.y - a.y) * 0.5; fo = a.fo;
  } else if (kk === N_STEPS) {
    const a = footPts[N_STEPS - 2], b = footPts[N_STEPS - 1];
    px = b.x + (b.x - a.x) * 0.5; pz = b.z + (b.z - a.z) * 0.5; y = b.y + (b.y - a.y) * 0.5; fo = b.fo;
  } else {
    const a = footPts[kk - 1], b = footPts[kk];
    px = (a.x + b.x) * 0.5; pz = (a.z + b.z) * 0.5; y = (a.y + b.y) * 0.5; fo = (a.fo + b.fo) * 0.5;
  }
  const c = mainCenter(Math.max(0, y));
  // 以平滑后的径向确定分界面朝向，使踏面尽量规整为矩形
  const i0 = Math.max(0, kk - 2), i1 = Math.min(N_STEPS - 1, kk + 2);
  const c0 = mainCenter(Math.max(0, footPts[i0].y)), c1 = mainCenter(Math.max(0, footPts[i1].y));
  const a0 = Math.atan2(footPts[i0].z - c0.z, footPts[i0].x - c0.x);
  const a1 = Math.atan2(footPts[i1].z - c1.z, footPts[i1].x - c1.x);
  const da = ((a1 - a0 + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  const ang = a0 + da * ((kk - i0) / Math.max(1, i1 - i0));
  const r = Math.hypot(px - c.x, pz - c.z);
  const eg = clamp((fo - FOOT_OFFSET) / (START_FOOT_OFFSET - FOOT_OFFSET), 0, 1);
  const width = lerp(0.44, STEP_WIDTH, eg);
  const outer = fo + 0.10;
  const inner = outer - width; // 岩壁级内缘深埋山体，保证底面嵌入
  const rx = Math.cos(ang), rz = Math.sin(ang);
  return {
    inner: { x: px + rx * (inner - fo), z: pz + rz * (inner - fo) },
    outer: { x: px + rx * (outer - fo), z: pz + rz * (outer - fo) }
  };
}
function addQuad(arr, a, b, c, d) {
  arr.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z,
           a.x, a.y, a.z, c.x, c.y, c.z, d.x, d.y, d.z);
}

for (let i = 0; i < N_STEPS; i++) {
  const B = boundaryAt(i), F = boundaryAt(i + 1);
  const f = footPts[i];
  const c = mainCenter(f.y);
  const ang = Math.atan2(f.z - c.z, f.x - c.x);
  const r = mainRadius(f.y, ang);

  // 宽窗口弦向求上行切线，朝向平稳连续
  const a = footPts[Math.max(0, i - 3)], b = footPts[Math.min(N_STEPS - 1, i + 3)];
  const yaw = Math.atan2(b.x - a.x, b.z - a.z);
  // 统一块高：踏面在 f.y，底面在 f.y - STEP_H，相邻级仅共用垂直分界面
  const topY = f.y;
  const botY = topY - STEP_H;
  stairSteps.push({ pos: new THREE.Vector3(f.x, topY, f.z), yaw });

  const v = (p, y) => new THREE.Vector3(p.x, y, p.z);
  const biT = v(B.inner, topY), boT = v(B.outer, topY);
  const fiT = v(F.inner, topY), foT = v(F.outer, topY);
  const biB = v(B.inner, botY), boB = v(B.outer, botY);
  const fiB = v(F.inner, botY), foB = v(F.outer, botY);
  const g = [];
  addQuad(g, biT, fiT, foT, boT); // 踏面 +Y
  addQuad(g, biB, boB, foB, fiB); // 底面 -Y（内缘嵌入山体）
  addQuad(g, boB, boT, foT, foB); // 外侧面 +R
  addQuad(g, biB, fiB, fiT, biT); // 内侧面 -R
  addQuad(g, biB, biT, boT, boB); // 后垂直面（与下级前垂直面相接）
  addQuad(g, fiB, foB, foT, fiT); // 前垂直面（与上级后垂直面相接）
  const slab = new THREE.Mesh(finishGeo(g, null), i % 2 === 0 ? stepMat : stepMatAlt);
  slab.castShadow = true; slab.receiveShadow = true;
  diorama.add(slab);

  // 稀疏小石望柱，强化拾阶节奏
  if (i % 11 === 5 && i < N_STEPS - 6 && i > GROUND_STEPS + 1) {
    const post = new THREE.Mesh(postGeo, stepSideMat);
    post.position.set(
      c.x + Math.cos(ang) * (r + 0.06), f.y + 0.10,
      c.z + Math.sin(ang) * (r + 0.06)
    );
    post.rotation.y = yaw;
    post.castShadow = true; post.receiveShadow = true;
    diorama.add(post);
  }
}

// 沿盘山石阶轨迹在主峰岩壁凿出贴合石阶的凹槽：侧面尽量露出、底面内缘仍嵌入山体
function stairTrackAngle(y) {
  if (y <= stairTrack[0].y) return stairTrack[0].th;
  const last = stairTrack[stairTrack.length - 1];
  if (y >= last.y) return last.th;
  for (let k = 0; k < stairTrack.length - 1; k++) {
    const a = stairTrack[k], b = stairTrack[k + 1];
    if (y >= a.y && y <= b.y) {
      const d = ((b.th - a.th + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      return a.th + d * ((y - a.y) / Math.max(1e-5, b.y - a.y));
    }
  }
  return last.th;
}
function stairCarve(y, th) {
  if (y < BASE_Y - 0.30 || y > STEP_TOP_Y + 0.30) return 0;
  let d = th - stairTrackAngle(y);
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  const r = mainRadius(y, th);
  const arc = Math.abs(d) * Math.max(r, 0.25);
  const halfW = clamp(1.40 * (Math.PI * 2 * r / 44), 0.34, 0.95);
  if (arc >= halfW) return 0;
  const w = 1 - smoothstep(0.42, 1.0, arc / halfW);
  const yEnv = smoothstep(BASE_Y - 0.30, BASE_Y + 0.12, y)
             * (1 - smoothstep(STEP_TOP_Y - 0.05, STEP_TOP_Y + 0.30, y));
  const depth = 0.44 * clamp(r / 2.6, 0.18, 1.0);
  return depth * w * yEnv;
}

// 阶梯状岩台 + 峭壁的自定义低多边形生成器
function buildTieredRock(profile, centerFn, modFn, segs, cBottom, cTop, seed, jitter = 0.055, carveFn = null) {
  const pos = [], col = [];
  const cb = C(cBottom), ct = C(cTop), tmp = new THREE.Color();
  const maxY = profile[profile.length - 1].y;
  const ys = [];
  for (let b = 0; b < profile.length - 1; b++) {
    const y0 = profile[b].y, y1 = profile[b + 1].y;
    const sub = carveFn ? 7 : 4; // 凿槽区加密竖向环，贴合逐级石磴
    for (let s = 0; s < sub; s++) ys.push(y0 + (y1 - y0) * (s / sub));
  }
  ys.push(maxY);
  const rings = ys.map(y => {
    const c = centerFn(y), arr = [];
    for (let j = 0; j < segs; j++) {
      const th = (j / segs) * Math.PI * 2;
      const cv = carveFn ? carveFn(y, th) : 0;
      const r = radiusAtY(y, th, profile, centerFn, modFn) - cv;
      // 凹槽内收敛抖动，避免岩尖穿出石阶侧面与底面
      const jf = 1 - clamp(cv / 0.44, 0, 1) * 0.88;
      const jr = (hash(j, Math.round(y * 20), seed) - 0.5) * jitter * jf;
      const jy = (hash(j + 31, Math.round(y * 20), seed) - 0.5) * jitter * 0.55;
      arr.push(new THREE.Vector3(c.x + Math.cos(th) * (r + jr), y + jy, c.z + Math.sin(th) * (r + jr)));
    }
    return arr;
  });
  const tri = (a, b, c, yAvg) => {
    pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    const t = clamp(yAvg / maxY, 0, 1);
    const shade = 0.87 + hash(Math.floor(a.x * 10) + seed, Math.floor(a.z * 10), Math.floor(yAvg * 10)) * 0.24;
    tmp.copy(cb).lerp(ct, Math.pow(t, 0.85)).multiplyScalar(shade);
    for (let k = 0; k < 3; k++) col.push(tmp.r, tmp.g, tmp.b);
  };
  for (let k = 0; k < rings.length - 1; k++) {
    for (let j = 0; j < segs; j++) {
      const j2 = (j + 1) % segs;
      const a = rings[k][j], b = rings[k][j2], c = rings[k + 1][j2], d = rings[k + 1][j];
      const yAvg = (a.y + b.y + c.y + d.y) / 4;
      tri(a, c, b, yAvg); tri(a, d, c, yAvg);
    }
  }
  const cTopCenter = centerFn(maxY);
  const last = rings[rings.length - 1];
  let avgR = 0;
  for (const v of last) avgR += Math.hypot(v.x - cTopCenter.x, v.z - cTopCenter.z);
  avgR /= segs;
  // 低矮不规则穹顶收束，避免针尖状山顶，也不形成平地
  const lift = clamp(avgR * 0.62, 0.06, 0.26);
  const tip = new THREE.Vector3(
    cTopCenter.x + (hash(seed, 71, 17) - 0.5) * avgR * 0.35,
    maxY + lift,
    cTopCenter.z + (hash(seed, 73, 19) - 0.5) * avgR * 0.35
  );
  for (let j = 0; j < segs; j++) tri(tip, last[(j + 1) % segs], last[j], maxY + lift * 0.5);
  return finishGeo(pos, col);
}

const rockMat = tintable(vcolMat(), 0x8FA6BA);

// 主峰：尖顶、陡缓交替、多棱角的非对称喀斯特险峰，石阶处岩壁凿槽
const mainRock = new THREE.Mesh(
  buildTieredRock(MAIN_PROFILE, mainCenter, mainMod, 44, 0x4D555A, 0x9AA7A3, 3, 0.095, stairCarve),
  rockMat
);
mainRock.castShadow = true; mainRock.receiveShadow = true;
diorama.add(mainRock);

// ============================================================
// 山体垫石：沿石阶底部补实岩体，使底面嵌实、不悬空
// ============================================================
{
  const sp = [], sc = [];
  const cb = C(0x4D555A), ct = C(0x9AA7A3), tmp = new THREE.Color();
  const drop = STEP_RISE * 2.50;
  const triC = (a, b, c, y) => {
    sp.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    const t = clamp(y / PEAK_H, 0, 1);
    tmp.copy(cb).lerp(ct, Math.pow(t, 0.85)).multiplyScalar(0.88 + hash(Math.floor(a.x * 10), Math.floor(a.z * 10), Math.floor(y * 10)) * 0.18);
    for (let k = 0; k < 3; k++) sc.push(tmp.r, tmp.g, tmp.b);
  };
  const quadC = (a, b, c, d, y) => { triC(a, b, c, y); triC(a, c, d, y); };
  const v3 = (c, ang, r, y) => new THREE.Vector3(c.x + Math.cos(ang) * r, y, c.z + Math.sin(ang) * r);

  for (let i = 0; i < N_STEPS; i++) {
    const B = boundaryAt(i), F = boundaryAt(i + 1);
    const botY = footPts[i].y - STEP_H;
    const lowY = i < GROUND_STEPS ? -0.14 : botY - drop; // 低区垫石直埋草地之下
    const cBot = mainCenter(Math.max(0, botY));
    const cLow = mainCenter(Math.max(0, lowY));
    const end = (E) => {
      const ang = Math.atan2(E.outer.z - cBot.z, E.outer.x - cBot.x);
      const rOut = Math.hypot(E.outer.x - cBot.x, E.outer.z - cBot.z);
      const rIn = Math.hypot(E.inner.x - cBot.x, E.inner.z - cBot.z);
      // 上下两端均收进凿槽后的岩壁之内，保证垫石与山体连成一体、底面无悬空
      const surfTop = surfacePoint(Math.max(0, botY), ang, -0.14 - stairCarve(Math.max(0, botY), ang));
      const rTopSurf = Math.hypot(surfTop.x - cBot.x, surfTop.z - cBot.z);
      const surf = surfacePoint(Math.max(0, lowY), ang, -0.16 - stairCarve(Math.max(0, lowY), ang));
      const rSurf = Math.hypot(surf.x - cBot.x, surf.z - cBot.z);
      // 底部保留足够厚度，形成厚实岩托而非薄片悬挑
      const rLow = Math.min(rOut - 0.02, Math.max(rIn - 0.06, rSurf, rOut - (i < 22 ? 0.18 : 0.14)));
      return {
        topIn: v3(cBot, ang, Math.min(rIn + 0.02, rTopSurf), botY),
        topOut: v3(cBot, ang, rOut - 0.005, botY),
        botIn: v3(cBot, ang, rLow, lowY),
        botOut: v3(cBot, ang, rLow + Math.min(0.05, rOut - 0.02 - rLow), lowY),
        ang, rOut
      };
    };
    const b = end(B), f = end(F);
    const ym = (botY + lowY) * 0.5;
    quadC(b.botIn, b.topIn, b.topOut, b.botOut, ym); // 后垫石面
    quadC(f.botIn, f.botOut, f.topOut, f.topIn, ym); // 前垫石面
    quadC(b.botOut, b.topOut, f.topOut, f.botOut, ym); // 外垫石面
    quadC(b.topIn, f.topIn, f.topOut, b.topOut, botY); // 顶面（藏于石阶底）
    quadC(b.botIn, b.botOut, f.botOut, f.botIn, lowY); // 底面（埋入山体）
    quadC(b.botIn, f.botIn, f.topIn, b.topIn, ym);     // 内面（埋入山体）
  }
  const support = new THREE.Mesh(finishGeo(sp, sc), rockMat);
  support.castShadow = true; support.receiveShadow = true;
  diorama.add(support);
}

// 群峰：根部深嵌主峰山体，彼此交叠，完全融为同一座连绵山峦
const companionPeaks = [
  { x: -3.55, z:  2.35, h: 6.20, r: 2.45, seed: 41, c0: 0x4F585D, c1: 0x95A3A0 },
  { x: -1.55, z:  3.65, h: 4.80, r: 2.20, seed: 47, c0: 0x525B60, c1: 0x919E9C },
  { x:  1.25, z:  3.85, h: 5.40, r: 2.25, seed: 53, c0: 0x545D62, c1: 0x9AA7A3 },
  { x:  2.60, z:  3.30, h: 4.00, r: 1.90, seed: 83, c0: 0x576065, c1: 0x9CA9A6 },
  { x:  3.40, z:  2.50, h: 3.30, r: 1.70, seed: 73, c0: 0x566065, c1: 0x97A5A2 },
  { x: -3.90, z: -1.65, h: 5.00, r: 2.30, seed: 59, c0: 0x4E575C, c1: 0x8E9C9A },
  { x: -1.80, z: -3.75, h: 4.20, r: 2.10, seed: 61, c0: 0x515A5F, c1: 0x93A09D },
  { x:  0.55, z: -3.95, h: 3.60, r: 1.95, seed: 67, c0: 0x545D62, c1: 0x8E9B99 }
];
function peakProfile(h, r, seed) {
  return [
    { y: 0, r: r }, { y: h * 0.26, r: r * (0.86 + hash(seed, 1) * 0.08) },
    { y: h * 0.52, r: r * (0.60 + hash(seed, 2) * 0.10) },
    { y: h * 0.78, r: r * (0.30 + hash(seed, 3) * 0.10) },
    { y: h, r: r * 0.07 }
  ];
}
for (const pk of companionPeaks) {
  const centerFn = (y) => ({
    x: pk.x + Math.sin(y / pk.h * 2.0 + pk.seed) * 0.16,
    z: pk.z + Math.cos(y / pk.h * 1.7 + pk.seed) * 0.14
  });
  const modFn = (th, y) => 1 + 0.13 * Math.sin(3 * th + pk.seed + y * 0.28)
                           + 0.065 * Math.cos(5 * th - pk.seed * 0.4 - y * 0.2);
  pk.profile = peakProfile(pk.h, pk.r, pk.seed);
  pk.centerFn = centerFn;
  pk.modFn = modFn;
  const m = new THREE.Mesh(
    buildTieredRock(pk.profile, centerFn, modFn, 14, pk.c0, pk.c1, pk.seed, 0.085),
    rockMat
  );
  m.castShadow = true; m.receiveShadow = true;
  diorama.add(m);
}

// ============================================================
// 悬浮切面底座：低多边形海水 + 分层海岸礁石
// ============================================================
const BASE_SIDES = 12;
const BASE_R = 8.45;
const SEA_RINGS = 6;

const seaMat = tintable(vcolMat({ color: 0x6FA9C6, roughness: 0.52, metalness: 0.06 }), 0x2C526C);
const seaPos = [], seaCol = [], seaBase = [];
const seaShade = new THREE.Color();

function ringPoint(ri, j) {
  const r = BASE_R * (ri / SEA_RINGS);
  const th = (j / BASE_SIDES) * Math.PI * 2;
  return [Math.cos(th) * r, Math.sin(th) * r];
}
function addSeaTri(p1, p2, p3, shade) {
  seaBase.push(p1[0], p1[1], p2[0], p2[1], p3[0], p3[1]);
  seaPos.push(p1[0], 0, p1[1], p2[0], 0, p2[1], p3[0], 0, p3[1]);
  // 自然浅海渐变：近岸偏碧青浅色，外海渐入蔚蓝深色
  const cx = (p1[0] + p2[0] + p3[0]) / 3, cz = (p1[1] + p2[1] + p3[1]) / 3;
  const f = clamp(Math.hypot(cx, cz) / BASE_R, 0, 1);
  seaShade.setRGB(
    shade * lerp(1.06, 0.88, f),
    shade * lerp(1.04, 0.97, f),
    shade * lerp(0.96, 1.08, f)
  );
  for (let k = 0; k < 3; k++) seaCol.push(seaShade.r, seaShade.g, seaShade.b);
}
for (let ri = 0; ri < SEA_RINGS; ri++) {
  for (let j = 0; j < BASE_SIDES; j++) {
    const a = ringPoint(ri, j), b = ringPoint(ri, j + 1);
    const c = ringPoint(ri + 1, j + 1), d = ringPoint(ri + 1, j);
    const sh = 0.88 + hash(j, ri, 41) * 0.24;
    if (ri === 0) {
      // 中心扇面（朝上）
      addSeaTri([0, 0], c, d, sh);
    } else {
      addSeaTri(a, b, c, sh);
      addSeaTri(a, c, d, sh * 0.96);
    }
  }
}
const seaGeo = finishGeo(seaPos, seaCol);
const seaMesh = new THREE.Mesh(seaGeo, seaMat);
seaMesh.receiveShadow = true;
diorama.add(seaMesh);

function waveY(x, z, t) {
  const d = Math.hypot(x, z);
  const env = Math.sin(clamp(d / BASE_R, 0, 1) * Math.PI) * 0.085;
  return env * (Math.sin(x * 0.82 + t * 0.85) * 0.58 + Math.cos(z * 0.72 - t * 0.68) * 0.42);
}
function updateSea(t) {
  const attr = seaGeo.attributes.position;
  for (let i = 0; i < seaBase.length; i += 2) {
    const x = seaBase[i], z = seaBase[i + 1];
    attr.setY(i / 2, waveY(x, z, t));
  }
  attr.needsUpdate = true;
  seaGeo.computeVertexNormals();
}

// 海水切面侧壁
const sideMat = tintable(mat(0x4B7D9A, { roughness: 0.62 }), 0x233F52);
{
  const p = [], top = -0.01, bot = -1.12;
  for (let j = 0; j < BASE_SIDES; j++) {
    const t0 = (j / BASE_SIDES) * Math.PI * 2, t1 = ((j + 1) / BASE_SIDES) * Math.PI * 2;
    const a = new THREE.Vector3(Math.cos(t0) * BASE_R, top, Math.sin(t0) * BASE_R);
    const b = new THREE.Vector3(Math.cos(t1) * BASE_R, top, Math.sin(t1) * BASE_R);
    const c = new THREE.Vector3(Math.cos(t1) * BASE_R, bot, Math.sin(t1) * BASE_R);
    const d = new THREE.Vector3(Math.cos(t0) * BASE_R, bot, Math.sin(t0) * BASE_R);
    addTri(p, null, a, b, c, null); addTri(p, null, a, c, d, null);
  }
  const m = new THREE.Mesh(finishGeo(p, null), sideMat);
  m.receiveShadow = true; diorama.add(m);
}

// 切面岩层（悬浮岛底部）
{
  const strata = [
    { y: -1.12, r: 8.45 }, { y: -1.52, r: 8.05 }, { y: -1.96, r: 5.65 },
    { y: -2.42, r: 2.10 }, { y: -2.62, r: 0.80 }
  ];
  const p = [], col = [], c1 = C(0x4D555A), c2 = C(0x384147), tmp = new THREE.Color();
  const rings = strata.map((s, k) => {
    const arr = [];
    for (let j = 0; j < BASE_SIDES; j++) {
      const th = (j / BASE_SIDES) * Math.PI * 2;
      const jr = (hash(j, k, 77) - 0.5) * (k === 0 ? 0 : 0.28);
      arr.push(new THREE.Vector3(Math.cos(th) * (s.r + jr), s.y, Math.sin(th) * (s.r + jr)));
    }
    return arr;
  });
  for (let k = 0; k < rings.length - 1; k++) {
    for (let j = 0; j < BASE_SIDES; j++) {
      const j2 = (j + 1) % BASE_SIDES;
      const a = rings[k][j], b = rings[k][j2], c = rings[k + 1][j2], d = rings[k + 1][j];
      const sh = 0.86 + hash(j, k, 88) * 0.26;
      tmp.copy(c1).lerp(c2, k / (rings.length - 1)).multiplyScalar(sh);
      addTri(p, col, a, b, c, tmp); addTri(p, col, a, c, d, tmp);
    }
  }
  const bot = new THREE.Vector3(0, -2.62, 0);
  const last = rings[rings.length - 1];
  for (let j = 0; j < BASE_SIDES; j++) addTri(p, col, bot, last[j], last[(j + 1) % BASE_SIDES], c2);
  const bm = new THREE.Mesh(finishGeo(p, col), tintable(vcolMat(), 0x8FA6BA));
  bm.receiveShadow = true; diorama.add(bm);
}

// 山脚草地台地（低多边形草坡 + 薄土层侧壁）
const MC0 = mainCenter(0);
function meadowRadius(th) {
  return mainRadius(0.06, th) + 1.02
       + 0.40 * Math.sin(4 * th + 0.8) + 0.20 * Math.cos(7 * th - 0.4);
}
function meadowPoint(th, r, y = 0) {
  return new THREE.Vector3(MC0.x + Math.cos(th) * r, y, MC0.z + Math.sin(th) * r);
}
const grassMat = tintable(vcolMat(), 0x4A5E5C);
{
  const p = [], col = [], tmp = new THREE.Color();
  const g1 = C(0x71866A), g2 = C(0x5E745C);
  const segs = 40, bands = 3;
  const ringPts = [];
  for (let b = 0; b <= bands; b++) {
    const f = b / bands, arr = [];
    for (let j = 0; j < segs; j++) {
      const th = (j / segs) * Math.PI * 2;
      const inner = mainRadius(0.16, th) - 0.22;
      const outer = meadowRadius(th);
      const r = lerp(inner, outer, f);
      const y = lerp(0.20, 0.09, f) + (hash(j, b, 131) - 0.5) * 0.035;
      arr.push(meadowPoint(th, r, y));
    }
    ringPts.push(arr);
  }
  for (let b = 0; b < bands; b++) {
    for (let j = 0; j < segs; j++) {
      const j2 = (j + 1) % segs;
      const a = ringPts[b][j], bb = ringPts[b][j2], c = ringPts[b + 1][j2], d = ringPts[b + 1][j];
      tmp.copy(g2).lerp(g1, hash(j, b, 133)).multiplyScalar(0.90 + hash(j, b, 137) * 0.20);
      addTri(p, col, a, bb, c, tmp);
      addTri(p, col, a, c, d, tmp);
    }
  }
  const soil = C(0x5C645C);
  for (let j = 0; j < segs; j++) {
    const j2 = (j + 1) % segs;
    const topA = ringPts[bands][j], topB = ringPts[bands][j2];
    const botA = new THREE.Vector3(topA.x, -0.04, topA.z);
    const botB = new THREE.Vector3(topB.x, -0.04, topB.z);
    tmp.copy(soil).multiplyScalar(0.88 + hash(j, 3, 139) * 0.24);
    addTri(p, col, topA, topB, botB, tmp);
    addTri(p, col, topA, botB, botA, tmp);
  }
  const m = new THREE.Mesh(finishGeo(p, col), grassMat);
  m.receiveShadow = true; m.castShadow = true;
  diorama.add(m);
}

// 海岸浅白浪花圈（贴合草地外缘）
const foamMat = tintable(mat(0xF2EFE8, { roughness: 1, transparent: true, opacity: 0.9 }), 0x69838E);
{
  const p = [];
  const segs = 40;
  for (let j = 0; j < segs; j++) {
    const t0 = (j / segs) * Math.PI * 2, t1 = ((j + 1) / segs) * Math.PI * 2;
    const i0 = meadowRadius(t0) - 0.04, i1 = meadowRadius(t1) - 0.04;
    const o0 = i0 + 0.28 + hash(j, 5, 9) * 0.32;
    const o1 = i1 + 0.28 + hash(j + 1, 5, 9) * 0.32;
    const a = meadowPoint(t0, i0, 0.035), b = meadowPoint(t1, i1, 0.035);
    const c = meadowPoint(t1, o1, 0.02), d = meadowPoint(t0, o0, 0.02);
    addTri(p, null, a, b, c, null); addTri(p, null, a, c, d, null);
  }
  const foam = new THREE.Mesh(finishGeo(p, null), foamMat);
  diorama.add(foam);
}

// 分层海岸礁石（独立非顶点色材质，避免无顶点色几何体渲染成黑石；不入底座外缘）
const reefGeo = new THREE.DodecahedronGeometry(1, 0);
const reefMat = tintable(mat(0x87938E), 0x8FA6BA);
for (let i = 0; i < 11; i++) {
  const th = (i / 11) * Math.PI * 2 + hash(i, 3, 21) * 0.24;
  const rr = meadowRadius(th) + 0.42 + hash(i, 7, 21) * 0.85;
  const s = 0.15 + hash(i, 11, 21) * 0.30;
  const sx = s * (1.1 + hash(i, 13, 21) * 0.6);
  if (rr + sx > BASE_R - 0.20) continue; // 去掉越出底座外缘的礁石
  const reef = new THREE.Mesh(reefGeo, reefMat);
  reef.position.copy(meadowPoint(th, rr, s * 0.35));
  reef.scale.set(sx, s * (0.55 + hash(i, 17, 21) * 0.5), s);
  reef.rotation.set(hash(i, 19, 21), hash(i, 23, 21) * 6.28, hash(i, 29, 21));
  reef.castShadow = true; reef.receiveShadow = true;
  diorama.add(reef);
}

// ============================================================
// 石阶终点前方：小石础托起飞檐石亭，与末级石阶相接，亦为少年御剑起飞之处
// ============================================================
const lastStep = stairSteps[N_STEPS - 1];
const pavC = mainCenter(STEP_TOP_Y);
const pavAng = Math.atan2(lastStep.pos.z - pavC.z, lastStep.pos.x - pavC.x);
const pavRad = new THREE.Vector3(Math.cos(pavAng), 0, Math.sin(pavAng));
const pavFwd = new THREE.Vector3(Math.sin(lastStep.yaw), 0, Math.cos(lastStep.yaw));
// 亭台落于末级石阶外侧前方，石础内缘嵌入岩壁，台面与末级石阶相接
const pavStand = new THREE.Vector3(
  lastStep.pos.x + pavRad.x * 0.38 + pavFwd.x * 0.10,
  lastStep.pos.y + 0.062,
  lastStep.pos.z + pavRad.z * 0.38 + pavFwd.z * 0.10
);
// 亭台外侧起飞点：少年先走出石亭，于亭台自身外缘踏剑而起
const pavOut = new THREE.Vector3(
  pavRad.x * 0.78 + pavFwd.x * 0.62, 0,
  pavRad.z * 0.78 + pavFwd.z * 0.62
).normalize();
const launchStand = new THREE.Vector3(
  pavStand.x + pavOut.x * 0.32,
  lastStep.pos.y + 0.02,
  pavStand.z + pavOut.z * 0.32
);
{
  const plinth = new THREE.Mesh(
    new THREE.CylinderGeometry(0.44, 0.50, 0.26, 6),
    tintable(mat(0x8B9795), 0x6C7E8A)
  );
  plinth.position.set(pavStand.x, lastStep.pos.y - 0.11, pavStand.z);
  plinth.rotation.y = pavAng;
  plinth.castShadow = true; plinth.receiveShadow = true;
  diorama.add(plinth);

  const pavilion = new THREE.Group();
  const stone = tintable(mat(0x9AA39E), 0x6C7E8A);
  const tile = tintable(mat(0x384449, { roughness: 0.82 }), 0x26323C);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.60, 0.12, 6), stone);
  base.position.y = 0.06; base.receiveShadow = true; base.castShadow = true;
  pavilion.add(base);
  const pillarGeo = new THREE.CylinderGeometry(0.038, 0.044, 0.68, 5);
  for (const x of [-0.28, 0.28]) for (const z of [-0.28, 0.28]) {
    const p = new THREE.Mesh(pillarGeo, stone);
    p.position.set(x, 0.46, z);
    p.castShadow = true;
    pavilion.add(p);
  }
  // 飞檐屋顶：抬高收窄，角部翘起、檐中略低的四坡低多边形瓦顶
  const rp = [], apex = new THREE.Vector3(0, 1.18, 0);
  const corners = [
    new THREE.Vector3(-0.56, 0.90, -0.56), new THREE.Vector3(0.56, 0.90, -0.56),
    new THREE.Vector3(0.56, 0.90, 0.56), new THREE.Vector3(-0.56, 0.90, 0.56)
  ];
  const mids = [
    new THREE.Vector3(0, 0.80, -0.56), new THREE.Vector3(0.56, 0.80, 0),
    new THREE.Vector3(0, 0.80, 0.56), new THREE.Vector3(-0.56, 0.80, 0)
  ];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    addTri(rp, null, apex, mids[i], corners[i], null);
    addTri(rp, null, apex, corners[j], mids[i], null);
    const ci = corners[i], cj = corners[j], mi = mids[i];
    const ciDown = new THREE.Vector3(ci.x, ci.y - 0.05, ci.z);
    const cjDown = new THREE.Vector3(cj.x, cj.y - 0.05, cj.z);
    addTri(rp, null, ci, mi, ciDown, null);
    addTri(rp, null, mi, cj, cjDown, null);
  }
  const roof = new THREE.Mesh(finishGeo(rp, null), tile);
  roof.castShadow = true; roof.receiveShadow = true;
  pavilion.add(roof);
  const finial = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), tile);
  finial.position.y = 1.23; pavilion.add(finial);

  pavilion.scale.setScalar(0.60);
  pavilion.position.set(pavStand.x, lastStep.pos.y - 0.01, pavStand.z);
  pavilion.rotation.y = pavAng + 0.25;
  diorama.add(pavilion);
}

// ============================================================
// 岩缝迎客松
// ============================================================
const pineTrunkMat = tintable(mat(0x5E5041), 0x403C3A);
const pineLeafA = tintable(mat(0x3C5A4C), 0x283C39);
const pineLeafB = tintable(mat(0x2D453B), 0x1E302E);
const leafIco = new THREE.IcosahedronGeometry(1, 0);

function makePine(scale = 1, seed = 0) {
  const g = new THREE.Group();
  const lean = (hash(seed, 1) - 0.35) * 0.45;
  const seg1 = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.052, 0.34, 5), pineTrunkMat);
  seg1.position.set(0, 0.17, 0);
  seg1.rotation.z = lean * 0.5;
  g.add(seg1);
  const seg2 = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.036, 0.30, 5), pineTrunkMat);
  seg2.position.set(lean * 0.14, 0.46, 0);
  seg2.rotation.z = lean;
  g.add(seg2);

  // 层叠扁平树冠（迎客松横向舒展）
  const tiers = [
    { x: lean * 0.12, y: 0.46, z: 0.0, sx: 0.40, sy: 0.12, sz: 0.30, m: pineLeafB },
    { x: lean * 0.28 + 0.10, y: 0.62, z: 0.02, sx: 0.34, sy: 0.11, sz: 0.25, m: pineLeafA },
    { x: lean * 0.36 - 0.05, y: 0.75, z: -0.02, sx: 0.24, sy: 0.10, sz: 0.19, m: pineLeafA }
  ];
  for (const t of tiers) {
    const puff = new THREE.Mesh(leafIco, t.m);
    puff.position.set(t.x, t.y, t.z);
    puff.scale.set(t.sx, t.sy, t.sz);
    puff.rotation.set(hash(seed, t.y * 10) * 0.3, hash(seed + 2, t.y * 10) * 6.28, 0);
    puff.castShadow = true; puff.receiveShadow = true;
    g.add(puff);
  }
  g.scale.setScalar(scale);
  return g;
}

// 山体岩缝迎客松：下半山显著加密、上半山疏朗留白，自动避让石阶与山顶石亭
const mountainPines = [];
for (const band of [
  { y0: 0.70, y1: 5.50, target: 64, seed: 317, tries: 780, bias: 1.25, minD: 0.34 },
  { y0: 5.50, y1: 9.25, target: 9,  seed: 419, tries: 180, bias: 1.00, minD: 0.42 }
]) {
  let added = 0;
  for (let i = 0; i < band.tries && added < band.target; i++) {
    const y = lerp(band.y0, band.y1, Math.pow(hash(i, 3, band.seed), band.bias));
    const th = hash(i, 7, band.seed) * Math.PI * 2;
    const s = lerp(0.90, 0.46, y / 9.2) * (0.85 + hash(i, 11, band.seed) * 0.30);
    const cand = surfacePoint(y, th, 0.02);
    let ok = true;
    for (const st of stairSteps) {
      if (st.pos.distanceTo(cand) < 0.46) { ok = false; break; }
    }
    if (!ok) continue;
    if (Math.hypot(cand.x - pavStand.x, cand.z - pavStand.z) < 0.72 && y > 9.0) ok = false;
    for (const p of mountainPines) {
      if (p.distanceTo(cand) < band.minD) { ok = false; break; }
    }
    if (!ok) continue;
    const pine = makePine(s, i + band.seed);
    pine.position.copy(surfacePoint(y, th, -stairCarve(y, th)));
    pine.rotation.y = th + Math.PI / 2;
    diorama.add(pine);
    mountainPines.push(cand);
    added++;
  }
}
// 融合群峰上的松树：下半坡加密、峰顶留白，避让石阶与相邻树
const companionPinePts = [];
for (const pk of companionPeaks) {
  const target = Math.round(10 + pk.r * 3.4); // 每座伴峰约 16~18 棵
  let added = 0;
  for (let k = 0; k < target * 10 && added < target; k++) {
    const y = pk.h * (0.08 + 0.44 * Math.pow(hash(k, 5, pk.seed), 1.20));
    const th = hash(k, 11, pk.seed) * Math.PI * 2;
    const c = pk.centerFn(y), r = radiusAtY(y, th, pk.profile, pk.centerFn, pk.modFn);
    const p = new THREE.Vector3(c.x + Math.cos(th) * r, y, c.z + Math.sin(th) * r);
    let ok = true;
    for (const st of stairSteps) if (st.pos.distanceTo(p) < 0.48) { ok = false; break; }
    if (!ok) continue;
    for (const q of companionPinePts) if (q.distanceTo(p) < 0.34) { ok = false; break; }
    if (!ok) continue;
    const pine = makePine(0.42 + hash(pk.seed, k) * 0.20, pk.seed + k);
    pine.position.copy(p);
    pine.rotation.y = th;
    diorama.add(pine);
    companionPinePts.push(p);
    added++;
  }
}

// 山脚草地上的阔叶树与矮松
const broadLeafA = tintable(mat(0x4D6A57), 0x334B47);
const broadLeafB = tintable(mat(0x5B7660), 0x3D564F);
function makeBroadleaf(scale = 1, seed = 0) {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.045, 0.28, 5), pineTrunkMat);
  trunk.position.y = 0.14; trunk.castShadow = true;
  g.add(trunk);
  const crowns = [
    { x: 0.00, y: 0.38, z: 0.00, s: 0.24, m: broadLeafA },
    { x: 0.14, y: 0.32, z: 0.06, s: 0.18, m: broadLeafB },
    { x: -0.12, y: 0.34, z: -0.05, s: 0.17, m: broadLeafA }
  ];
  for (const cr of crowns) {
    const puff = new THREE.Mesh(leafIco, cr.m);
    puff.position.set(cr.x, cr.y, cr.z);
    puff.scale.set(cr.s * 1.15, cr.s * 0.85, cr.s);
    puff.rotation.set(hash(seed, cr.y * 10) * 0.4, hash(seed + 1, cr.y * 10) * 6.28, 0);
    puff.castShadow = true; puff.receiveShadow = true;
    g.add(puff);
  }
  g.scale.setScalar(scale);
  return g;
}
function meadowHeight(th, r) {
  const inner = mainRadius(0.16, th) - 0.22, outer = meadowRadius(th);
  return lerp(0.20, 0.09, clamp((r - inner) / (outer - inner), 0, 1));
}
function nearLowSteps(x, z, minD = 0.85) {
  for (const st of stairSteps) {
    if (st.pos.y > 1.2) continue;
    if (Math.hypot(st.pos.x - x, st.pos.z - z) < minD) return true;
  }
  // 留出御剑落地处的空地（石阶起点）
  if (Math.hypot(stairSteps[0].pos.x - x, stairSteps[0].pos.z - z) < minD + 0.20) return true;
  return false;
}
for (let i = 0; i < 36; i++) {
  const th = (i / 36) * Math.PI * 2 + (hash(i, 2, 211) - 0.5) * 0.26;
  const inner = mainRadius(0.16, th) + 0.10, outer = meadowRadius(th) - 0.22;
  const r = lerp(inner, outer, 0.28 + hash(i, 5, 211) * 0.62);
  const pos = meadowPoint(th, r, meadowHeight(th, r));
  if (nearLowSteps(pos.x, pos.z, 0.95)) continue;
  const tree = (i % 3 === 0) ? makePine(0.60 + hash(i, 9, 211) * 0.25, 70 + i)
                             : makeBroadleaf(0.78 + hash(i, 9, 211) * 0.30, 70 + i);
  tree.position.copy(pos);
  tree.rotation.y = hash(i, 13, 211) * 6.28;
  diorama.add(tree);
}

// 草地上细碎的低多边形草簇
{
  const tuftGeo = new THREE.ConeGeometry(0.028, 0.13, 3);
  const tuftMat = tintable(mat(0x6E8466), 0x425654);
  const tufts = new THREE.InstancedMesh(tuftGeo, tuftMat, 160);
  const d = new THREE.Object3D();
  let placed = 0;
  for (let i = 0; i < 300 && placed < 160; i++) {
    const th = hash(i, 3, 233) * Math.PI * 2;
    const inner = mainRadius(0.16, th) + 0.05, outer = meadowRadius(th) - 0.12;
    const r = lerp(inner, outer, hash(i, 7, 233));
    const p = meadowPoint(th, r, meadowHeight(th, r));
    if (nearLowSteps(p.x, p.z, 0.55)) continue;
    d.position.copy(p);
    d.rotation.set((hash(i, 11, 233) - 0.5) * 0.4, hash(i, 13, 233) * 6.28, (hash(i, 17, 233) - 0.5) * 0.4);
    d.scale.setScalar(0.65 + hash(i, 19, 233) * 0.85);
    d.updateMatrix();
    tufts.setMatrixAt(placed++, d.matrix);
  }
  tufts.count = placed;
  tufts.instanceMatrix.needsUpdate = true;
  diorama.add(tufts);
}

// ============================================================
// 3 层低多边形云带：随机分布、越往上越多，山顶云量克制
// 方位/半径/高度均随机散落，环绕于山峰外围而不遮峰顶与石亭
// ============================================================
const cloudMats = [
  tintable(mat(0xF6F3EC, { roughness: 1, transparent: true, opacity: 0.92 }), 0x334552),
  tintable(mat(0xEEEAE1, { roughness: 1, transparent: true, opacity: 0.90 }), 0x2B3B47),
  tintable(mat(0xFAF8F2, { roughness: 1, transparent: true, opacity: 0.91 }), 0x3C4F5D)
];
const cloudLayers = [];
function makeCloudLayer(y, count, offset, sizeRange, speed, seed) {
  const g = new THREE.Group();
  const c = mainCenter(y);
  g.position.set(c.x, y, c.z);
  for (let i = 0; i < count; i++) {
    const th = hash(i, seed, 3) * Math.PI * 2;              // 方位完全随机
    const r = mainRadius(y, th) + offset + hash(i, seed, 7) * 1.10;
    const s = lerp(sizeRange[0], sizeRange[1], hash(i, seed, 11));
    const puff = new THREE.Mesh(leafIco, cloudMats[i % cloudMats.length]);
    puff.scale.set(s * (1.20 + hash(i, seed, 13) * 0.50), s * (0.26 + hash(i, seed, 17) * 0.14), s * (0.85 + hash(i, seed, 19) * 0.40));
    puff.position.set(Math.cos(th) * r, (hash(i, seed, 23) - 0.5) * 0.45, Math.sin(th) * r);
    puff.rotation.set(hash(i, seed, 29) * 0.35, hash(i, seed, 31) * 6.28, hash(i, seed, 37) * 0.25);
    g.add(puff);
  }
  diorama.add(g);
  cloudLayers.push({ group: g, speed, baseY: y });
}
makeCloudLayer(4.55, 3, 0.55, [0.50, 0.76],  0.006, 163); // 低处疏云
makeCloudLayer(7.60, 7, 2.05, [0.42, 0.66], -0.009, 163); // 中段渐密
makeCloudLayer(9.75, 8, 3.05, [0.46, 0.80],  0.012, 163); // 高处散云，山顶克制

// 伴峰峰顶周围：每座随机 1~2 朵薄云，绕峰肩散落，不遮峰顶、不穿主峰岩面
for (const pk of companionPeaks) {
  const count = 1 + (hash(pk.seed, 101, 163) > 0.48 ? 1 : 0);
  const anchorY = pk.h * 0.88;
  const ac = pk.centerFn(anchorY);
  const g = new THREE.Group();
  g.position.set(ac.x, anchorY, ac.z);
  for (let i = 0; i < count; i++) {
    const k = i * 7;
    const th = hash(pk.seed, 103 + k, 163) * Math.PI * 2;
    const y = pk.h * (0.74 + hash(pk.seed, 107 + k, 163) * 0.22);
    const c = pk.centerFn(y);
    const r = radiusAtY(y, th, pk.profile, pk.centerFn, pk.modFn)
            + 0.18 + hash(pk.seed, 109 + k, 163) * 0.42;
    let wx = c.x + Math.cos(th) * r;
    let wz = c.z + Math.sin(th) * r;
    const s = lerp(0.26, 0.42, hash(pk.seed, 113 + k, 163));
    const sx = s * (1.20 + hash(pk.seed, 131 + k, 163) * 0.50);
    const sy = s * (0.26 + hash(pk.seed, 137 + k, 163) * 0.14);
    const sz = s * (0.85 + hash(pk.seed, 139 + k, 163) * 0.40);
    // 若落在主峰山体内，沿远离主峰轴线方向推到岩面之外（计入云朵半宽）
    const mc = mainCenter(y);
    let dx = wx - mc.x, dz = wz - mc.z;
    const d = Math.hypot(dx, dz);
    const minR = mainRadius(y, Math.atan2(dz, dx)) + Math.max(sx, sz) * 0.5 + 0.12;
    if (d < minR) {
      const scale = minR / Math.max(d, 1e-3);
      wx = mc.x + dx * scale;
      wz = mc.z + dz * scale;
    }
    const puff = new THREE.Mesh(leafIco, cloudMats[(pk.seed + i) % cloudMats.length]);
    puff.position.set(wx - ac.x, y - anchorY + (hash(pk.seed, 127 + k, 163) - 0.5) * 0.18, wz - ac.z);
    puff.scale.set(sx, sy, sz);
    puff.rotation.set(hash(pk.seed, 149 + k, 163) * 0.35,
                      hash(pk.seed, 151 + k, 163) * 6.28,
                      hash(pk.seed, 157 + k, 163) * 0.25);
    g.add(puff);
  }
  diorama.add(g);
  cloudLayers.push({ group: g, speed: 0, baseY: anchorY }); // 仅随云雾轻轻起伏
}

// 伴峰外侧：每座山峰外缘再散布 1 朵薄云，远离主峰一侧，云雾层次更丰满
for (const pk of companionPeaks) {
  const outAng = Math.atan2(pk.z, pk.x);
  const th = outAng + (hash(pk.seed, 211, 163) - 0.5) * 1.70;
  const y = pk.h * (0.42 + hash(pk.seed, 223, 163) * 0.30);
  const c = pk.centerFn(y);
  const s = lerp(0.34, 0.54, hash(pk.seed, 227, 163));
  const sx = s * (1.20 + hash(pk.seed, 229, 163) * 0.45);
  const sy = s * (0.26 + hash(pk.seed, 233, 163) * 0.14);
  const sz = s * (0.85 + hash(pk.seed, 239, 163) * 0.40);
  const r = radiusAtY(y, th, pk.profile, pk.centerFn, pk.modFn)
          + 0.42 + hash(pk.seed, 241, 163) * 0.62;
  let wx = c.x + Math.cos(th) * r, wz = c.z + Math.sin(th) * r;
  const mc = mainCenter(y);
  const dx = wx - mc.x, dz = wz - mc.z, d = Math.hypot(dx, dz);
  const minR = mainRadius(y, Math.atan2(dz, dx)) + Math.max(sx, sz) * 0.5 + 0.12;
  if (d < minR) {
    const k = minR / Math.max(d, 1e-3);
    wx = mc.x + dx * k; wz = mc.z + dz * k;
  }
  const g = new THREE.Group();
  g.position.set(wx, y, wz);
  const puff = new THREE.Mesh(leafIco, cloudMats[(pk.seed + 2) % cloudMats.length]);
  puff.scale.set(sx, sy, sz);
  puff.rotation.set(hash(pk.seed, 251, 163) * 0.30,
                    hash(pk.seed, 257, 163) * 6.28,
                    hash(pk.seed, 263, 163) * 0.22);
  g.add(puff);
  diorama.add(g);
  cloudLayers.push({ group: g, speed: 0, baseY: y });
}

// ============================================================
// 英雄少年（陈平安意象：宽檐斗笠、青灰长衫、布带草鞋、背负长剑、红绳小葫芦）
// 局部 +Z 为前进方向，脚底为 y = 0
// ============================================================
const hero = new THREE.Group();
const heroBody = new THREE.Group();
hero.add(heroBody);
const heroMaterials = [];
function hmat(hex, opts = {}) {
  const m = mat(hex, opts);
  heroMaterials.push(m);
  return m;
}
const mCloth   = hmat(0x4A5D6E);
const mClothDk = hmat(0x3E4F5E);
const mSash    = hmat(0x8B7C63);
const mSkin    = hmat(0xD8C0A4);
const mBamboo  = hmat(0xC9A86A);
const mBambooD = hmat(0xAF8F56);
const mStraw   = hmat(0xB79A62);
const mCinnabar = hmat(0xB83B32, { emissive: C(0xB83B32), emissiveIntensity: 0.35, roughness: 0.62 });
// 青玉长剑共用材质：背负时入鞘，御剑时出鞘踏于足下
const mBlade   = hmat(0xD6E4E0, { emissive: C(0x8FC4C6), emissiveIntensity: 0.25, roughness: 0.48, metalness: 0.10 });
const mRidge   = hmat(0xA6C0BC, { roughness: 0.55, metalness: 0.08 });
const mGuard   = hmat(0x9A8356, { roughness: 0.75 });
const mHilt    = hmat(0x4A4B44, { roughness: 0.92 });
const mSheath  = hmat(0x3D4B4D, { roughness: 0.88 });

// 双臂与双腿（关节枢轴）
function makeLimb(len, rTop, rBot, material) {
  const pivot = new THREE.Group();
  const seg = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, len, 5), material);
  seg.position.y = -len / 2;
  seg.castShadow = true;
  pivot.add(seg);
  return pivot;
}
// 双腿分为大腿 + 膝关节 + 小腿，行走时可屈膝抬升
function makeLeg(material) {
  const hip = new THREE.Group();
  const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.048, 0.16, 5), material);
  thigh.position.y = -0.08; thigh.castShadow = true;
  hip.add(thigh);
  const knee = new THREE.Group();
  knee.position.y = -0.16;
  const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.045, 0.15, 5), material);
  shin.position.y = -0.075; shin.castShadow = true;
  knee.add(shin);
  const sandal = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.05, 0.155), mStraw);
  sandal.position.set(0, -0.165, 0.028); sandal.castShadow = true;
  knee.add(sandal);
  hip.add(knee);
  return { hip, knee };
}
const leftLeg = makeLeg(mClothDk), rightLeg = makeLeg(mClothDk);
const legL = leftLeg.hip, legR = rightLeg.hip;
const kneeL = leftLeg.knee, kneeR = rightLeg.knee;
legL.position.set(-0.072, 0.36, 0);
legR.position.set(0.072, 0.36, 0);
heroBody.add(legL);
heroBody.add(legR);

// 衣摆与躯干
const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.175, 0.27, 6), mClothDk);
skirt.position.y = 0.425; skirt.castShadow = true;
heroBody.add(skirt);
const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.135, 0.27, 6), mCloth);
torso.position.y = 0.655; torso.castShadow = true;
heroBody.add(torso);
const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.115, 0.06, 6), mClothDk);
collar.position.y = 0.81; collar.castShadow = true;
heroBody.add(collar);

// 腰系布带 + 垂带
const sash = new THREE.Mesh(new THREE.CylinderGeometry(0.142, 0.142, 0.055, 6), mSash);
sash.position.y = 0.545; sash.castShadow = true;
heroBody.add(sash);
const sashTail = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.16, 0.02), mSash);
sashTail.position.set(-0.08, 0.46, 0.13);
sashTail.rotation.z = 0.16;
heroBody.add(sashTail);

// 头与竹编斗笠（收窄檐口，保留清瘦比例）
const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.095, 0), mSkin);
head.position.y = 0.895; head.castShadow = true;
heroBody.add(head);
const hat = new THREE.Group();
hat.position.y = 0.970;
const hatCone = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.270, 0.135, 10), mBamboo);
hatCone.position.y = 0.055; hatCone.castShadow = true;
hat.add(hatCone);
const hatBrim = new THREE.Mesh(new THREE.CylinderGeometry(0.270, 0.278, 0.020, 10), mBambooD);
hatBrim.position.y = -0.014; hatBrim.castShadow = true;
hat.add(hatBrim);
const hatTip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.042, 0.030, 8), mBambooD);
hatTip.position.y = 0.128;
hat.add(hatTip);
heroBody.add(hat);

// 手臂
const armL = makeLimb(0.26, 0.048, 0.062, mCloth);
const armR = makeLimb(0.26, 0.048, 0.062, mCloth);
armL.position.set(-0.145, 0.765, 0);
armR.position.set(0.145, 0.765, 0);
for (const arm of [armL, armR]) {
  const hand = new THREE.Mesh(new THREE.IcosahedronGeometry(0.040, 0), mSkin);
  hand.position.y = -0.275; hand.castShadow = true;
  arm.add(hand);
  heroBody.add(arm);
}

// 青玉长剑统一制式：剑身、扁平菱形剑尖、铜格、剑柄、剑首与剑穗完全一致，
// 背负时入鞘、御剑时出鞘，二者为同一柄剑（仅鞘身与剑气不同）
function createSwordModel(sheathed) {
  const g = new THREE.Group();
  const hw = 0.105, ht = 0.016, z0 = 0.68, z1 = 0.98;
  const tipPos = [];
  for (const t of [
    [-hw,-ht,z0], [0,0,z1], [hw,ht,z0], [-hw,-ht,z0], [hw,-ht,z0], [0,0,z1],
    [-hw,ht,z0], [hw,ht,z0], [0,0,z1], [-hw,-ht,z0], [-hw,ht,z0], [hw,ht,z0],
    [-hw,-ht,z0], [hw,ht,z0], [hw,-ht,z0], [-hw,ht,z0], [hw,ht,z0], [hw,-ht,z0]
  ]) tipPos.push(t[0], t[1], t[2]);
  const tipGeo = new THREE.BufferGeometry();
  tipGeo.setAttribute('position', new THREE.Float32BufferAttribute(tipPos, 3));
  tipGeo.computeVertexNormals();

  if (sheathed) {
    const sheath = new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.046, 0.98), mSheath);
    sheath.position.set(0, 0, 0.19); sheath.castShadow = true;
    g.add(sheath);
    const chape = new THREE.Mesh(tipGeo, mGuard);
    chape.scale.set(1.12, 1.55, 1.0); chape.castShadow = true;
    g.add(chape);
    for (const z of [-0.05, 0.38]) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.238, 0.052, 0.028), mGuard);
      band.position.set(0, 0, z);
      g.add(band);
    }
    const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.234, 0.050, 0.038), mBlade);
    mouth.position.set(0, 0, -0.28); mouth.castShadow = true;
    g.add(mouth);
  } else {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.032, 0.98), mBlade);
    blade.position.set(0, 0, 0.19); blade.castShadow = true;
    g.add(blade);
    g.add(new THREE.Mesh(tipGeo, mBlade));
    const ridge = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.040, 0.90), mRidge);
    ridge.position.set(0, 0.004, 0.19);
    g.add(ridge);
  }
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.042, 0.056), mGuard);
  guard.position.set(0, 0, -0.30); guard.castShadow = true;
  g.add(guard);
  const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.030, 0.24, 5), mHilt);
  hilt.rotation.x = Math.PI / 2; hilt.position.set(0, 0, -0.45); hilt.castShadow = true;
  g.add(hilt);
  const pommel = new THREE.Mesh(new THREE.IcosahedronGeometry(0.042, 0), mGuard);
  pommel.position.set(0, 0, -0.60); pommel.castShadow = true;
  g.add(pommel);
  const tassel = new THREE.Mesh(new THREE.BoxGeometry(0.020, 0.10, 0.012), mBlade);
  tassel.position.set(0.032, -0.045, -0.56); tassel.rotation.z = -0.18;
  g.add(tassel);
  return g;
}

// 背负的长剑（剑柄自左肩探出，剑尖斜垂右腰；御剑时出鞘踏于足下）
const BACK_SWORD_TILT = 0.52;
const backSword = new THREE.Group();
{
  const model = createSwordModel(true);
  model.scale.setScalar(0.52);
  model.rotation.x = Math.PI / 2; // 剑尖朝下、剑柄朝上
  backSword.add(model);
}
backSword.position.set(-0.02, 0.60, -0.185);
backSword.rotation.set(-0.06, 0, BACK_SWORD_TILT);
heroBody.add(backSword);

// 腰间系红绳的小葫芦 —— 全画面唯一暖色视觉焦点
const gourd = new THREE.Group();
const gourdMat = mCinnabar;
const g1 = new THREE.Mesh(new THREE.IcosahedronGeometry(0.056, 0), gourdMat);
g1.position.y = -0.032;
const g2 = new THREE.Mesh(new THREE.IcosahedronGeometry(0.036, 0), gourdMat);
g2.position.y = 0.032;
const cork = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.015, 0.022, 5), mBambooD);
cork.position.y = 0.072;
const cord = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.006, 4, 7), mCinnabar);
cord.position.y = 0.058; cord.rotation.x = Math.PI / 2;
gourd.add(g1, g2, cork, cord);
gourd.position.set(0.145, 0.515, 0.11);
gourd.rotation.z = -0.16;
heroBody.add(gourd);

const gourdLight = new THREE.PointLight(0xFF9A52, 0.6, 2.4, 2);
gourdLight.position.set(0.145, 0.53, 0.16);
heroBody.add(gourdLight);

// 御剑飞行的青玉飞剑：与背负长剑同一制式（出鞘版），加淡青剑气，仅召唤与飞行段显现
const swordGroup = new THREE.Group();
{
  swordGroup.add(createSwordModel(false));
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute('position', new THREE.Float32BufferAttribute([
    -0.04, 0, -0.58,  0.04, 0, -0.58,  0.00, 0.01, -1.28,
    -0.04, 0, -0.58,  0.00, 0.01, -1.28,  0.00, 0, -0.58
  ], 3));
  trailGeo.computeVertexNormals();
  const mTrail = mat(0xC4E2DF, {
    transparent: true, opacity: 0.42, depthWrite: false,
    emissive: C(0x9ACACD), emissiveIntensity: 0.20, side: THREE.DoubleSide
  });
  swordGroup.add(new THREE.Mesh(trailGeo, mTrail));
  swordGroup.visible = false;
  // 飞剑独立于人物挂在世界坐标下， summon 阶段可从屏幕右方飞来，飞行时与人物同步
  swordGroup.scale.setScalar(0.40);
  diorama.add(swordGroup);
}

// 人物比例刻意缩小，与巍峨仙山形成「人如蜉蝣」的反差
hero.scale.setScalar(0.40);
diorama.add(hero);

// ============================================================
// 缓慢飘落的花瓣 / 雾粒（InstancedMesh）
// ============================================================
const PETAL_COUNT = 32;
const petalGeo = new THREE.BufferGeometry();
petalGeo.setAttribute('position', new THREE.Float32BufferAttribute([
  0, 0, 0.062, -0.034, 0, 0, 0, 0, -0.062,
  0, 0, 0.062, 0, 0, -0.062, 0.034, 0, 0
], 3));
petalGeo.computeVertexNormals();
const petalMat = tintable(mat(0xE9DDD3, {
  roughness: 1, side: THREE.DoubleSide,
  transparent: true, opacity: 0.82, depthWrite: false
}), 0x667B8B);
const petals = new THREE.InstancedMesh(petalGeo, petalMat, PETAL_COUNT);
const petalState = [];
for (let i = 0; i < PETAL_COUNT; i++) {
  const th = hash(i, 3, 101) * Math.PI * 2;
  const rad = 1.2 + hash(i, 7, 101) * 7.0;
  petalState.push({
    x: Math.cos(th) * rad, z: Math.sin(th) * rad,
    y: 0.4 + hash(i, 11, 101) * 11.2,
    speed: 0.18 + hash(i, 13, 101) * 0.22,
    phase: hash(i, 17, 101) * 6.28,
    spin: (hash(i, 19, 101) - 0.5) * 1.4,
    scale: 0.7 + hash(i, 23, 101) * 0.8
  });
}
diorama.add(petals);
const dummy = new THREE.Object3D();
function updatePetals(dt, clock) {
  for (let i = 0; i < PETAL_COUNT; i++) {
    const p = petalState[i];
    p.y -= p.speed * dt;
    if (p.y < 0.08) {
      p.y = 11.4 + hash(i, Math.floor(clock * 10), 5) * 1.5;
    }
    dummy.position.set(
      p.x + Math.sin(clock * 0.6 + p.phase) * 0.28,
      p.y,
      p.z + Math.cos(clock * 0.5 + p.phase) * 0.28
    );
    dummy.rotation.set(clock * p.spin + p.phase, clock * 0.4 + p.phase, Math.sin(clock + p.phase) * 0.5);
    dummy.scale.setScalar(p.scale);
    dummy.updateMatrix();
    petals.setMatrixAt(i, dummy.matrix);
  }
  petals.instanceMatrix.needsUpdate = true;
}
updatePetals(0, 0);

// ============================================================
// 少年动画：地面起步 → 拾级登顶 → 入亭驻足 → 御剑飞行而下至石阶起点
// 攀登读共享 stairSteps[]，御剑读共享 swordPath[]
// ============================================================
const FADE_IN_TIME = 0.85;  // 循环入场淡入时长：u=0 时少年透明，避开源文件起点（B6）
const STATIC_TIME = FADE_IN_TIME; // 静帧定格：山脚草地起步且 fade=1，去半透明入场过渡（A8/B6）
const N_INTERVALS = stairSteps.length - 1;
const STEP_TIME = 1.20;     // 沉稳缓行
const PAUSE_TIME = 2.60;    // 半山腰驻足
const CLIMB_TIME = N_INTERVALS * STEP_TIME + PAUSE_TIME;
const PAVILION_TIME = 3.20; // 跨入前方石亭、走出亭台外缘、站定凝神
const SUMMON_TIME = 1.70;   // 飞剑自远处御风飞来，悬停于人物前方后落至足下
const FLIGHT_TIME = 6.80;   // 御剑顺时针绕主峰先升后降、逆时针绕伴峰，快速正向落回石阶起点
const LAND_TIME = 1.80;     // 收剑落地稍作停留
const CYCLE_TIME = CLIMB_TIME + PAVILION_TIME + SUMMON_TIME + FLIGHT_TIME + LAND_TIME;
const PAUSE_INDEX = Math.floor(N_INTERVALS * 0.5);
let travelTime = 0;

// 御剑航线：顺时针绕主峰（先升后降）→ 逆时针绕伴峰 → 正向台阶快速返程
const flightStart = launchStand.clone();
const flightEnd = stairSteps[0].pos.clone();
const thStart = stairTrack[stairTrack.length - 1].th;
// 任意空间点同时对主峰与伴峰做外推避让，确保折返段不穿模
function avoidPeaks(p, minClear = 0.72) {
  for (let iter = 0; iter < 24; iter++) {
    let worst = 1e9, cx = 0, cz = 0;
    const my = Math.min(p.y, PEAK_H);
    const mc = mainCenter(my);
    const mth = Math.atan2(p.z - mc.z, p.x - mc.x);
    const mg = Math.hypot(p.x - mc.x, p.z - mc.z) - mainRadius(my, mth);
    if (p.y <= PEAK_H + 0.32 && mg < worst) { worst = mg; cx = mc.x; cz = mc.z; }
    for (const pk of companionPeaks) {
      if (p.y > pk.h + 0.32) continue;
      const yy = Math.min(p.y, pk.h), c = pk.centerFn(yy);
      const a = Math.atan2(p.z - c.z, p.x - c.x);
      const g = Math.hypot(p.x - c.x, p.z - c.z) - radiusAtY(yy, a, pk.profile, pk.centerFn, pk.modFn);
      if (g < worst) { worst = g; cx = c.x; cz = c.z; }
    }
    if (worst >= minClear) break;
    const push = minClear - worst + 0.04;
    const len = Math.hypot(p.x - cx, p.z - cz) || 1;
    p.x += (p.x - cx) / len * push;
    p.z += (p.z - cz) / len * push;
  }
  return p;
}
const flightWaypoints = [flightStart];
// ① 顺时针（俯视 θ 递增）绕主峰约 0.93 圈：先平缓拔高越过峰顶，再沿正面一侧缓降
const N_MAIN = 22;
const MAIN_TURNS = 0.93;
const MAIN_END_Y = 8.45;
const startC = mainCenter(launchStand.y);
const startR = Math.hypot(launchStand.x - startC.x, launchStand.z - startC.z);
for (let k = 1; k <= N_MAIN; k++) {
  const t = k / N_MAIN;
  const th = thStart + Math.PI * 2 * MAIN_TURNS * t;
  const y = lerp(launchStand.y, MAIN_END_Y, smoothstep(0, 1, t))
          + 2.35 * Math.pow(Math.sin(Math.PI * t), 1.35);
  const r = lerp(startR, 3.15, smoothstep(0, 0.30, t)) + 0.10 * Math.sin(Math.PI * t);
  const c = mainCenter(y);
  flightWaypoints.push(new THREE.Vector3(c.x + Math.cos(th) * r, y, c.z + Math.sin(th) * r));
}
const mainEnd = flightWaypoints[flightWaypoints.length - 1];
const mainEndTh = thStart + Math.PI * 2 * MAIN_TURNS;
const mainEndIdx = flightWaypoints.length - 1;

// ② 伴峰逆时针入圈点（背侧偏右），以切线贴合的三次 Hermite 横滑自然衔接两段圆弧
const secondPeak = companionPeaks[0];
const PK_TH0 = -1.00, PK_TURNS = 0.55, PK_Y0 = 7.25, PK_Y1 = 6.35, PK_EXTRA = 2.85;
function peakRingPoint(y, ang, extra) {
  const yy = Math.min(y, secondPeak.h);
  const c = secondPeak.centerFn(yy);
  const r = radiusAtY(yy, ang, secondPeak.profile, secondPeak.centerFn, secondPeak.modFn) + extra;
  return new THREE.Vector3(c.x + Math.cos(ang) * r, y, c.z + Math.sin(ang) * r);
}
const pkEntry = avoidPeaks(peakRingPoint(PK_Y0, PK_TH0, PK_EXTRA), 0.95);
{
  const len = mainEnd.distanceTo(pkEntry);
  const m0 = new THREE.Vector3(-Math.sin(mainEndTh), -0.06, Math.cos(mainEndTh)).multiplyScalar(len);
  const m1 = new THREE.Vector3(Math.sin(PK_TH0), -0.04, -Math.cos(PK_TH0)).multiplyScalar(len);
  const N_TRANS = 6;
  for (let k = 1; k < N_TRANS; k++) {
    const t = k / N_TRANS, t2 = t * t, t3 = t2 * t;
    const h00 = 2*t3 - 3*t2 + 1, h10 = t3 - 2*t2 + t;
    const h01 = -2*t3 + 3*t2, h11 = t3 - t2;
    flightWaypoints.push(new THREE.Vector3(
      h00*mainEnd.x + h10*m0.x + h01*pkEntry.x + h11*m1.x,
      h00*mainEnd.y + h10*m0.y + h01*pkEntry.y + h11*m1.y,
      h00*mainEnd.z + h10*m0.z + h01*pkEntry.z + h11*m1.z
    ));
  }
}
flightWaypoints.push(pkEntry);

// ③ 逆时针（俯视 θ 递减）绕第二高峰约 0.55 圈，舒缓下降
const N_PK = 16;
const PK_TH1 = PK_TH0 - Math.PI * 2 * PK_TURNS;
for (let k = 1; k <= N_PK; k++) {
  const t = k / N_PK;
  const th = lerp(PK_TH0, PK_TH1, t);
  const y = lerp(PK_Y0, PK_Y1, t) + 0.18 * Math.sin(Math.PI * t);
  flightWaypoints.push(avoidPeaks(
    peakRingPoint(y, th, PK_EXTRA + 0.10 * Math.sin(Math.PI * t)), 0.95
  ));
}
const pkEndIdx = flightWaypoints.length - 1;

// ④ 顺伴峰出圈切线沿群峰外围平顺回绕至石阶起点后方海上（-Z），再顺逆时针大弧转向缓降落回起点
for (const wp of [
  [ 0.60,  5.85,  5.85],
  [ 3.80,  4.85,  5.40],
  [ 6.30,  3.70,  2.60],
  [ 7.20,  2.70, -1.20],
  [ 6.67,  2.45, -4.06]
]) flightWaypoints.push(avoidPeaks(new THREE.Vector3(wp[0], wp[1], wp[2]), 1.35));
// 在起点后方海上以 (4.70,-4.90) 为圆心、1.35 为半径作逆时针（俯视 θ 递减）半圆大弧，由 -Z 平顺转向 +Z
const turnStartIdx = flightWaypoints.length - 1;
const turnCx = 4.70, turnCz = -4.90, turnR = 1.35, N_TURN = 10;
for (let k = 0; k <= N_TURN; k++) {
  const t = k / N_TURN;
  const th = lerp(-0.30, -3.50, t);
  const y = lerp(2.00, 0.34, smoothstep(0, 1, t));
  flightWaypoints.push(new THREE.Vector3(
    turnCx + Math.cos(th) * turnR, y, turnCz + Math.sin(th) * turnR
  ));
}
flightWaypoints.push(flightEnd);

// 控制点轻度平滑，消除避让外推造成的折角；首末点固定不动
for (let pass = 0; pass < 2; pass++) {
  const prev = flightWaypoints.map(p => p.clone());
  for (let i = 1; i < flightWaypoints.length - 1; i++) {
    flightWaypoints[i].set(
      prev[i - 1].x * 0.25 + prev[i].x * 0.50 + prev[i + 1].x * 0.25,
      prev[i - 1].y * 0.25 + prev[i].y * 0.50 + prev[i + 1].y * 0.25,
      prev[i - 1].z * 0.25 + prev[i].z * 0.50 + prev[i + 1].z * 0.25
    );
  }
}

// 显式向心 Catmull-Rom（alpha=0.5）：C1 连续、无尖点与过冲，转向全程顺滑
function sampleCentripetalCatmullRom(ctrl, count) {
  const n = ctrl.length - 1;
  const get = i => ctrl[Math.max(0, Math.min(n, i))];
  const out = [];
  for (let s = 0; s < count; s++) {
    const u = (s / (count - 1)) * n;
    const seg = Math.min(n - 1, Math.floor(u));
    const t = u - seg;
    const P0 = get(seg - 1), P1 = get(seg), P2 = get(seg + 1), P3 = get(seg + 2);
    const dt = (a, b) => Math.pow(Math.max(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z), 1e-4), 0.5);
    const t0 = 0, t1 = dt(P0, P1), t2 = t1 + dt(P1, P2), t3 = t2 + dt(P2, P3);
    const tt = lerp(t1, t2, t);
    const mix = (a, b, ta, tb, x) => {
      const w = (x - ta) / (tb - ta);
      return new THREE.Vector3(lerp(a.x, b.x, w), lerp(a.y, b.y, w), lerp(a.z, b.z, w));
    };
    const A1 = mix(P0, P1, t0, t1, tt), A2 = mix(P1, P2, t1, t2, tt), A3 = mix(P2, P3, t2, t3, tt);
    const B1 = mix(A1, A2, t0, t2, tt), B2 = mix(A2, A3, t1, t3, tt);
    out.push(mix(B1, B2, t1, t2, tt));
  }
  return out;
}
const swordPath = sampleCentripetalCatmullRom(flightWaypoints, 121).map((p, i, arr) => {
  const a = arr[Math.max(0, i - 1)], b = arr[Math.min(arr.length - 1, i + 1)];
  return { pos: p, yaw: Math.atan2(b.x - a.x, b.z - a.z) };
});
const N_FLIGHT = swordPath.length - 1;

// ============================================================
// 采集真实顶点采样点与御剑航线，供缩放上限动态计算
// ============================================================
const fitPointsArr = [];
diorama.updateMatrixWorld(true);
diorama.traverse((obj) => {
  if (!(obj instanceof THREE.Mesh)) return;
  if (obj instanceof THREE.InstancedMesh) return;
  if (obj === petals) return;
  const pos = obj.geometry.attributes.position;
  if (!pos) return;
  const stride = Math.max(1, Math.floor(pos.count / 48));
  const m = obj.matrixWorld.elements;
  for (let i = 0; i < pos.count; i += stride) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    fitPointsArr.push(
      m[0]*x + m[4]*y + m[8]*z  + m[12],
      m[1]*x + m[5]*y + m[9]*z  + m[13],
      m[2]*x + m[6]*y + m[10]*z + m[14]
    );
  }
});
// 御剑航线：少年立于航点之上、身高约 0.5，取航点与其头顶两点
for (const wp of swordPath) {
  const p = wp.pos;
  fitPointsArr.push(p.x, p.y, p.z, p.x, p.y + 0.5, p.z);
}
const fitPoints = new Float32Array(fitPointsArr);

// 视角与画布尺寸不变时内容范围不变，缓存范围以免逐帧重算
let fitExtentsKey = '', fitExtents = null;
function zoomFit() {
  camera.updateMatrixWorld();
  const e = camera.matrixWorld.elements;
  const HH = camera.top;
  const HW = camera.right;
  // right = column 0, up = column 1; centre is the fixed point on the diorama axis
  const rx = e[0], ry = e[1], rz = e[2];
  const ux = e[4], uy = e[5], uz = e[6];
  const key = `${rx},${ry},${rz},${ux},${uy},${uz},${HH},${HW}`;
  if (key !== fitExtentsKey) {
    fitExtentsKey = key;
    const CX = 0, CY = 1.6, CZ = 0;
    let hx = 0, top = 0, bottom = 0;
    for (let i = 0; i < fitPoints.length; i += 3) {
      const dx = fitPoints[i] - CX, dy = fitPoints[i + 1] - CY, dz = fitPoints[i + 2] - CZ;
      hx = Math.max(hx, Math.abs(rx*dx + ry*dy + rz*dz));
      const yp = ux*dx + uy*dy + uz*dz;
      top = Math.max(top, yp);
      bottom = Math.max(bottom, -yp);
    }
    fitExtents = { hx, top, bottom, uy };
  }
  const { hx, top, bottom } = fitExtents;
  const edge = HH * FIT_MARGIN;
  const max = FIT_MARGIN * Math.min(HW / Math.max(hx, 1e-6), (2 * edge) / Math.max(top + bottom, 1e-6));
  const Z = Math.min(camera.zoom, max);
  // 放大后内容偏向的一侧贴边时，视图沿竖轴上移或下移使其回到画布内
  const over = Math.max(top, bottom) - edge / Z;
  const shiftY = over > 0 ? Math.sign(top - bottom) * over / uy : 0;
  return { max, shiftY };
}

function applyZoomBounds() {
  const fit = zoomFit();
  if (camera.zoom > fit.max || camera.zoom < MIN_ZOOM) {
    camera.zoom = clamp(camera.zoom, MIN_ZOOM, fit.max);
    camera.updateProjectionMatrix();
  }
  const delta = 1.6 + fit.shiftY - controls.target.y;
  controls.target.y += delta;
  camera.position.y += delta;
}

// 按弧长速度权重重映射飞行时间：主峰盘旋提速，绕伴峰舒缓，返程大幅提速，起落柔和缓入缓出
const flightArc = [0];
for (let i = 1; i <= N_FLIGHT; i++) {
  flightArc.push(flightArc[i - 1] + swordPath[i].pos.distanceTo(swordPath[i - 1].pos));
}
const flightTotalS = flightArc[N_FLIGHT];
const wpArcFrac = idx => flightArc[Math.round(idx / (flightWaypoints.length - 1) * N_FLIGHT)] / flightTotalS;
const mainArcFrac = wpArcFrac(mainEndIdx);
const pkArcFrac = wpArcFrac(pkEndIdx);
const turnArcFrac = wpArcFrac(turnStartIdx);
const flightK = [0];
for (let i = 1; i <= N_FLIGHT; i++) {
  const af = flightArc[i] / flightTotalS;
  const wMain = lerp(2.55, 2.25, smoothstep(mainArcFrac, mainArcFrac + 0.06, af)); // 主峰先升后降段约 2.55×
  const wBack = lerp(1.00, 1.55, smoothstep(pkArcFrac - 0.08, pkArcFrac + 0.18, af)); // 返程宽幅渐进提速，无骤然加速
  const wBrake = lerp(1.00, 0.28, smoothstep(turnArcFrac - 0.06, 0.99, af)); // 后方海上逆时针转向起持续减速，落地前放缓
  const wStart = 0.72 + 0.28 * smoothstep(0, 0.02, af);
  const wEnd = 0.70 + 0.30 * smoothstep(0, 0.06, 1 - af);
  flightK.push(flightK[i - 1] + (flightArc[i] - flightArc[i - 1]) / (wMain * wBack * wBrake * wStart * wEnd));
}
const flightTotalK = flightK[N_FLIGHT];
for (let i = 0; i <= N_FLIGHT; i++) flightK[i] /= flightTotalK;
function flightProgress(k) {
  let lo = 0, hi = N_FLIGHT;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (flightK[mid] <= k) lo = mid; else hi = mid;
  }
  const span = flightK[hi] - flightK[lo];
  return lerp(lo, hi, span > 1e-9 ? (k - flightK[lo]) / span : 0) / N_FLIGHT;
}

function lerpAngle(a, b, t) {
  const d = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  return a + d * t;
}
function stairProgressAt(u) {
  const pauseStart = PAUSE_INDEX * STEP_TIME;
  if (u < pauseStart) return u / STEP_TIME;
  if (u < pauseStart + PAUSE_TIME) return PAUSE_INDEX;   // 半山腰平台稍作停顿
  return (u - PAUSE_TIME) / STEP_TIME;
}
function setWalkPose(phase, clock) {
  const swing = Math.sin(phase);
  // 左右臂与对侧腿同向摆动，一前一后自然交替
  const liftL = Math.max(0, -swing); // 左腿前摆
  const liftR = Math.max(0,  swing); // 右腿前摆
  legL.rotation.x = swing * 0.50;
  legR.rotation.x = -swing * 0.50;
  kneeL.rotation.x = 0.05 + Math.pow(liftL, 1.15) * 0.95; // 前摆屈膝、脚掌抬离石阶
  kneeR.rotation.x = 0.05 + Math.pow(liftR, 1.15) * 0.95;
  armL.rotation.x = -swing * 0.46;
  armR.rotation.x =  swing * 0.46;
  armL.rotation.z = 0.04 - liftL * 0.03;
  armR.rotation.z = -0.04 + liftR * 0.03;
  heroBody.rotation.x = 0.095 + Math.abs(swing) * 0.018;
  skirt.rotation.x = 0;
  skirt.rotation.z = swing * 0.035;
  backSword.rotation.z = BACK_SWORD_TILT - swing * 0.025;
  hat.rotation.z = Math.sin(phase * 0.5) * 0.035;
  hat.rotation.x = Math.cos(phase * 0.5) * 0.018;
  heroBody.position.y = Math.abs(Math.cos(phase)) * 0.016 + Math.sin(clock * 2.0) * 0.004;
}
function setFlyPose(clock) {
  // 立于飞剑之上，双臂微展、衣袂后扬
  const sway = Math.sin(clock * 1.8);
  armL.rotation.x = -0.32 + sway * 0.04;
  armR.rotation.x = -0.32 - sway * 0.04;
  armL.rotation.z = 0.58 + sway * 0.04;
  armR.rotation.z = -0.58 - sway * 0.04;
  legL.rotation.x = 0.14 + sway * 0.03;
  legR.rotation.x = 0.06 - sway * 0.03;
  kneeL.rotation.x = 0.12 + sway * 0.02;
  kneeR.rotation.x = 0.10 - sway * 0.02;
  heroBody.rotation.x = 0.12;
  skirt.rotation.x = -0.07;
  skirt.rotation.z = sway * 0.09;
  backSword.rotation.z = BACK_SWORD_TILT - sway * 0.03;
  hat.rotation.z = -0.03 + sway * 0.015;
  hat.rotation.x = 0.02;
  heroBody.position.y = Math.sin(clock * 2.4) * 0.012;
}

function updateHero(t, clock, still = false) {
  const u = ((t % CYCLE_TIME) + CYCLE_TIME) % CYCLE_TIME;
  const last = stairSteps[N_INTERVALS];
  const land = stairSteps[0];
  swordGroup.visible = false;
  swordGroup.scale.setScalar(0.40);
  backSword.visible = true;
  backSword.scale.setScalar(1);

  if (u < CLIMB_TIME) {
    // ① 从山脚草地起步，逐级拾阶登顶
    const p = clamp(stairProgressAt(u), 0, N_INTERVALS);
    const i = Math.min(N_INTERVALS - 1, Math.floor(p));
    const f = p - i;
    const A = stairSteps[i], B = stairSteps[i + 1];
    hero.position.x = lerp(A.pos.x, B.pos.x, f);
    hero.position.z = lerp(A.pos.z, B.pos.z, f);
    hero.position.y = lerp(A.pos.y, B.pos.y, smoothstep(0, 1, f));
    hero.rotation.y = lerpAngle(A.yaw, B.yaw, f);
    setWalkPose(p * Math.PI, clock);
  } else if (u < CLIMB_TIME + PAVILION_TIME) {
    // ② 自末级石阶步入峰顶石亭，再走出亭台外侧至起飞石台，站定凝神
    const k = clamp((u - CLIMB_TIME) / PAVILION_TIME, 0, 1);
    const e1 = smoothstep(0, 0.44, k);
    const e2 = smoothstep(0.50, 0.86, k);
    const x1 = lerp(last.pos.x, pavStand.x, e1), z1 = lerp(last.pos.z, pavStand.z, e1);
    const y1 = lerp(last.pos.y, pavStand.y, e1);
    hero.position.x = lerp(x1, launchStand.x, e2);
    hero.position.z = lerp(z1, launchStand.z, e2);
    hero.position.y = lerp(y1, launchStand.y, e2) + Math.abs(Math.sin(k * Math.PI * 9)) * 0.010 * (1 - e2);
    hero.rotation.y = lerpAngle(last.yaw, swordPath[0].yaw, smoothstep(0.35, 1, k));
    setWalkPose(k * Math.PI * 9, clock);
    const settle = smoothstep(0.84, 1, k);
    legL.rotation.x = lerp(legL.rotation.x, 0, settle);
    legR.rotation.x = lerp(legR.rotation.x, 0, settle);
    kneeL.rotation.x = lerp(kneeL.rotation.x, 0, settle);
    kneeR.rotation.x = lerp(kneeR.rotation.x, 0, settle);
    armL.rotation.x = lerp(armL.rotation.x, 0, settle);
    armR.rotation.x = lerp(armR.rotation.x, 0, settle);
    heroBody.rotation.x = lerp(heroBody.rotation.x, 0.04, settle);
    heroBody.position.y = lerp(heroBody.position.y, 0, settle);
  } else if (u < CLIMB_TIME + PAVILION_TIME + SUMMON_TIME) {
    // ②' 飞剑自远处御风飞来至人物前方，悬停后落至足下待踏
    const k = clamp((u - CLIMB_TIME - PAVILION_TIME) / SUMMON_TIME, 0, 1);
    hero.position.copy(launchStand);
    hero.rotation.y = swordPath[0].yaw;
    backSword.visible = false; // 长剑已出鞘，自屏幕右方御风飞来
    setWalkPose(0, clock);
    legL.rotation.x = 0; legR.rotation.x = 0;
    kneeL.rotation.x = 0.05; kneeR.rotation.x = 0.05;
    armL.rotation.x = -0.14; armR.rotation.x = -0.14; // 微微抬手迎剑
    armL.rotation.z = 0.12; armR.rotation.z = -0.12;
    heroBody.rotation.x = 0.04;
    heroBody.position.y = 0;
    // 飞剑自当前视角屏幕右方 3 点钟、更远更高的空中御风飞来，越过亭台前缘抵达人物前方
    const camDir = new THREE.Vector3();
    camera.getWorldDirection(camDir);
    const elev = Math.asin(clamp(-camDir.y, 0.35, 1.20)); // 相机俯视角（下限保证数值稳定）
    camDir.y = 0;
    if (camDir.lengthSq() < 1e-6) camDir.set(-1, 0, -1);
    camDir.normalize();
    const camRight = new THREE.Vector3(-camDir.z, 0, camDir.x).normalize(); // 屏幕正右
    const camToward = camDir.clone().multiplyScalar(-1); // 朝向观者：水平投影落在屏幕下方
    const launchX = Math.abs(camRight.x * (launchStand.x - controls.target.x) + camRight.z * (launchStand.z - controls.target.z));
    const scrR = Math.min(8.00, (camera.right - 0.35) / camera.zoom - launchX);
    const scrD = -0.40;
    const dy = 1.80; // 起点高于人物，自上方俯掠而来
    const towardSpan = (scrD + dy * Math.cos(elev)) / Math.sin(elev);
    const startX = launchStand.x + camRight.x * scrR + camToward.x * towardSpan;
    const startY = launchStand.y + dy;
    const startZ = launchStand.z + camRight.z * scrR + camToward.z * towardSpan;
    const heroYaw = swordPath[0].yaw;
    const hoverX = launchStand.x + Math.sin(heroYaw) * 0.42, hoverY = launchStand.y + 0.08, hoverZ = launchStand.z + Math.cos(heroYaw) * 0.42;
    // 水平投影圆弧：自 3 点钟高处沿弧线绕过亭台前缘，剑尖随切线转向，轻落于人物前方
    const chord = Math.hypot(hoverX - startX, hoverZ - startZ);
    const sag = 2.35; // 向观者前方凸出的弧矢，形成可见弧度
    const arcR = (chord * chord) / (8 * sag) + sag / 2;
    const ux = (hoverZ - startZ) / chord, uz = -(hoverX - startX) / chord; // 弦中垂线
    const sign = (ux * camToward.x + uz * camToward.z) >= 0 ? 1 : -1;
    const ox = (startX + hoverX) * 0.5 - sign * ux * (arcR - sag);
    const oz = (startZ + hoverZ) * 0.5 - sign * uz * (arcR - sag);
    const a0 = Math.atan2(startZ - oz, startX - ox);
    let a1 = Math.atan2(hoverZ - oz, hoverX - ox);
    while (a1 - a0 > Math.PI) a1 -= Math.PI * 2;
    while (a1 - a0 < -Math.PI) a1 += Math.PI * 2;
    const dir = a1 >= a0 ? 1 : -1;
    const e = smoothstep(0, 0.76, k);
    const settle = smoothstep(0.76, 1, k);
    const ang = lerp(a0, a1, e);
    const arcX = ox + Math.cos(ang) * arcR;
    const arcZ = oz + Math.sin(ang) * arcR;
    const arcY = lerp(startY, hoverY, smoothstep(0, 1, e)) + Math.sin(e * Math.PI) * 0.22;
    const yaw = Math.atan2(-Math.sin(ang) * dir, Math.cos(ang) * dir); // 剑尖沿圆弧切线
    swordGroup.position.set(
      lerp(arcX, launchStand.x, settle),
      lerp(arcY, launchStand.y - 0.006, settle),
      lerp(arcZ, launchStand.z, settle)
    );
    swordGroup.rotation.y = lerpAngle(yaw, heroYaw, smoothstep(0.58, 0.96, k));
    swordGroup.visible = true;
  } else if (u < CLIMB_TIME + PAVILION_TIME + SUMMON_TIME + FLIGHT_TIME) {
    // ③ 御剑凌空，顺时针绕主峰与第二高峰，末段转正朝向台阶并快速飞回起点
    const k = clamp((u - CLIMB_TIME - PAVILION_TIME - SUMMON_TIME) / FLIGHT_TIME, 0, 1);
    const e = flightProgress(k);
    const p = e * N_FLIGHT;
    const i = Math.min(N_FLIGHT - 1, Math.floor(p));
    const f = p - i;
    const A = swordPath[i], B = swordPath[i + 1];
    hero.position.x = lerp(A.pos.x, B.pos.x, f);
    hero.position.z = lerp(A.pos.z, B.pos.z, f);
    hero.position.y = lerp(A.pos.y, B.pos.y, f) + Math.sin(clock * 2.2) * 0.012 * Math.sin(k * Math.PI);
    hero.rotation.y = lerpAngle(lerpAngle(A.yaw, B.yaw, f), stairSteps[1].yaw, smoothstep(0.84, 1, k));
    swordGroup.visible = true;
    swordGroup.position.set(hero.position.x, hero.position.y - 0.006, hero.position.z);
    swordGroup.rotation.y = hero.rotation.y;
    backSword.visible = false; // 长剑出鞘，踏于足下御风而行
    setFlyPose(clock);
  } else {
    // ④ 落回石阶起点，收剑站定
    const k = clamp((u - CLIMB_TIME - PAVILION_TIME - SUMMON_TIME - FLIGHT_TIME) / LAND_TIME, 0, 1);
    swordGroup.visible = k < 0.30;
    swordGroup.scale.setScalar(0.40 * (1 - smoothstep(0, 0.30, k))); // 收剑归鞘
    swordGroup.position.set(land.pos.x, land.pos.y - 0.006, land.pos.z);
    const back = smoothstep(0.22, 0.42, k);
    backSword.visible = back > 0.01;
    backSword.scale.setScalar(lerp(0.75, 1, back));
    hero.position.copy(land.pos);
    hero.rotation.y = stairSteps[1].yaw; // 飞行末段已转正，落地保持正向台阶
    const g = smoothstep(0, 0.5, k);
    setFlyPose(clock);
    armL.rotation.x = lerp(armL.rotation.x, 0, g);
    armR.rotation.x = lerp(armR.rotation.x, 0, g);
    armL.rotation.z = lerp(armL.rotation.z, 0, g);
    armR.rotation.z = lerp(armR.rotation.z, 0, g);
    legL.rotation.x = lerp(legL.rotation.x, 0, g);
    legR.rotation.x = lerp(legR.rotation.x, 0, g);
    kneeL.rotation.x = lerp(kneeL.rotation.x, 0, g);
    kneeR.rotation.x = lerp(kneeR.rotation.x, 0, g);
    heroBody.rotation.x = lerp(heroBody.rotation.x, 0.04, g);
    skirt.rotation.x = lerp(skirt.rotation.x, 0, g);
    heroBody.position.y = lerp(heroBody.position.y, 0, g);
  }

  // 循环首尾于地面雾气中淡出淡入，衔接无痕；静帧直接落 fade=1 终态，无半透明入场过渡（B6）
  const fade = still ? 1 : clamp(Math.min(u / FADE_IN_TIME, (CYCLE_TIME - u) / FADE_IN_TIME), 0, 1);
  const transparent = fade < 0.999;
  for (const m of heroMaterials) {
    m.transparent = transparent;
    m.depthWrite = !transparent;
    m.opacity = fade;
  }
  gourdLight.intensity *= fade;
  mCinnabar.emissiveIntensity *= fade;
}

// ============================================================
// 昼夜模式平滑过渡
// ============================================================
let themeTarget = 0, themeT = 0;
function updateTheme(dt) {
  themeT += (themeTarget - themeT) * Math.min(1, dt * 3.0);
  const t = themeT;
  scene.fog.color.copy(DAY.fog).lerp(NIGHT.fog, t);
  scene.fog.density = lerp(DAY.fogDensity, NIGHT.fogDensity, t);
  hemi.color.copy(DAY.hemiSky).lerp(NIGHT.hemiSky, t);
  hemi.groundColor.copy(DAY.hemiGround).lerp(NIGHT.hemiGround, t);
  hemi.intensity = lerp(DAY.hemiI, NIGHT.hemiI, t);
  sun.color.copy(DAY.sun).lerp(NIGHT.sun, t);
  sun.intensity = lerp(DAY.sunI, NIGHT.sunI, t);
  sun.position.set(lerp(13, -11, t), lerp(19, 16, t), lerp(11, 9, t));
  for (const entry of tintPairs) entry.m.color.copy(entry.day).lerp(entry.night, t);
  gourdLight.intensity = lerp(0.55, 3.2, t);
  gourdLight.distance = lerp(2.0, 4.4, t);
  mCinnabar.emissiveIntensity = lerp(0.35, 1.55, t);
  foamMat.opacity = lerp(0.9, 0.55, t);
}

// ============================================================
// 交互、无障碍、静帧降级与窗口自适应
// ============================================================
const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const mobileQuery = window.matchMedia('(max-width: 767px)');
// 移动端与 prefers-reduced-motion 落静帧：山脚草地起步、直接呈现 fade=1 终态（A8/B6）
const isStaticFrame = () => reducedQuery.matches || mobileQuery.matches;

let raf = 0;
let staticRaf = 0;
let running = false;
function requestStaticRender() {
  if (running || staticRaf || !isStaticFrame()) return;
  staticRaf = requestAnimationFrame(() => {
    staticRaf = 0;
    controls.update();
    applyZoomBounds();
    renderer.render(scene, camera);
  });
}

// 昼夜跟随站内 ThemeToggle（html.dark），不设 diorama 独立昼夜按钮（A2/A9）
const htmlRoot = document.documentElement;
const syncTheme = () => {
  themeTarget = htmlRoot.classList.contains('dark') ? 1 : 0;
  if (isStaticFrame()) { themeT = themeTarget; updateTheme(0); requestStaticRender(); }
};
syncTheme();
themeT = themeTarget;
updateTheme(1);
new MutationObserver(syncTheme).observe(htmlRoot, { attributes: true, attributeFilter: ['class'] });

let playing = !isStaticFrame();
let ambientOn = !isStaticFrame();
const btnPause = document.getElementById('btnPause');
const btnBoost = document.getElementById('btnBoost');

const btnPauseLabel = btnPause.querySelector('[data-hud-label]') ?? btnPause;
function syncPauseBtn() {
  btnPauseLabel.textContent = playing ? '暂停攀登' : '继续攀登';
  btnPause.setAttribute('aria-pressed', String(!playing));
}
syncPauseBtn();
btnPause.addEventListener('click', () => {
  playing = !playing;
  syncPauseBtn();
  if (playing) startLoop(); // 静帧下由用户主动开启动画
});
// 助力：按住按钮持续加速（最高 9×），松开立即恢复常速
let boost = 0;
let boosting = false;
function setBoost(on) {
  boosting = on;
  if (!on) boost = 0;
  btnBoost.classList.toggle('boosting', on);
  if (on && !playing) { playing = true; syncPauseBtn(); }
  if (on) startLoop();
}
btnBoost.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  try { btnBoost.setPointerCapture(e.pointerId); } catch (_) {}
  boost = Math.max(boost, 0.35); // 按下即有即时加速反馈
  setBoost(true);
});
const endBoost = () => { if (boosting) setBoost(false); };
btnBoost.addEventListener('pointerup', endBoost);
btnBoost.addEventListener('pointercancel', endBoost);
btnBoost.addEventListener('lostpointercapture', endBoost);
window.addEventListener('pointerup', endBoost);
window.addEventListener('blur', endBoost);

function onResize() {
  ({ w, h } = measure());
  aspect = w / h;
  frustum = frustumFor(aspect);
  camera.left = -frustum * aspect / 2;
  camera.right = frustum * aspect / 2;
  camera.top = frustum / 2;
  camera.bottom = -frustum / 2;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(w, h);
  applyZoomBounds();
  requestStaticRender();
}
window.addEventListener('resize', onResize);
new ResizeObserver(onResize).observe(wrap);
controls.addEventListener('change', requestStaticRender); // 静帧下仍可单指拖拽旋转（B8）

// ============================================================
// 主循环与静帧切换
// ============================================================
const clock = new THREE.Clock();
let envTime = 0;

function animate() {
  if (!running) return;
  raf = requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const elapsed = clock.elapsedTime;
  if (ambientOn) envTime += dt;

  if (boosting) boost = Math.min(1, boost + dt * 2.2); // 按住约 0.3s 达到 9× 并保持
  if (playing) travelTime += dt * (1 + boost * 8.0);
  updateTheme(dt);
  updateHero(travelTime, elapsed, false);

  if (ambientOn) {
    updateSea(envTime);
    for (const l of cloudLayers) {
      l.group.rotation.y += l.speed * dt;
      l.group.position.y = l.baseY + Math.sin(envTime * 0.35 + l.baseY) * 0.045;
    }
    updatePetals(dt, envTime);
  }

  controls.update();
  applyZoomBounds();
  renderer.render(scene, camera);
}
function startLoop() {
  if (running) return;
  running = true;
  clock.getDelta();
  animate();
}
function enterStaticFrame() {
  running = false;
  cancelAnimationFrame(raf);
  cancelAnimationFrame(staticRaf);
  staticRaf = 0;
  playing = false;
  ambientOn = false;
  boost = 0;
  boosting = false;
  btnBoost.classList.remove('boosting');
  syncPauseBtn();
  travelTime = STATIC_TIME;
  updateHero(travelTime, 0, true);
  requestStaticRender();
}
const onMotionModeChange = () => {
  if (isStaticFrame()) enterStaticFrame();
  else { ambientOn = !reducedQuery.matches; startLoop(); }
};
reducedQuery.addEventListener('change', onMotionModeChange);
mobileQuery.addEventListener('change', onMotionModeChange);

// 首帧统一取 B6 静帧终态（山脚草地起步、fade=1、山 / 阶 / 少年完整），
// 不把加载淡入做成少年入场过渡；桌面动画在首帧渲染完成后从该终态继续行进。
travelTime = STATIC_TIME;
updateHero(travelTime, 0, isStaticFrame());
updateSea(0);
applyZoomBounds();
controls.update();
renderer.render(scene, camera);
if (!isStaticFrame()) startLoop(); // 移动端与减动效只渲染静态一帧，不启动主循环
document.addEventListener('visibilitychange', () => {
  if (isStaticFrame()) {
    if (!document.hidden) requestStaticRender();
  } else if (document.hidden) {
    running = false;
    cancelAnimationFrame(raf);
  } else if (!running) {
    startLoop();
  }
});
