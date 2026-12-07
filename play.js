/* Playground — drive a little car around NJR's island.
   three.js renders, cannon-es simulates. A raycast vehicle (suspension, grip, handbrake drift), knockable props and street lamps,
   a ring road with a timed lap, a 100 m strip timed against NJR's 11"78, penalty kicks, a jump, a giant pool table, bowling, a logic-gate circuit board,
   reverse parking, a lighthouse, ten easter eggs, and four buildings that project NJR's work, music, contacts and story as holograms.
   Loaded on demand by index.html: start(root, hooks) builds everything; the returned stop() tears it all down. */
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { FontLoader } from 'three/addons/loaders/FontLoader.js';
import { TextGeometry } from 'three/addons/geometries/TextGeometry.js';

const C = { mint: 0xd8f3e8, mintDeep: 0xa9dcc6, klein: 0x002fa7, coral: 0xff6b6b, ink: 0x0b1f3a, sand: 0xf3e6c8, white: 0xfdfcf7, red: 0xa50044, gold: 0xffd27a, track: 0xb0402c };

export async function start(root, hooks = {}) {
  /* ---------- renderer, scene, camera ---------- */
  const canvas = root.querySelector('canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  // quality ladder: pixel ratio steps down when frames are slow; the last step also drops shadows
  const COARSE = matchMedia('(pointer: coarse)').matches;   // phones: start lighter, their screens are small and dense anyway
  const PR = COARSE ? [Math.min(devicePixelRatio, 1.5), Math.min(devicePixelRatio, 1.25), 1, .8] : [Math.min(devicePixelRatio, 2), Math.min(devicePixelRatio, 1.5), 1, .8];
  let qLevel = COARSE ? 1 : 0, qAcc = 0, qSq = 0, qN = 0, qT = 0, qStart = performance.now();
  renderer.setPixelRatio(PR[qLevel]);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = COARSE ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;   // keep the site's flat, saturated palette
  const scene = new THREE.Scene();
  const bgCol = new THREE.Color(C.mint);
  scene.background = bgCol; scene.fog = new THREE.Fog(bgCol, 60, 150);
  const camera = new THREE.PerspectiveCamera(36, 1, .1, 400);

  const hemi = new THREE.HemisphereLight(0xffffff, 0x8fae7a, 1.05); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff4e6, 1.55);
  sun.castShadow = true; sun.shadow.mapSize.set(COARSE ? 1024 : 2048, COARSE ? 1024 : 2048);
  Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 90 }); sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -.0004; sun.shadow.normalBias = .03;
  scene.add(sun, sun.target);

  /* ---------- physics world ---------- */
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -18, 0) });
  // Hundreds of props stand still almost all the time: only test the bodies that are moving, against everything.
  // (Naive tests every pair, which grew to ~95k checks a substep; SAP only re-sorts on add/remove here, so far-off props were missed.)
  class ActiveBroadphase extends CANNON.NaiveBroadphase {
    collisionPairs(w, p1, p2) {
      const bodies = w.bodies, n = bodies.length, S = CANNON.Body.STATIC, Z = CANNON.Body.SLEEPING, live = b => b.type !== S && b.sleepState !== Z;
      for (let i = 0; i < n; i++) { const bi = bodies[i]; if (!live(bi)) continue;
        for (let j = 0; j < n; j++) { if (j === i) continue; const bj = bodies[j];
          if (j < i && live(bj)) continue;   // that pair was already tested from j
          if (this.needBroadphaseCollision(bi, bj)) this.intersectionTest(bi, bj, p1, p2); } }
    }
  }
  world.broadphase = new ActiveBroadphase();
  world.allowSleep = true;
  const groundMat = new CANNON.Material('ground'), propMat = new CANNON.Material('prop'), ballMat = new CANNON.Material('ball');
  world.defaultContactMaterial.friction = .35; world.defaultContactMaterial.restitution = .15;
  world.addContactMaterial(new CANNON.ContactMaterial(groundMat, propMat, { friction: .45, restitution: .1 }));
  world.addContactMaterial(new CANNON.ContactMaterial(groundMat, ballMat, { friction: .4, restitution: .55 }));
  // pins: lively off the car and off each other, slippery on the lane, so one good hit carries through the rack
  const pinMat = new CANNON.Material('pin');
  world.addContactMaterial(new CANNON.ContactMaterial(pinMat, propMat, { friction: .1, restitution: .55 }));
  world.addContactMaterial(new CANNON.ContactMaterial(pinMat, pinMat, { friction: .15, restitution: .5 }));
  world.addContactMaterial(new CANNON.ContactMaterial(pinMat, groundMat, { friction: .2, restitution: .15 }));
  world.addContactMaterial(new CANNON.ContactMaterial(propMat, ballMat, { friction: .3, restitution: .5 }));

  // boxes, not planes: SAP broadphase misses infinite planes in ray queries, which the wheels rely on
  // the ground ends at the island's edge: past the sand there is only sea
  const ground = new CANNON.Body({ mass: 0, material: groundMat, shape: new CANNON.Box(new CANNON.Vec3(143.2, 1, 143.2)) });
  ground.position.set(0, -1, 0); world.addBody(ground);
  // the play area is an island 280 m across: open lawns inside a white fence, a sandy rim, then the sea. The walls stand exactly where the fence is;
  // the car that touches one goes over the fence and into the sea, and that ends the drive
  const HALF = 140, FENCE = HALF + .7, EDGE = HALF + 3.2, fences = [];
  [[0, -FENCE, FENCE + .3, .25, 0, -1], [0, FENCE, FENCE + .3, .25, 0, 1], [-FENCE, 0, .25, FENCE + .3, -1, 0], [FENCE, 0, .25, FENCE + .3, 1, 0]].forEach(([x, z, hx, hz, nx, nz]) => {
    const w = new CANNON.Body({ mass: 0, shape: new CANNON.Box(new CANNON.Vec3(hx, 4, hz)) });
    w.position.set(x, 4, z); w.fence = [nx, nz]; world.addBody(w); fences.push(w);
  });
  // two-lane roads: a ring road round the island (the lap race), an avenue and a boulevard crossing at the plaza,
  // a road on each side out to the buildings, and short spurs to the lighthouse and the bowling alley
  const RING = 95;
  const ROADS = [[[0, -114], [0, 110]], [[-RING, 0], [RING, 0]],
    [[-55, -50], [-55, 50]], [[55, -50], [55, 50]], [[91, -91], [116, -116]]], RW = 4.4, WALK = 1.4;
  // the ring road is the race circuit: one closed curve round the island with S-bends, a chicane and a hairpin out to the east shore.
  // It runs anticlockwise on the map (south side west to east), which is the race direction the arrows show.
  const CIRCUIT = (() => {
    const ctrl = [[-91, 91], [-55, 95], [-30, 95], [-8, 95], [16, 95], [32, 86], [48, 99], [64, 88], [80, 95], [91, 88],
      [95, 66], [97, 52], [108, 45], [124, 45], [131.5, 42], [133, 38], [131.5, 34], [124, 31], [110, 31], [99, 24], [95, 0],
      [95, -28], [87, -48], [101, -68], [91, -91], [62, -95], [38, -88], [14, -100], [-10, -93], [-30, -100], [-58, -89], [-91, -91],
      [-95, -66], [-86, -46], [-103, -22], [-95, 0], [-88, 20], [-95, 40], [-96, 66]];
    const curve = new THREE.CatmullRomCurve3(ctrl.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, 'centripetal');
    const len = curve.getLength(), n = Math.round(len / 2.5), pts = curve.getSpacedPoints(n).slice(0, n).map(v => [v.x, v.z]);
    return { pts, n, len, step: len / n };
  })();
  const RINGSEG = CIRCUIT.pts.map((p, i) => [p, CIRCUIT.pts[(i + 1) % CIRCUIT.n]]);
  const SEGS = ROADS.concat(RINGSEG);
  const segD = (x, z, [[ax, az], [bx, bz]]) => { const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))); return Math.hypot(x - ax - t * dx, z - az - t * dz); };
  const roadD = (x, z) => { let d = 1e9; for (const r of SEGS) { const e = segD(x, z, r); if (e < d) d = e; } return d; };
  // the circuit at sample i: position, unit tangent (race direction), and the left-hand normal
  const ringAt = i => { const n = CIRCUIT.n; i = (i % n + n) % n; const a = CIRCUIT.pts[(i - 1 + n) % n], b = CIRCUIT.pts[(i + 1) % n], p = CIRCUIT.pts[(i % n + n) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return { x: p[0], z: p[1], tx: (b[0] - a[0]) / l, tz: (b[1] - a[1]) / l }; };
  const ringNear = (x, z) => { let bi = 0, bd = 1e9; CIRCUIT.pts.forEach(([px, pz], i) => { const d = (px - x) ** 2 + (pz - z) ** 2; if (d < bd) { bd = d; bi = i; } }); return bi; };
  const PLAZA = { x: 0, z: 0, r: 8 };
  // the four buildings sit far apart, one in each corner of the road grid; each has a parking bay at its door. size = [width, depth, height]
  const SITES = [
    { id: 'work', name: '作品 · 工作室', sign: '作品 · 工作室', hint: '下一个作品', bay: [-55, -50], b: [-55, -56.8], size: [8, 5.6, 3.6], kind: 'studio', col: C.klein },
    { id: 'music', name: '单曲循环 · 唱片店', sign: '单曲循环', hint: '下一首', bay: [55, -50], b: [55, -56.8], size: [7.4, 5.6, 3.4], kind: 'records', col: C.coral },
    { id: 'contact', name: '联系 · 邮局', sign: '联系 · 邮局', hint: '复制高亮的这一行', bay: [55, 50], b: [55, 56.8], size: [8, 5.6, 3.4], kind: 'post', col: 0x2f7d4f },
    { id: 'about', name: '关于 · 小屋', sign: '关于 NJR', hint: '翻页', bay: [-55, 50], b: [-55, 56.8], size: [7, 6, 2.8], kind: 'home', col: 0xb4553c }
  ];
  SITES.forEach(st => { const fx = st.bay[0] - st.b[0], fz = st.bay[1] - st.b[1], l = Math.hypot(fx, fz); st.f = [fx / l, fz / l]; st.yaw = Math.atan2(fx / l, fz / l); });
  // places to play: one in every gap of the road grid, and more out between the ring road and the shore
  const PAD = { x: 25, z: -45, r: 15 };                                    // the pool table's lot (r keeps props away)
  const JUMP = { x: -28, z: -40, w: 2.8, L: 4.6, h: 2.6, egg: 18 };   // egg: metres for the 飞人 egg, set from test runs a phone can manage                 // one big jump, run-up from the boulevard, landing to the north
  JUMP.lip = JUMP.z - JUMP.L;
  const BOWL = { z: 30, x0: -86, x1: -61, w: 7, head: -69, d: 1 };       // bowling: the car is the ball, rolling east off the circuit (away from the shore)
  const CHIP = { x: 28, z: 40, w: 20, d: 11 };                            // circuit board: switches, logic gates, LEDs
  const PARK = { x: -118, z: 80 };                                         // reverse into the box, nose out
  const LAP = (() => { const i = ringNear(-30, 95), r = ringAt(i); return { i, ...r }; })();   // start / finish line of the circuit
  const CP_N = 8, CPS = Array.from({ length: CP_N - 1 }, (_, k) => (LAP.i + Math.round((k + 1) * CIRCUIT.n / CP_N)) % CIRCUIT.n);   // checkpoints, in race order
  const LIGHT = { x: 122, z: -122 };                                       // lighthouse on the north-east point
  const CAMF = { x: -9 / Math.hypot(9, 11), z: -11 / Math.hypot(9, 11) };   // where the camera looks, flattened on the ground

  /* ---------- ground: mown lawn, the sandy rim, the sea ---------- */
  const grassTex = (() => {
    // one seamless 8 m tile (two mowing stripes); the noise wraps, so the tile repeats without seams
    const N = 256, cv = document.createElement('canvas'); cv.width = cv.height = N;
    const g = cv.getContext('2d'), img = g.createImageData(N, N), d = img.data;
    const hash = (x, y, p) => { x = ((x % p) + p) % p; y = ((y % p) + p) % p; const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
    const noise = (x, y, p) => {
      const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
      const a = hash(xi, yi, p), b = hash(xi + 1, yi, p), c = hash(xi, yi + 1, p), e = hash(xi + 1, yi + 1, p);
      return a + (b - a) * u + (c - a) * v + (a - b - c + e) * u * v;
    };
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = i / N, y = j / N, n = noise(x * 8, y * 8, 8) * .55 + noise(x * 16, y * 16, 16) * .28 + noise(x * 32, y * 32, 32) * .17;
      const grain = Math.random() - .5, stripe = i < N / 2 ? 1 : 0, p = (j * N + i) * 4;
      d[p] = 92 + n * 30 + stripe * 7 + grain * 12; d[p + 1] = 138 + n * 32 + stripe * 9 + grain * 14; d[p + 2] = 64 + n * 16 + stripe * 3 + grain * 7; d[p + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(HALF * 2 / 8, HALF * 2 / 8); t.anisotropy = 8;
    return t;
  })();
  {
    // big soft patches of lighter and darker grass, as vertex colours, so the repeating tile does not show
    const geo = new THREE.PlaneGeometry(HALF * 2, HALF * 2, 80, 80), pos = geo.attributes.position, cols = new Float32Array(pos.count * 3);
    const h = (x, y) => { const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return s - Math.floor(s); };
    const vn = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
      return h(xi, yi) * (1 - u) * (1 - v) + h(xi + 1, yi) * u * (1 - v) + h(xi, yi + 1) * (1 - u) * v + h(xi + 1, yi + 1) * u * v; };
    for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), y = pos.getY(i), n = vn(x / 22, y / 22) * .6 + vn(x / 9 + 3, y / 9) * .4, k = .84 + n * .3;
      cols[i * 3] = k * (1.02 - n * .06); cols[i * 3 + 1] = k; cols[i * 3 + 2] = k * (.94 + n * .05); }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    const lawn = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: grassTex, vertexColors: true, roughness: 1 }));
    lawn.rotation.x = -Math.PI / 2; lawn.receiveShadow = true; scene.add(lawn);
  }
  // the island's sandy rim and flank, and the sea around it
  const slab = new THREE.Mesh(new THREE.BoxGeometry(EDGE * 2, 1.2, EDGE * 2), new THREE.MeshStandardMaterial({ color: 0xe0cc9c, roughness: 1 }));
  slab.position.y = -.61; slab.receiveShadow = true; scene.add(slab);
  const seaTex = (() => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 256; const g = cv.getContext('2d');
    g.fillStyle = '#3f8db5'; g.fillRect(0, 0, 256, 256); g.strokeStyle = 'rgba(255,255,255,.16)'; g.lineWidth = 2; g.lineCap = 'round';
    for (let i = 0; i < 9; i++) { const y = (i * 71) % 256, x = (i * 113) % 256; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 14, y - 5, x + 28, y); g.quadraticCurveTo(x + 42, y + 5, x + 56, y); g.stroke(); }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(70, 70); return t;
  })();
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(700, 700), new THREE.MeshStandardMaterial({ map: seaTex, roughness: .35, metalness: .05 }));
  sea.rotation.x = -Math.PI / 2; sea.position.y = -.32; sea.receiveShadow = true; scene.add(sea);

  /* ---------- helpers ---------- */
  const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: .62, metalness: 0, flatShading: true, ...o });
  const shadowy = m => { m.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); return m; };
  const dynamic = [];   // [mesh, body] pairs kept in sync every frame
  const link = (mesh, body) => { dynamic.push([mesh, body]); scene.add(mesh); world.addBody(body); return body; };
  const label = (text, { size = 64, color = '#0b1f3a', font = '"Ma Shan Zheng", serif', w = 512, h = 160 } = {}) => {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const g = cv.getContext('2d'); g.fillStyle = color; g.font = `${size}px ${font}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2 + size * .06);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    return new THREE.Mesh(new THREE.PlaneGeometry(w / 100, h / 100), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }));
  };
  const flat = (mesh, x, z, rot = 0, y = .02) => { mesh.rotation.set(-Math.PI / 2, 0, rot); mesh.position.set(x, y, z); scene.add(mesh); return mesh; };
  await document.fonts.load('64px "Ma Shan Zheng"').catch(() => {});
  await document.fonts.load('64px "Permanent Marker"').catch(() => {});
  await document.fonts.load('64px "OpenDyslexic"').catch(() => {});

  /* ---------- roads, pavements, the plaza and the parking bays, as flat geometry ----------
     Layers sit a few millimetres apart, and every layer is one solid colour, so where two pieces of the same layer overlap nothing flickers. */
  {
    const kerbM = new THREE.MeshStandardMaterial({ color: 0xa9a398, roughness: 1 }), walkM = new THREE.MeshStandardMaterial({ color: 0xcdc8bc, roughness: 1 });
    const tarM = new THREE.MeshStandardMaterial({ color: 0x4a4d53, roughness: .95 });
    const band = ([ax, az], [bx, bz], w, y, m, ext = 0) => { const L = Math.hypot(bx - ax, bz - az), o = new THREE.Mesh(new THREE.PlaneGeometry(w, L + ext * 2), m);
      flat(o, (ax + bx) / 2, (az + bz) / 2, Math.atan2(-(bx - ax), -(bz - az)), y); o.receiveShadow = true; return o; };
    ROADS.forEach(([a, b]) => { band(a, b, RW + WALK * 2 + .4, .006, kerbM, WALK + .2); band(a, b, RW + WALK * 2, .010, walkM, WALK); band(a, b, RW, .016, tarM, RW / 2); });
    // the circuit as one ribbon per layer, following the curve
    const ribbon = (w, y, m, off = 0) => { const n = CIRCUIT.n, pos = new Float32Array((n + 1) * 6), idx = [];
      for (let i = 0; i <= n; i++) { const r = ringAt(i % n), nx = -r.tz, nz = r.tx; [-1, 1].forEach((sd, k) => { const o = off + sd * w / 2; pos.set([r.x + nx * o, y, r.z + nz * o], i * 6 + k * 3); }); }
      for (let i = 0; i < n; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
      m.side = THREE.DoubleSide; const o = new THREE.Mesh(geo, m); o.receiveShadow = true; scene.add(o); return o; };
    ribbon(RW + WALK * 2 + .4, .006, kerbM); ribbon(RW + WALK * 2, .010, walkM); ribbon(RW, .016, tarM);
    // parking bays: a widened patch of asphalt at the end of each spur, a white U and a P
    const white = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .85, depthWrite: false });
    SITES.forEach(st => {
      const [bx, bz] = st.bay, [fx, fz] = st.f, rot = Math.atan2(-fx, -fz);
      flat(new THREE.Mesh(new THREE.PlaneGeometry(7.6, 8), walkM), bx - fx * .6, bz - fz * .6, rot, .011).receiveShadow = true;
      flat(new THREE.Mesh(new THREE.PlaneGeometry(5.4, 6.4), tarM), bx, bz, rot, .017).receiveShadow = true;
      const at = (lx, lz) => [bx + lx * fz + lz * fx, bz - lx * fx + lz * fz];   // bay-local (across, along) → world
      [[-2.1, 0, .12, 5.6], [2.1, 0, .12, 5.6], [0, -2.8, 4.32, .12]].forEach(([lx, lz, w, h]) => flat(new THREE.Mesh(new THREE.PlaneGeometry(w, h), white), ...at(lx, lz), rot, .022));
      const p = label('P', { size: 120, color: 'rgba(255,255,255,.9)', font: '"OpenDyslexic", sans-serif', w: 160, h: 160 }); p.scale.setScalar(1.3);
      flat(p, ...at(0, .4), rot + Math.PI, .023);
    });
    // lane markings: dashed yellow centre lines and white edge lines, left out wherever another road, the plaza or a bay is underneath
    const clear = (x, z, i) => Math.hypot(x - PLAZA.x, z - PLAZA.z) > PLAZA.r + .6 && ROADS.every((r, k) => k === i || segD(x, z, r) > RW / 2 + .5) && (i === -1 || RINGSEG.every(r => segD(x, z, r) > RW / 2 + .5))
      && SITES.every(st => Math.hypot(x - st.bay[0], z - st.bay[1]) > 3.6);
    const dash = [], edge = [], edge2 = [];
    ROADS.forEach(([[ax, az], [bx, bz]], i) => { const L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L, yaw = Math.atan2(ux, uz);
      for (let t = 1.5; t < L - 1; t += 3.2) { const x = ax + ux * t, z = az + uz * t; if (clear(x, z, i)) dash.push([x, z, yaw]); }
      for (let t = .5; t < L; t += 1) for (const sd of [-1, 1]) { const o = sd * (RW / 2 - .28), x = ax + ux * t - uz * o, z = az + uz * t + ux * o; if (clear(x, z, i) && clear(ax + ux * t, az + uz * t, i)) edge.push([x, z, yaw]); } });
    for (let i = 0; i < CIRCUIT.n; i++) { const r = ringAt(i), yaw = Math.atan2(r.tx, r.tz);
      if (i % 2 === 0 && clear(r.x, r.z, -1)) dash.push([r.x, r.z, yaw]);
    }
    // the circuit's edge lines: one continuous strip per side, broken only where another road joins
    { const edgeM = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .75, depthWrite: false, side: THREE.DoubleSide }), n = CIRCUIT.n, ok = [];
      for (let i = 0; i < n; i++) { const r = ringAt(i); ok.push(clear(r.x, r.z, -1)); }
      let s0 = ok.indexOf(false); if (s0 < 0) s0 = 0;
      for (const sd of [-1, 1]) { const o = sd * (RW / 2 - .28); let run = [];
        const flush = () => { if (run.length > 1) { const pos = new Float32Array(run.length * 6), idx = [];
            run.forEach((i, k) => { const r = ringAt(i); [-.05, .05].forEach((w, j) => pos.set([r.x - r.tz * (o + w), .021, r.z + r.tx * (o + w)], k * 6 + j * 3)); if (k) { const a = (k - 1) * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); } });
            const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setIndex(idx); const m = new THREE.Mesh(geo, edgeM); m.renderOrder = 1; scene.add(m); } run = []; };
        for (let k = 1; k <= n + 1; k++) { const i = (s0 + k) % n; if (ok[i]) run.push(i); else flush(); } flush(); } }
    const marks = (pts, w, len, color, op) => { const geo = new THREE.PlaneGeometry(w, len); geo.rotateX(-Math.PI / 2);
      const im = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, depthWrite: false }), pts.length), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
      pts.forEach(([x, z, yaw, l], k) => im.setMatrixAt(k, m4.compose(v.set(x, .02, z), q.setFromAxisAngle(up, yaw), l ? new THREE.Vector3(1, 1, l) : one))); im.renderOrder = 1; scene.add(im); };
    marks(dash, .15, 1.7, 0xe9c46a, .95); marks(edge, .1, 1.02, 0xffffff, .75);
    // the plaza: paving in rings, with NJR painted in the middle
    flat(new THREE.Mesh(new THREE.CircleGeometry(PLAZA.r + .35, 64), kerbM), PLAZA.x, PLAZA.z, 0, .019).receiveShadow = true;
    flat(new THREE.Mesh(new THREE.CircleGeometry(PLAZA.r, 64), new THREE.MeshStandardMaterial({ color: 0xdcd5c6, roughness: 1 })), PLAZA.x, PLAZA.z, 0, .021).receiveShadow = true;
    const ringM = new THREE.MeshBasicMaterial({ color: 0x9c9486, transparent: true, opacity: .45, depthWrite: false });
    for (let r = 1.6; r < PLAZA.r; r += 1.6) flat(new THREE.Mesh(new THREE.RingGeometry(r - .03, r + .03, 64), ringM), PLAZA.x, PLAZA.z, 0, .023);
    const njr = label('NJR', { size: 150, color: 'rgba(0,47,167,.75)', font: '"Permanent Marker", sans-serif', w: 512, h: 200 }); njr.scale.setScalar(1.5);
    flat(njr, PLAZA.x, PLAZA.z, Math.atan2(9, 11), .024);
  }

  /* ---------- the car: raycast vehicle ---------- */
  const car = new THREE.Group();
  {
    // a low sports car, front = +z. The body is a side profile extruded across the width, under a tinted canopy, with
    // flared arches, skirts, a splitter, LED strips at the nose, a full-width tail light, a diffuser, twin exhausts and a wing.
    const bodyM = mat(C.klein, { flatShading: false, roughness: .35, metalness: .15 }), stripeM = mat(C.red, { flatShading: false, roughness: .35 });
    const wingM = mat(C.coral, { flatShading: false }), dark = mat(0x16181d, { roughness: .6 }), chrome = mat(0xc9ccd2, { flatShading: false, roughness: .25, metalness: .7 });
    const glass = mat(0x101823, { flatShading: false, roughness: .12, metalness: .35 });
    const W = 1.18, B = .035;
    // extrude a side profile [z, y] across the car: shape x → world z, extrusion → world x
    const extr = (pts, depth, bevel = B) => { const sh = new THREE.Shape(); pts.forEach(([z, y], i) => i ? sh.lineTo(z, y) : sh.moveTo(z, y)); sh.closePath();
      const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 6 });
      g.translate(0, 0, -depth / 2); g.rotateY(-Math.PI / 2); g.computeVertexNormals(); return g; };
    const prof = [[-1.18, -.06], [1.18, -.06], [1.25, .05], [1.19, .16], [.75, .26], [.32, .34], [-.6, .39], [-1.08, .37], [-1.2, .25]];
    const body = new THREE.Mesh(extr(prof, W - B * 2), bodyM); car.add(body);
    // a racing stripe over the top: the same profile, a hair larger, narrow
    const big = prof.map(([z, y]) => [z * 1.006, (y - .16) * 1.05 + .16]);
    const stripe = new THREE.Mesh(extr(big, .3, .03), stripeM); car.add(stripe);
    const canopy = new THREE.Mesh(extr([[.44, .3], [.06, .6], [-.48, .62], [-.98, .36], [-.2, .33]], .86, .05), glass); car.add(canopy);
    const roof = new THREE.Mesh(extr([[.0, .6], [-.46, .62], [-.62, .58], [-.1, .585]], .74, .03), bodyM); roof.position.y = .025; car.add(roof);
    // flared arches over the wheels
    const archGeo = new THREE.CylinderGeometry(.44, .44, .3, 16, 1, false, 0, Math.PI); archGeo.rotateZ(Math.PI / 2);
    [[.6, .78], [-.6, .78], [.6, -.78], [-.6, -.78]].forEach(([x, z]) => { const a = new THREE.Mesh(archGeo, bodyM); a.position.set(x * 1.02, -.2, z); car.add(a); });
    const part = (geo, m, x, y, z, rx = 0, ry = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, ry, 0); car.add(o); return o; };
    [-.62, .62].forEach(x => part(new THREE.BoxGeometry(.06, .1, .7), dark, x, -.06, 0));
    part(new THREE.BoxGeometry(1.24, .04, .26), dark, 0, -.08, 1.18);
    part(new THREE.BoxGeometry(1.0, .12, .18), dark, 0, -.03, -1.2);
    [-.25, 0, .25].forEach(x => part(new THREE.BoxGeometry(.03, .12, .2), dark, x, -.06, -1.24));
    [-.3, .3].forEach(x => part(new THREE.CylinderGeometry(.06, .06, .14, 12), chrome, x, .0, -1.27, Math.PI / 2));
    [-.6, .6].forEach(x => part(new THREE.BoxGeometry(.1, .07, .14), bodyM, x, .44, .3));
    part(new THREE.BoxGeometry(.5, .02, .3), dark, 0, .3, .62, .2);   // a hood vent
    // lamps: thin LED strips at the nose, a light bar across the tail
    const lightM = mat(0xfff6d0, { emissive: 0xfff3c4, emissiveIntensity: 1.6 });
    [-.42, .42].forEach(x => part(new THREE.BoxGeometry(.32, .045, .07), lightM, x, .14, 1.2, 0, x > 0 ? -.28 : .28));
    const tailM = mat(0xe0213a, { emissive: 0xe0213a, emissiveIntensity: .8 });
    part(new THREE.BoxGeometry(1.02, .05, .04), tailM, 0, .29, -1.235);
    // the wing, on two struts, with end plates
    part(new THREE.BoxGeometry(1.34, .04, .32), wingM, 0, .64, -1.0, -.08);
    [-.66, .66].forEach(x => part(new THREE.BoxGeometry(.03, .2, .38), dark, x, .62, -1.0));
    [-.35, .35].forEach(x => part(new THREE.BoxGeometry(.05, .24, .07), dark, x, .5, -.98));
    // the number on the bonnet
    const num = label('11', { size: 120, color: '#ffd27a', font: '"Permanent Marker", sans-serif', w: 256, h: 160 });
    num.scale.setScalar(.28); num.rotation.x = -Math.PI / 2 + .2; num.position.set(0, .315, .82); car.add(num);
    car.userData.paint = { bodyM, stripeM, wingM, stripe };
    // real headlights: two spotlights in the lamps, aimed down the road ahead, so the light falls on whatever is actually in front;
    // white reversing lamps in the tail bar
    const revM = mat(0xeeeeee, { emissive: 0xffffff, emissiveIntensity: 0 });
    [-.36, .36].forEach(x => part(new THREE.BoxGeometry(.14, .05, .045), revM, x, .225, -1.236));
    const heads = [-.42, .42].map(x => { const sl = new THREE.SpotLight(0xfff1d6, 0, 40, .36, .75, .9); sl.position.set(x, .16, 1.22); sl.target.position.set(x * 3, -.9, 18); car.add(sl, sl.target); return sl; });
    car.userData.lamps = { lightM, tailM, revM, heads };
    shadowy(car); num.castShadow = false; scene.add(car);
  }
  const chassis = new CANNON.Body({ mass: 150, material: propMat });
  chassis.addShape(new CANNON.Box(new CANNON.Vec3(.62, .22, 1.15)), new CANNON.Vec3(0, .12, 0));
  chassis.addShape(new CANNON.Box(new CANNON.Vec3(.52, .21, .5)), new CANNON.Vec3(0, .54, -.32));
  chassis.angularDamping = .55; chassis.allowSleep = false;
  const SPAWN = new CANNON.Vec3(0, 1.4, 2);
  chassis.position.copy(SPAWN);
  const vehicle = new CANNON.RaycastVehicle({ chassisBody: chassis, indexRightAxis: 0, indexUpAxis: 1, indexForwardAxis: 2 });
  const GRIP = 4.6, wheelR = .34;   // tuned up from 3.2: felt a little slippery
  const wheelOpts = {
    radius: wheelR, directionLocal: new CANNON.Vec3(0, -1, 0), axleLocal: new CANNON.Vec3(-1, 0, 0),
    suspensionStiffness: 38, suspensionRestLength: .32, maxSuspensionTravel: .32, dampingRelaxation: 2.4, dampingCompression: 4.2,
    frictionSlip: GRIP, rollInfluence: .04, maxSuspensionForce: 1e5, useCustomSlidingRotationalSpeed: true, customSlidingRotationalSpeed: -30,
    chassisConnectionPointLocal: new CANNON.Vec3()
  };
  [[.62, .78], [-.62, .78], [.62, -.78], [-.62, -.78]].forEach(([x, z]) => {
    wheelOpts.chassisConnectionPointLocal = new CANNON.Vec3(x, 0, z); vehicle.addWheel({ ...wheelOpts });
  });
  vehicle.addToWorld(world);
  const wheelGeo = new THREE.CylinderGeometry(wheelR, wheelR, .26, 24); wheelGeo.rotateZ(Math.PI / 2);
  const wheelMeshes = vehicle.wheelInfos.map(() => {
    const g = new THREE.Group(), tyre = new THREE.Mesh(wheelGeo, mat(0x15171b, { flatShading: false, roughness: .9 }));
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(.23, .23, .285, 20).rotateZ(Math.PI / 2), mat(0xc9ccd2, { flatShading: false, roughness: .3, metalness: .6 }));
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(.07, .07, .3, 10).rotateZ(Math.PI / 2), mat(0x2b2e34));
    g.add(tyre, rim, hub);
    for (let k = 0; k < 5; k++) { const sp = new THREE.Mesh(new THREE.BoxGeometry(.29, .04, .2), mat(0x3a3d44)); sp.rotation.x = k / 5 * Math.PI; g.add(sp); }
    shadowy(g); scene.add(g); return g;
  });

  /* ---------- props ---------- */
  // NJR letters, standing near the spawn, waiting to be knocked over
  const font = await new FontLoader().loadAsync('./vendor/helvetiker_bold.typeface.json').catch(() => null);
  const letterBodies = [];
  if (font) {
    const cols = [C.klein, C.coral, C.klein]; let x = -18;
    [...'NJR'].forEach((ch, i) => {
      const geo = new TextGeometry(ch, { font, size: 1.9, depth: .55, curveSegments: 4, bevelEnabled: true, bevelThickness: .05, bevelSize: .04, bevelSegments: 2 });
      geo.computeBoundingBox(); const bb = geo.boundingBox, sz = new THREE.Vector3(), mid = new THREE.Vector3();
      bb.getSize(sz); bb.getCenter(mid); geo.translate(-mid.x, -mid.y, -mid.z);
      const m = shadowy(new THREE.Mesh(geo, mat(cols[i])));
      const b = new CANNON.Body({ mass: 5, material: propMat, shape: new CANNON.Box(new CANNON.Vec3(sz.x / 2, sz.y / 2, sz.z / 2)) });
      b.position.set(x + sz.x / 2, sz.y / 2 + .01, -14); b.sleep(); x += sz.x + .35;
      b.sfx = 'letter'; link(m, b); letterBodies.push([b, b.position.clone()]);
    });
  }
  // cones: a slalom beside the strip and a few scattered
  const coneGeo = new THREE.ConeGeometry(.28, .8, 12), coneM = mat(C.coral), coneBand = mat(C.white);
  const cone = (x, z) => {
    const g = new THREE.Group(), c = new THREE.Mesh(coneGeo, coneM), band = new THREE.Mesh(new THREE.CylinderGeometry(.17, .2, .12, 12), coneBand), foot = new THREE.Mesh(new THREE.BoxGeometry(.6, .06, .6), coneM);
    band.position.y = .04; foot.position.y = -.37; g.add(c, band, foot); shadowy(g);
    const b = new CANNON.Body({ mass: .8, material: propMat });
    b.addShape(new CANNON.Cylinder(.08, .28, .8, 8)); b.addShape(new CANNON.Box(new CANNON.Vec3(.3, .03, .3)), new CANNON.Vec3(0, -.37, 0));
    b.position.set(x, .41, z); b.sfx = 'cone'; b.sleep(); link(g, b);
  };
  for (let i = 0; i < 7; i++) cone(12 + i * 6, -108.5 + (i % 2) * 1.6);

  /* ---------- the 100 m strip: drive it and get timed against 11"78 ---------- */
  const STRIP = { x0: -50, x1: 50, z: -117, w: 6 };
  const strip = new THREE.Mesh(new THREE.PlaneGeometry(STRIP.x1 - STRIP.x0 + 8, STRIP.w), mat(C.track, { flatShading: false, roughness: .95 }));
  flat(strip, 0, STRIP.z, 0, .025); strip.receiveShadow = true;
  for (let k = 1; k < 4; k++) { const l = new THREE.Mesh(new THREE.PlaneGeometry(STRIP.x1 - STRIP.x0 + 8, .05), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .6 })); flat(l, 0, STRIP.z - STRIP.w / 2 + k * STRIP.w / 4, 0, .027); }
  [STRIP.x0, STRIP.x1].forEach((x, i) => {
    const cv = document.createElement('canvas'); cv.width = 32; cv.height = 256; const g = cv.getContext('2d');
    for (let r = 0; r < 16; r++) for (let c = 0; c < 2; c++) { g.fillStyle = (r + c) % 2 ? '#111' : '#fff'; g.fillRect(c * 16, r * 16, 16, 16); }
    const t = new THREE.CanvasTexture(cv); t.magFilter = THREE.NearestFilter;
    flat(new THREE.Mesh(new THREE.PlaneGeometry(.6, STRIP.w), new THREE.MeshBasicMaterial({ map: t })), x, STRIP.z, 0, .029);
    flat(label(i ? '终点' : '起点', { size: 72, color: '#ffffff' }), x + (i ? 2.6 : -2.6), STRIP.z, Math.PI / 2, .03).scale.setScalar(.85);
  });
  flat(label('100 米 · NJR 最好成绩 11"78', { size: 54, color: '#b0402c', w: 900 }), -26, STRIP.z + STRIP.w / 2 + 1.4, 0, .03);

  /* ---------- football: a pitch, a goal and a ball ---------- */
  const PITCH = { x: 0, z: 122, w: 30, h: 17 };
  {
    const lineM = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .8 });
    const turfTex = (() => { const cv = document.createElement('canvas'); cv.width = 280; cv.height = 8; const g = cv.getContext('2d');
      for (let i = 0; i < 14; i++) { g.fillStyle = i % 2 ? '#4f9a45' : '#5ba84f'; g.fillRect(i * 20, 0, 20, 8); } const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t; })();
    const turf = new THREE.Mesh(new THREE.PlaneGeometry(PITCH.w, PITCH.h), new THREE.MeshStandardMaterial({ map: turfTex, roughness: 1 }));
    flat(turf, PITCH.x, PITCH.z, 0, .012).receiveShadow = true;
    const ln = (w, h, x, z) => flat(new THREE.Mesh(new THREE.PlaneGeometry(w, h), lineM), PITCH.x + x, PITCH.z + z, 0, .02);
    ln(PITCH.w, .08, 0, -PITCH.h / 2); ln(PITCH.w, .08, 0, PITCH.h / 2); ln(.08, PITCH.h, -PITCH.w / 2, 0); ln(.08, PITCH.h, PITCH.w / 2, 0); ln(.08, PITCH.h, 0, 0);
    flat(new THREE.Mesh(new THREE.RingGeometry(2.6, 2.7, 48), lineM), PITCH.x, PITCH.z, 0, .02);
    [-1, 1].forEach(sd => { ln(.08, 7, sd * (PITCH.w / 2 - 3.2), 0); ln(3.2, .08, sd * (PITCH.w / 2 - 1.6), -3.5); ln(3.2, .08, sd * (PITCH.w / 2 - 1.6), 3.5); });
  }
  const GOAL = { x: PITCH.x + PITCH.w / 2, z: PITCH.z, w: 5, h: 2, d: 1.4 };
  {
    const postM = mat(C.white), g = new THREE.Group();
    const bar = (w, h, d, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), postM); m.position.set(x, y, z); g.add(m);
      const b = new CANNON.Body({ mass: 0, shape: new CANNON.Box(new CANNON.Vec3(w / 2, h / 2, d / 2)) }); b.position.set(GOAL.x + x, y, GOAL.z + z); world.addBody(b); };
    bar(.12, GOAL.h, .12, 0, GOAL.h / 2, -GOAL.w / 2); bar(.12, GOAL.h, .12, 0, GOAL.h / 2, GOAL.w / 2); bar(.12, .12, GOAL.w + .12, 0, GOAL.h, 0);
    bar(.06, GOAL.h, .06, GOAL.d, GOAL.h / 2, -GOAL.w / 2); bar(.06, GOAL.h, .06, GOAL.d, GOAL.h / 2, GOAL.w / 2);
    const net = new THREE.Mesh(new THREE.BoxGeometry(GOAL.d, GOAL.h, GOAL.w), new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: .18, side: THREE.DoubleSide }));
    net.position.set(GOAL.d / 2, GOAL.h / 2, 0); g.add(net);
    const back = new CANNON.Body({ mass: 0, shape: new CANNON.Box(new CANNON.Vec3(.05, GOAL.h / 2, GOAL.w / 2)) }); back.position.set(GOAL.x + GOAL.d, GOAL.h / 2, GOAL.z); world.addBody(back);
    g.position.set(GOAL.x, 0, GOAL.z); shadowy(g); scene.add(g);
  }
  const ballTex = (() => {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128; const g = cv.getContext('2d');
    g.fillStyle = '#fdfcf7'; g.fillRect(0, 0, 256, 128); g.fillStyle = '#0b1f3a';
    for (let i = 0; i < 10; i++) { g.beginPath(); const x = (i * 53) % 256, y = 20 + (i * 37) % 90; for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2; g.lineTo(x + Math.cos(a) * 13, y + Math.sin(a) * 13); } g.fill(); }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const BALL0 = new CANNON.Vec3(PITCH.x + 6, .6, PITCH.z);
  const ball = link(shadowy(new THREE.Mesh(new THREE.SphereGeometry(.45, 24, 16), new THREE.MeshStandardMaterial({ map: ballTex, roughness: .5 }))),
    new CANNON.Body({ mass: .9, material: ballMat, shape: new CANNON.Sphere(.45), linearDamping: .25, angularDamping: .3 }));
  ball.position.copy(BALL0); ball.sfx = 'ball';
  /* ---------- penalties: park on the pad beside the pitch to take five; the camera drops behind the ball ---------- */
  const PEN = { x: GOAL.x - 9, z: GOAL.z };
  const pk = { on: false, phase: 'aim', ay: 1, az: 0, pt: 0, power: 0, shots: 0, goals: 0, streak: 0, t: 0, result: '', touched: false, kz: 0, ky: 0, rot: 0, dive: null, prev: new CANNON.Vec3(), lastB: false, lastX: false };
  let pkBest = Number(localStorage.getItem('njr-game-pk')) || 0;
  const keeper = new THREE.Group();
  {
    const shirt = mat(0xffd27a), dark = mat(0x0b1f3a), skin = mat(0xe8b48a), glove = mat(C.white);
    const part = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); keeper.add(o); return o; };
    part(new THREE.BoxGeometry(.32, .62, .5), dark, 0, .31, 0); part(new THREE.BoxGeometry(.36, .7, .72), shirt, 0, .97, 0);
    part(new THREE.SphereGeometry(.2, 16, 12), skin, 0, 1.52, 0); part(new THREE.BoxGeometry(.18, .16, 1.3), shirt, 0, 1.22, 0);
    [-1, 1].forEach(sd => part(new THREE.BoxGeometry(.22, .22, .22), glove, 0, 1.22, sd * .7));
    shadowy(keeper); keeper.visible = false; scene.add(keeper);
  }
  const keeperBody = new CANNON.Body({ mass: 0, type: CANNON.Body.KINEMATIC, material: propMat });
  keeperBody.addShape(new CANNON.Box(new CANNON.Vec3(.18, .68, .36)), new CANNON.Vec3(0, .68, 0));
  keeperBody.addShape(new CANNON.Box(new CANNON.Vec3(.12, .12, .78)), new CANNON.Vec3(0, 1.22, 0));
  keeperBody.position.set(GOAL.x - .45, -20, GOAL.z); world.addBody(keeperBody);
  keeperBody.addEventListener('collide', e => { if (e.body === ball) pk.touched = true; });
  const aimRing = new THREE.Group();
  {
    const m = new THREE.MeshBasicMaterial({ color: C.coral, transparent: true, opacity: .95, depthWrite: false, side: THREE.DoubleSide });
    aimRing.add(new THREE.Mesh(new THREE.RingGeometry(.2, .28, 32), m), new THREE.Mesh(new THREE.CircleGeometry(.05, 12), m));
    aimRing.rotation.y = -Math.PI / 2; aimRing.visible = false; scene.add(aimRing);
  }

  /* ---------- buildings that lead back into the site; drive into the bay at the door ---------- */
  const winM = mat(0x2c3b4f, { roughness: .2, emissive: 0xffc977, emissiveIntensity: 0 });   // windows glow at night
  const neonM = new THREE.MeshBasicMaterial({ color: C.coral, transparent: true, depthWrite: false });   // the record shop's sign takes an album's colour
  const neonCol = new THREE.Color(C.coral);
  const padR = 2.4;
  const pads = SITES.map(st => ({ id: st.id, name: st.name, hint: st.hint, x: st.bay[0], z: st.bay[1], col: st.col }));
  pads.push({ id: 'pk', name: '点球大战', hint: '开始踢点球', x: GOAL.x - 9, z: GOAL.z + 6, col: 0x3f9a5a });
  const toCam = Math.atan2(9, 11);   // rooftop signs turn to face the camera
  const roofSign = (text, x, y, z, col, w = 3.6, textM = null) => {
    const g = new THREE.Group(), board = new THREE.Mesh(new THREE.BoxGeometry(w, .9, .12), mat(col));
    const t = label(text, { size: 70, color: '#ffffff', w: 512, h: 120 }); t.scale.setScalar(Math.min(.62, (w - .3) / 5.12)); t.position.z = .07; if (textM) { textM.map = t.material.map; t.material = textM; }
    [-w / 2 + .4, w / 2 - .4].forEach(px => { const leg = new THREE.Mesh(new THREE.BoxGeometry(.08, .7, .08), mat(0x3a3f47)); leg.position.set(px, -.75, -.05); g.add(leg); });
    g.add(board, t); g.position.set(x, y + 1.1, z); g.rotation.y = toCam; scene.add(g); shadowy(board); return g;
  };
  SITES.forEach(st => {
    const [w, dd, h] = st.size, g = new THREE.Group(), front = dd / 2;
    const box = (bw, bh, bd, x, y, z, m) => { const o = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), m); o.position.set(x, y, z); g.add(o); return o; };
    if (st.kind === 'studio') {
      box(w, h, dd, 0, h / 2, 0, mat(0xf1efe9)); box(w + .2, .3, dd + .2, 0, h + .15, 0, mat(0xd2cec5));
      box(w - 1.6, 1.9, .06, -.4, 1.45, front + .03, winM); box(1, 2.1, .06, w / 2 - .9, 1.05, front + .03, mat(0x2b2f36));
      box(w - 1.2, .12, .5, 0, 2.55, front + .25, mat(C.klein));
    } else if (st.kind === 'records') {
      box(w, h, dd, 0, h / 2, 0, mat(0x343842)); box(w + .2, .25, dd + .2, 0, h + .12, 0, mat(0x24272e));
      box(w - 2.2, 1.7, .06, -.6, 1.35, front + .03, winM); box(1, 2.1, .06, w / 2 - 1, 1.05, front + .03, mat(0x15171c));
      const awT = (() => { const cv = document.createElement('canvas'); cv.width = 128; cv.height = 8; const c = cv.getContext('2d'); for (let i = 0; i < 8; i++) { c.fillStyle = i % 2 ? '#fdfcf7' : '#ff6b6b'; c.fillRect(i * 16, 0, 16, 8); } const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t; })();
      const aw = box(w - .4, .08, 1.3, 0, 2.55, front + .6, new THREE.MeshStandardMaterial({ map: awT, roughness: .9 })); aw.rotation.x = .32;
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(.55, .55, .05, 32), mat(0x15171c)); disc.rotation.x = Math.PI / 2; disc.position.set(w / 2 - 1, 2.75, front + .05); g.add(disc);
      const lbl = new THREE.Mesh(new THREE.CylinderGeometry(.2, .2, .06, 20), mat(C.coral)); lbl.rotation.x = Math.PI / 2; lbl.position.set(w / 2 - 1, 2.75, front + .07); g.add(lbl);
    } else if (st.kind === 'post') {
      box(w, h, dd, 0, h / 2, 0, mat(0xe9ddc2)); box(w + .2, .3, dd + .2, 0, h + .15, 0, mat(0x2f7d4f)); box(w + .02, .25, dd + .02, 0, .9, 0, mat(0x2f7d4f));
      [-2.2, 2.2].forEach(x => box(1.3, 1.1, .06, x, 1.9, front + .03, winM)); box(1.2, 2.1, .06, 0, 1.05, front + .03, mat(0x2f7d4f));
      // a post box by the bay
      const pb = new THREE.Group(), body = new THREE.Mesh(new THREE.BoxGeometry(.6, .9, .5), mat(0x2f7d4f)), lid = new THREE.Mesh(new THREE.CylinderGeometry(.25, .25, .6, 12, 1, false, 0, Math.PI), mat(0x2f7d4f)), slot = new THREE.Mesh(new THREE.BoxGeometry(.36, .04, .02), mat(0x111111));
      body.position.y = .75; lid.rotation.z = Math.PI / 2; lid.position.y = 1.2; slot.position.set(0, 1, .26); const leg = new THREE.Mesh(new THREE.BoxGeometry(.14, .3, .14), mat(0x3a3f47)); leg.position.y = .15;
      pb.add(body, lid, slot, leg); pb.position.set(3, 0, front + 1.2); g.add(pb);
    } else {
      box(w, h, dd, 0, h / 2, 0, mat(0xf6f1e6)); box(w + .1, .3, dd + .1, 0, .15, 0, mat(0xb9b2a4));
      const rs = new THREE.Shape(); rs.moveTo(-(dd / 2 + .45), 0); rs.lineTo(dd / 2 + .45, 0); rs.lineTo(0, 1.7); rs.closePath();
      const rg = new THREE.ExtrudeGeometry(rs, { depth: w + .4, bevelEnabled: false }); rg.translate(0, 0, -(w + .4) / 2); rg.rotateY(-Math.PI / 2);
      const roof = new THREE.Mesh(rg, mat(0xb4553c)); roof.position.y = h; g.add(roof);
      box(.5, 1.2, .5, w / 2 - 1.2, h + 1.1, -.6, mat(0x9b4a35));
      box(1, 1.9, .06, 0, .95, front + .03, mat(C.coral)); [-1.8, 1.8].forEach(x => box(1, .9, .06, x, 1.5, front + .03, winM));
    }
    g.position.set(st.b[0], 0, st.b[1]); g.rotation.y = st.yaw; shadowy(g); scene.add(g);
    winM.castShadow = false;
    const along = Math.abs(st.f[0]) > .5, body = new CANNON.Body({ mass: 0, shape: new CANNON.Box(new CANNON.Vec3((along ? dd : w) / 2, h / 2 + .5, (along ? w : dd) / 2)) });
    body.position.set(st.b[0], h / 2, st.b[1]); world.addBody(body);
    roofSign(st.sign, st.b[0], h + (st.kind === 'home' ? 1.2 : 0), st.b[1], st.kind === 'records' ? 0x1b1d22 : st.col, st.kind === 'records' ? 3 : 3.6, st.kind === 'records' ? neonM : null);
    // a soft highlight on the bay while the car stands in it
    const hl = new THREE.Mesh(new THREE.PlaneGeometry(along ? 5 : 3.8, along ? 3.8 : 5), new THREE.MeshBasicMaterial({ color: 0xfff3c4, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    flat(hl, st.bay[0], st.bay[1], 0, .03); pads.find(p => p.id === st.id).hl = hl;
  });
  { const p = pads.find(q => q.id === 'pk'), hl = new THREE.Mesh(new THREE.CircleGeometry(padR, 40), new THREE.MeshBasicMaterial({ color: 0xfff3c4, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    flat(hl, p.x, p.z, 0, .03); p.hl = hl;
    flat(new THREE.Mesh(new THREE.RingGeometry(padR - .12, padR, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .85 })), p.x, p.z, 0, .025);
    flat(label('点球', { size: 80, color: 'rgba(255,255,255,.95)', w: 256, h: 120 }), p.x, p.z, 0, .026).scale.setScalar(.9); }

  const anims = [];   // (dt, t) → void, run every frame
  /* ---------- the jump: a run-up, one big ramp, and a landing strip marked every 5 m ---------- */
  {
    const tar = new THREE.MeshStandardMaterial({ color: 0x4a4d53, roughness: .95 }), white = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .8, depthWrite: false });
    const runFrom = -3.6, runTo = JUMP.z + JUMP.L, land0 = JUMP.lip - 2, land1 = JUMP.lip - 42;
    flat(new THREE.Mesh(new THREE.PlaneGeometry(7, runFrom - runTo), tar), JUMP.x, (runFrom + runTo) / 2, 0, .013).receiveShadow = true;
    flat(new THREE.Mesh(new THREE.PlaneGeometry(13, land0 - land1), tar), JUMP.x, (land0 + land1) / 2, 0, .013).receiveShadow = true;
    for (const d of [10, 15, JUMP.egg, 20, 25, 30, 35, 40]) {
      flat(new THREE.Mesh(new THREE.PlaneGeometry(13, d === JUMP.egg ? .3 : d % 10 ? .1 : .22), d === JUMP.egg ? new THREE.MeshBasicMaterial({ color: 0xffd27a }) : white), JUMP.x, JUMP.lip - d, 0, .02);
      flat(label(`${d} 米`, { size: 64, color: d === JUMP.egg ? '#ffd27a' : 'rgba(255,255,255,.9)', w: 256, h: 100 }), JUMP.x + (d === JUMP.egg ? -8.6 : 8.6), JUMP.lip - d, 0, .02).scale.setScalar(.8);
    }
    flat(label('飞跃台', { size: 90, color: 'rgba(255,255,255,.9)' }), JUMP.x, runTo + 6, 0, .02).scale.setScalar(.9);
    const { w, L, h } = JUMP, rampM = mat(0xe9e5dc), slopeM = mat(C.coral), hazM = mat(0xffd27a);
    const V = [[-w, 0, -L], [w, 0, -L], [w, 0, L], [-w, 0, L], [-w, h, L], [w, h, L]], F = [[0, 1, 2, 3], [3, 2, 5, 4], [0, 4, 5, 1], [0, 3, 4], [1, 5, 2]];
    // physics: a tilted slab for the slope (the wheels' rays hit boxes reliably) and a block under the lip
    const a0 = Math.atan2(h, L * 2), T = .2, body = new CANNON.Body({ mass: 0, material: groundMat });
    const tilt = new CANNON.Quaternion(); tilt.setFromEuler(-a0, 0, 0);
    body.addShape(new CANNON.Box(new CANNON.Vec3(w, T, Math.hypot(L * 2, h) / 2)), new CANNON.Vec3(0, h / 2 - T * Math.cos(a0), T * Math.sin(a0)), tilt);
    body.addShape(new CANNON.Box(new CANNON.Vec3(w, (h - .45) / 2, .9)), new CANNON.Vec3(0, (h - .45) / 2, L - .9));
    body.position.set(JUMP.x, 0, JUMP.z); body.quaternion.setFromEuler(0, Math.PI, 0); world.addBody(body);
    const tri = (m, faces) => { const p = []; faces.forEach(f => { for (let k = 1; k < f.length - 1; k++) p.push(...V[f[0]], ...V[f[k]], ...V[f[k + 1]]); });
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); geo.computeVertexNormals(); return new THREE.Mesh(geo, m); };
    const g = new THREE.Group(); g.add(tri(rampM, [F[1], F[3], F[4]]), tri(slopeM, [F[2]]));
    const lip = new THREE.Mesh(new THREE.BoxGeometry(w * 2 + .02, .03, .5), hazM); lip.rotation.x = -a0; lip.position.set(0, h * (2 * L - .26) / (2 * L) + .02, L - .26); g.add(lip);
    g.position.set(JUMP.x, 0, JUMP.z); g.rotation.y = Math.PI; shadowy(g); scene.add(g);
  }
  /* ---------- the giant pool table: felt, cushions, six pockets, six balls; the car is the cue ball, in through the gap at the west end ---------- */
  const POOL = { x: PAD.x, z: PAD.z, w: 24, d: 13, br: .8, gate: 5 }, poolBalls = [], POCKETS = [];
  {
    const cushMat = new CANNON.Material('cushion'), poolMat = new CANNON.Material('poolball');
    world.addContactMaterial(new CANNON.ContactMaterial(poolMat, poolMat, { friction: .05, restitution: .92 }));
    world.addContactMaterial(new CANNON.ContactMaterial(poolMat, cushMat, { friction: .08, restitution: .82 }));
    world.addContactMaterial(new CANNON.ContactMaterial(poolMat, propMat, { friction: .1, restitution: .6 }));
    world.addContactMaterial(new CANNON.ContactMaterial(poolMat, groundMat, { friction: .06, restitution: .2 }));
    const { x, z, w, d, br, gate } = POOL, hw = w / 2, hd = d / 2;
    flat(new THREE.Mesh(new THREE.PlaneGeometry(w + 2.6, d + 2.6), new THREE.MeshStandardMaterial({ color: 0x6b3f22, roughness: .55 })), x, z, 0, .012).receiveShadow = true;
    flat(new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ color: 0x1d7a4c, roughness: .95 })), x, z, 0, .016).receiveShadow = true;
    const holeM = new THREE.MeshBasicMaterial({ color: 0x0b0c10 }), ringM = new THREE.MeshBasicMaterial({ color: 0xd9b26f });
    for (const [px, pz] of [[-hw + .7, -hd + .7], [0, -hd + .55], [hw - .7, -hd + .7], [-hw + .7, hd - .7], [0, hd - .55], [hw - .7, hd - .7]]) {
      POCKETS.push([x + px, z + pz]);
      flat(new THREE.Mesh(new THREE.CircleGeometry(1.25, 32), holeM), x + px, z + pz, 0, .02);
      flat(new THREE.Mesh(new THREE.RingGeometry(1.25, 1.42, 32), ringM), x + px, z + pz, 0, .021);
    }
    flat(new THREE.Mesh(new THREE.CircleGeometry(.18, 16), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .7 })), x + 5, z, 0, .02);   // the spot
    const cushM = mat(0x165f3b), railM = mat(0x7a4a2a);
    const cushion = (cx, cz, hx, hz) => {
      const b = new CANNON.Body({ mass: 0, material: cushMat, shape: new CANNON.Box(new CANNON.Vec3(hx, .65, hz)) }); b.position.set(cx, .65, cz); world.addBody(b);   // taller than a ball's centre, so balls bounce back instead of rolling over
      const m = new THREE.Mesh(new THREE.BoxGeometry(hx * 2, 1.15, hz * 2), cushM); m.position.set(cx, .575, cz);
      const r = new THREE.Mesh(new THREE.BoxGeometry(hx * 2 + .02, .14, hz * 2 + .02), railM); r.position.set(cx, 1.22, cz); scene.add(shadowy(m), shadowy(r));
    };
    cushion(x, z - hd - .3, hw + .6, .3); cushion(x, z + hd + .3, hw + .6, .3); cushion(x + hw + .3, z, .3, hd);
    const gl = (hd - gate / 2) / 2; cushion(x - hw - .3, z - hd + gl, .3, gl); cushion(x - hw - .3, z + hd - gl, .3, gl);   // the west end has a gap to drive in
    flat(label('台球桌 · 车就是母球', { size: 72, color: 'rgba(255,255,255,.9)', w: 900 }), x - 2, z + hd + 2.3, 0, .02).scale.setScalar(.85);
    const cols = ['#f2c230', '#2456c9', '#d23a2f', '#7a3fb0', '#ef7d22', '#1f8f4e'];
    const ballTexOf = (col, n) => { const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128; const g = cv.getContext('2d');
      g.fillStyle = col; g.fillRect(0, 0, 256, 128); g.fillStyle = '#fdfcf7'; for (const cx of [64, 192]) { g.beginPath(); g.arc(cx, 64, 26, 0, Math.PI * 2); g.fill(); }
      g.fillStyle = '#0b1f3a'; g.font = 'bold 34px "OpenDyslexic", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; for (const cx of [64, 192]) g.fillText(String(n), cx, 66);
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t; };
    const ballGeo = new THREE.SphereGeometry(br, 28, 18);
    let n = 0;
    for (let row = 0; row < 3; row++) for (let j = 0; j <= row; j++) {
      const m = shadowy(new THREE.Mesh(ballGeo, new THREE.MeshStandardMaterial({ map: ballTexOf(cols[n], n + 1), roughness: .25 })));
      const b = new CANNON.Body({ mass: 10, material: poolMat, shape: new CANNON.Sphere(br), linearDamping: .32, angularDamping: .35 });
      b.home = new CANNON.Vec3(x + 5 + row * br * 1.75, br + .02, z + (j - row / 2) * (br * 2 + .06)); b.position.copy(b.home); b.sfx = 'ball'; b.sleep();
      link(m, b); poolBalls.push(b); n++;
    }
  }
  // pool balls roll, they do not fly: the car's nose would otherwise scoop them over the cushions
  world.addEventListener('postStep', () => { for (const b of poolBalls) { if (b.potted) continue; const v = b.velocity;
    if (v.y > .8) v.y = .8; const h = Math.hypot(v.x, v.z); if (h > 17) { v.x *= 17 / h; v.z *= 17 / h; } } });
  /* ---------- bowling: a wooden lane with gutters, ten pins, and the car is the ball ---------- */
  const pins = [];
  {
    const L = Math.abs(BOWL.x0 - BOWL.x1), cx = (BOWL.x0 + BOWL.x1) / 2;
    const wood = (() => { const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64; const g = cv.getContext('2d');
      for (let i = 0; i < 16; i++) { g.fillStyle = ['#d9a86c', '#cf9c5f', '#e0b47a', '#d4a266'][i % 4]; g.fillRect(0, i * 4, 256, 4); }
      g.fillStyle = 'rgba(80,40,10,.25)'; for (let i = 0; i < 40; i++) g.fillRect(Math.random() * 256, Math.floor(Math.random() * 16) * 4, 30, 1);
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.repeat.set(4, 1); return t; })();
    flat(new THREE.Mesh(new THREE.PlaneGeometry(L, BOWL.w), new THREE.MeshStandardMaterial({ map: wood, roughness: .45 })), cx, BOWL.z, 0, .03).receiveShadow = true;
    const gutM = new THREE.MeshStandardMaterial({ color: 0x2b2e34, roughness: .6 });
    [-1, 1].forEach(sd => flat(new THREE.Mesh(new THREE.PlaneGeometry(L, .7), gutM), cx, BOWL.z + sd * (BOWL.w / 2 + .35), 0, .029).receiveShadow = true);
    const lm = new THREE.MeshBasicMaterial({ color: 0x8a2a1a, transparent: true, opacity: .8, depthWrite: false });
    flat(new THREE.Mesh(new THREE.PlaneGeometry(.12, BOWL.w), lm), BOWL.x0 + BOWL.d * 6, BOWL.z, 0, .035);   // foul line
    for (let i = -2; i <= 2; i++) { const a = new THREE.Mesh(new THREE.CircleGeometry(.28, 3), lm); flat(a, BOWL.x0 + BOWL.d * (12 + Math.abs(i) * 1.2), BOWL.z + i * 1.1, -BOWL.d * Math.PI / 2, .035); }
    flat(label('保龄球馆 · 一次撞倒 10 个瓶', { size: 64, color: '#8a2a1a', w: 900 }), BOWL.x0 + BOWL.d * 9, BOWL.z + BOWL.w / 2 + 2.4, 0, .03).scale.setScalar(.75);
    // no rails and no back wall: nothing here can trap the car; scattered pins are set up again once the car leaves
    // ten pins in a tight triangle, head pin towards the car: the rack is about twice the car's width, so the pins have to knock each other down
    const PIN_ALONG = .8, PIN_ACROSS = .74;
    const prof = [[0, 0], [.17, 0], [.24, .2], [.29, .45], [.24, .72], [.13, .92], [.15, 1.06], [.17, 1.18], [.12, 1.3], [0, 1.34]].map(([r, y]) => new THREE.Vector2(r, y - .67));
    const pinGeo = new THREE.LatheGeometry(prof, 14), pinM = mat(0xfdfcf7, { flatShading: false, roughness: .35 }), bandGeo = new THREE.CylinderGeometry(.135, .14, .06, 14), bandM = mat(0xc8102e);
    for (let r = 0; r < 4; r++) for (let j = 0; j <= r; j++) {
      const x = BOWL.head + BOWL.d * r * PIN_ALONG, z = BOWL.z + (j - r / 2) * PIN_ACROSS, g = new THREE.Group(), body = new THREE.Mesh(pinGeo, pinM);
      [.3, .4].forEach(y => { const bnd = new THREE.Mesh(bandGeo, bandM); bnd.position.y = y; g.add(bnd); }); g.add(body); shadowy(g);
      const b = new CANNON.Body({ mass: .9, material: pinMat, linearDamping: .1, angularDamping: .1 });
      b.addShape(new CANNON.Cylinder(.17, .28, 1.34, 10)); b.position.set(x, .68, z); b.sfx = 'pin'; b.sleep(); link(g, b);
      pins.push({ b, home: b.position.clone() });
    }
  }
  /* ---------- the circuit board: switches A B C feed an AND, an XOR and an OR; light the three LEDs the way the sign asks ----------
     L1 = A AND B, L2 = B XOR C, L3 = A OR C. Six of the eight LED patterns can be made, so every puzzle has an answer and takes some thought. */
  const chip = { sw: [0, 0, 0], target: '', prev: '', solved: 0, inside: -1, met: false }, chipMats = {}, chipPadM = [], chipLedM = [];
  const chipOut = sw => [sw[0] & sw[1], sw[1] ^ sw[2], sw[0] | sw[2]];
  const CHIP_PATS = [...new Set(Array.from({ length: 8 }, (_, n) => chipOut([n >> 2 & 1, n >> 1 & 1, n & 1]).join('')))];
  const CHIP_SW = [-4, 0, 4];   // switch rows (z offsets); switches sit at the west edge
  let chipSign = null;
  {
    const { x, z, w, d } = CHIP;
    flat(new THREE.Mesh(new THREE.PlaneGeometry(w + .8, d + .8), new THREE.MeshStandardMaterial({ color: 0xd9b26f, roughness: .5 })), x, z, 0, .012).receiveShadow = true;
    flat(new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ color: 0x0f5132, roughness: .75 })), x, z, 0, .014).receiveShadow = true;
    ['A', 'B', 'C', 'and', 'xor', 'or'].forEach(k => { chipMats[k] = new THREE.MeshBasicMaterial({ color: 0x9a6a3c }); });
    const yOf = { A: .022, B: .023, C: .024, and: .021, xor: .021, or: .021 };   // traces cross like a two-layer board
    const trace = (k, pts) => { for (let i = 0; i < pts.length - 1; i++) { const [ax, az] = pts[i], [bx, bz] = pts[i + 1], l = Math.hypot(bx - ax, bz - az) + .24;
      flat(new THREE.Mesh(new THREE.PlaneGeometry(ax === bx ? .24 : l, ax === bx ? l : .24), chipMats[k]), x + (ax + bx) / 2, z + (az + bz) / 2, 0, yOf[k]); } };
    trace('A', [[-6.7, -4], [-4, -4], [-4, -4.5], [-1.2, -4.5]]); trace('A', [[-4, -4], [-4, 3.5], [-1.2, 3.5]]);
    trace('B', [[-6.7, 0], [-5, 0], [-5, -3.5], [-1.2, -3.5]]); trace('B', [[-5, -.5], [-1.2, -.5]]);
    trace('C', [[-6.7, 4], [-3, 4], [-3, .5], [-1.2, .5]]); trace('C', [[-3, 4], [-3, 4.5], [-1.2, 4.5]]);
    ['and', 'xor', 'or'].forEach((k, i) => trace(k, [[1.2, CHIP_SW[i]], [6.2, CHIP_SW[i]]]));
    const icM = new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: .4 }), pinM = new THREE.MeshBasicMaterial({ color: 0xc9ccd2 });
    ['AND', 'XOR', 'OR'].forEach((t, i) => { const v = CHIP_SW[i];
      flat(new THREE.Mesh(new THREE.PlaneGeometry(2.4, 2), icM), x, z + v, 0, .026);
      for (let k = -2; k <= 2; k++) [-1, 1].forEach(sd => flat(new THREE.Mesh(new THREE.PlaneGeometry(.16, .3), pinM), x + k * .42, z + v + sd * 1.1, 0, .025));
      flat(label(t, { size: 60, color: '#fdfcf7', font: '"OpenDyslexic", sans-serif', w: 256, h: 100 }), x, z + v, 0, .03).scale.setScalar(.75); });
    CHIP_SW.forEach((v, i) => {
      const m = new THREE.MeshBasicMaterial({ color: 0x8a8f99 }); chipPadM.push(m);
      flat(new THREE.Mesh(new THREE.PlaneGeometry(2.8, 2.8), m), x - 8, z + v, 0, .026);
      flat(label('ABC'[i], { size: 90, color: '#0b1f3a', font: '"OpenDyslexic", sans-serif', w: 200, h: 140 }), x - 8, z + v, 0, .03).scale.setScalar(.8);
      const lm = new THREE.MeshBasicMaterial({ color: 0x4a1515 }); chipLedM.push(lm);
      flat(new THREE.Mesh(new THREE.CircleGeometry(.85, 28), lm), x + 7.2, z + v, 0, .026);
      flat(new THREE.Mesh(new THREE.RingGeometry(.85, 1.02, 28), pinM), x + 7.2, z + v, 0, .027);
    });
    flat(label('电路板 · 开过 A B C 拨开关，让三盏灯亮成牌子上的样子', { size: 54, color: '#0b1f3a', w: 1400 }), x, z + d / 2 + 2.2, 0, .02).scale.setScalar(.8);
    // the sign with the target pattern, standing at the east end and turned to the camera
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 256; const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const g = new THREE.Group(), board = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 1.7), new THREE.MeshBasicMaterial({ map: tex }));
    const back = new THREE.Mesh(new THREE.BoxGeometry(3.6, 1.9, .1), mat(0x0b1f3a)); back.position.z = -.06;
    [-1.3, 1.3].forEach(px => { const leg = new THREE.Mesh(new THREE.BoxGeometry(.1, 1.2, .1), mat(0x3a3f47)); leg.position.set(px, -1.4, -.06); g.add(leg); });
    g.add(back, board); g.position.set(x + w / 2 + 2, 2.1, z); g.rotation.y = toCam; shadowy(back); scene.add(g);
    chipSign = (pat, msg) => { const c = cv.getContext('2d'); c.fillStyle = '#0b1f3a'; c.fillRect(0, 0, 512, 256);
      c.fillStyle = '#fdfcf7'; c.font = '44px "Ma Shan Zheng", serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(msg || '目标', 256, 56);
      [...(pat || '???')].forEach((ch, i) => { const cx = 136 + i * 120; c.beginPath(); c.arc(cx, 160, 38, 0, Math.PI * 2);
        if (ch === '1') { c.fillStyle = '#ff3b30'; c.fill(); } else if (ch === '0') { c.lineWidth = 6; c.strokeStyle = 'rgba(253,252,247,.6)'; c.stroke(); } else { c.fillStyle = 'rgba(253,252,247,.25)'; c.fill(); }
        c.fillStyle = 'rgba(253,252,247,.55)'; c.font = '22px "OpenDyslexic", sans-serif'; c.fillText(`L${i + 1}`, cx, 222); });
      tex.needsUpdate = true; };
    chipSign('', '开到 A B C 上拨开关');
  }
  const chipShow = () => {
    const o = chipOut(chip.sw), lit = (m, on) => m.color.setHex(on ? 0xffd27a : 0x9a6a3c);
    ['A', 'B', 'C'].forEach((k, i) => { lit(chipMats[k], chip.sw[i]); chipPadM[i].color.setHex(chip.sw[i] ? 0xffd27a : 0x8a8f99); });
    ['and', 'xor', 'or'].forEach((k, i) => { lit(chipMats[k], o[i]); chipLedM[i].color.setHex(o[i] ? 0xff3b30 : 0x4a1515); });
    return o.join('');
  };
  const chipNewTarget = () => { const now = chipOut(chip.sw).join(''), pool = CHIP_PATS.filter(t => t !== now && t !== chip.prev);
    chip.target = pool[Math.floor(Math.random() * pool.length)]; chipSign(chip.target, '目标'); };
  chipShow();
  /* ---------- reverse parking: a painted box with a cone at each corner ---------- */
  {
    const white = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .85, depthWrite: false });
    flat(new THREE.Mesh(new THREE.PlaneGeometry(9, 12), new THREE.MeshStandardMaterial({ color: 0x4a4d53, roughness: .95 })), PARK.x, PARK.z + 2.5, 0, .013).receiveShadow = true;
    [[-1.5, 0, .14, 4.6], [1.5, 0, .14, 4.6], [0, -2.3, 3.14, .14]].forEach(([x, z, w, h]) => flat(new THREE.Mesh(new THREE.PlaneGeometry(w, h), white), PARK.x + x, PARK.z + z, 0, .02));
    [[-1.9, -2.7], [1.9, -2.7], [-1.9, 2.5], [1.9, 2.5]].forEach(([x, z]) => cone(PARK.x + x, PARK.z + z));
    flat(label('倒车入库 · 车头朝外停稳', { size: 64, color: 'rgba(255,255,255,.9)', w: 800 }), PARK.x, PARK.z + 6.6, 0, .02).scale.setScalar(.75);
  }
  /* ---------- the lap race: a start / finish arch over the ring road ---------- */
  {
    const g = new THREE.Group(), postM = mat(0xfdfcf7), off = RW / 2 + WALK + .7, th = Math.atan2(-LAP.tz, LAP.tx);
    [-1, 1].forEach(sd => { const p = new THREE.Mesh(new THREE.BoxGeometry(.4, 4.6, .4), postM); p.position.set(0, 2.3, sd * off); g.add(p);
      const b = new CANNON.Body({ mass: 0, shape: new CANNON.Box(new CANNON.Vec3(.2, 2.3, .2)) }); b.position.set(LAP.x - LAP.tz * sd * off, 2.3, LAP.z + LAP.tx * sd * off); b.quaternion.setFromEuler(0, th, 0); world.addBody(b); });
    const banner = new THREE.Mesh(new THREE.BoxGeometry(.3, .9, off * 2 + .4), mat(C.klein)); banner.position.y = 4.4; g.add(banner);
    [1, -1].forEach(sd => { const t = label('环岛赛 · 起点 / 终点', { size: 60, color: '#ffffff', w: 760, h: 110 }); t.scale.setScalar(.85); t.rotation.y = sd * Math.PI / 2; t.position.set(sd * .16, 4.4, 0); g.add(t); });
    g.position.set(LAP.x, 0, LAP.z); g.rotation.y = th; shadowy(g); scene.add(g);
    const cv = document.createElement('canvas'); cv.width = 32; cv.height = 256; const c2 = cv.getContext('2d');
    for (let r = 0; r < 16; r++) for (let c = 0; c < 2; c++) { c2.fillStyle = (r + c) % 2 ? '#111' : '#fff'; c2.fillRect(c * 16, r * 16, 16, 16); }
    const t = new THREE.CanvasTexture(cv); t.magFilter = THREE.NearestFilter;
    flat(new THREE.Mesh(new THREE.PlaneGeometry(.8, RW), new THREE.MeshBasicMaterial({ map: t })), LAP.x, LAP.z, th, .025);
  }
  /* ---------- the lighthouse on the north-east point: striped tower, a lantern, a beam that sweeps at night ---------- */
  let beamM = null, lanternM = null;
  {
    flat(new THREE.Mesh(new THREE.CircleGeometry(9, 48), new THREE.MeshStandardMaterial({ color: 0xcdc8bc, roughness: 1 })), LIGHT.x, LIGHT.z, 0, .012).receiveShadow = true;
    const stripes = (() => { const cv = document.createElement('canvas'); cv.width = 8; cv.height = 128; const g = cv.getContext('2d');
      for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#fdfcf7' : '#c8102e'; g.fillRect(0, i * 16, 8, 16); } const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t; })();
    const g = new THREE.Group();
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 2.3, 12, 24), new THREE.MeshStandardMaterial({ map: stripes, roughness: .6 })); tower.position.y = 6; g.add(tower);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.4, .8, 24), mat(0x8a8f99)); base.position.y = .4; g.add(base);
    const deck = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.1, .25, 24), mat(0x2e333b)); deck.position.y = 12.1; g.add(deck);
    lanternM = mat(0xfff1c2, { emissive: 0xffd88a, emissiveIntensity: .3, flatShading: false });
    const lantern = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1.5, 16), lanternM); lantern.position.y = 13; g.add(lantern);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(1.35, 1.2, 16), mat(0xc8102e)); cap.position.y = 14.35; g.add(cap);
    const door = new THREE.Mesh(new THREE.BoxGeometry(1, 1.9, .1), mat(0x2e333b)); door.position.set(0, 1.75, 2.15); door.rotation.x = -.07; g.add(door);
    g.position.set(LIGHT.x, 0, LIGHT.z); g.rotation.y = Math.PI * .75; shadowy(g); lantern.castShadow = false; scene.add(g);
    const b = new CANNON.Body({ mass: 0, shape: new CANNON.Cylinder(2.3, 3.4, 12, 12) }); b.position.set(LIGHT.x, 6, LIGHT.z); world.addBody(b);
    // the beam: two long, faint cones from the lantern, turning slowly
    const bt = (() => { const cv = document.createElement('canvas'); cv.width = 4; cv.height = 128; const g2 = cv.getContext('2d'), gr = g2.createLinearGradient(0, 0, 0, 128);
      gr.addColorStop(0, 'rgba(255,240,190,0)'); gr.addColorStop(1, 'rgba(255,240,190,1)'); g2.fillStyle = gr; g2.fillRect(0, 0, 4, 128); return new THREE.CanvasTexture(cv); })();
    beamM = new THREE.MeshBasicMaterial({ map: bt, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
    const spin = new THREE.Group(); spin.position.set(LIGHT.x, 13, LIGHT.z); scene.add(spin);
    [0, Math.PI].forEach(a => { const geo = new THREE.ConeGeometry(4, 60, 20, 1, true); geo.translate(0, -30, 0); const m = new THREE.Mesh(geo, beamM); m.rotation.z = Math.PI / 2 + a; m.rotation.x = .06; spin.add(m); });
    anims.push(dt => { spin.rotation.y += dt * .6; });
    flat(label('灯塔', { size: 90, color: '#0b1f3a' }), LIGHT.x + 4, LIGHT.z + 7, Math.atan2(9, 11), .02).scale.setScalar(.9);
  }

  /* ---------- holograms: park in a bay and the building projects NJR's own content above it, no page change ---------- */
  const holos = [];
  {
    const HW = 1280, HH = 800, PW = 8.6, PH = PW * HH / HW;
    const CY = '#9ff6ff', DIM = 'rgba(159,246,255,.62)', CN = '"Ma Shan Zheng", serif', MIX = '"OpenDyslexic", "Ma Shan Zheng", system-ui, sans-serif';
    const strip = t => String(t).replace(/<[^>]+>/g, '');
    const wrap = (g, text, maxW) => { const out = []; let cur = '';
      for (const ch of text) { if (ch === '\n') { out.push(cur); cur = ''; continue; }
        if (cur && g.measureText(cur + ch).width > maxW && !'，。、；：！？）》”'.includes(ch)) { out.push(cur); cur = ch.trim(); } else cur += ch; }
      if (cur) out.push(cur); return out; };
    const loadImg = (src, cors) => { const im = new Image(); if (cors) im.crossOrigin = 'anonymous'; im.decoding = 'async'; im.src = src; return im; };
    const ok = im => im && im.complete && im.naturalWidth > 0;
    // the frame every projection shares: tinted glass, a bright edge, corner brackets, a title, a footer with page dots
    const frame = (g, title, sub, foot, n = 0, i = 0) => {
      g.clearRect(0, 0, HW, HH);
      const bg = g.createLinearGradient(0, 0, 0, HH); bg.addColorStop(0, 'rgba(8,40,62,.80)'); bg.addColorStop(1, 'rgba(4,22,40,.72)');
      g.fillStyle = bg; g.beginPath(); g.roundRect(8, 8, HW - 16, HH - 16, 26); g.fill();
      g.strokeStyle = 'rgba(159,246,255,.55)'; g.lineWidth = 3; g.stroke();
      g.strokeStyle = CY; g.lineWidth = 8; g.lineCap = 'round';
      [[30, 30, 1, 1], [HW - 30, 30, -1, 1], [30, HH - 30, 1, -1], [HW - 30, HH - 30, -1, -1]].forEach(([x, y, sx, sy]) => { g.beginPath(); g.moveTo(x, y + sy * 60); g.lineTo(x, y); g.lineTo(x + sx * 60, y); g.stroke(); });
      g.shadowColor = 'rgba(120,240,255,.9)'; g.shadowBlur = 18; g.fillStyle = CY; g.textBaseline = 'alphabetic'; g.textAlign = 'left';
      g.font = `84px ${CN}`; g.fillText(title, 70, 135);
      if (sub) { g.font = `30px ${MIX}`; g.fillStyle = DIM; g.fillText(sub, 74, 182); }
      g.fillStyle = 'rgba(159,246,255,.35)'; g.fillRect(70, 205, HW - 140, 2);
      g.font = `28px ${MIX}`; g.fillStyle = DIM; g.fillText(foot, 74, HH - 54);
      for (let k = 0; k < n; k++) { g.beginPath(); g.arc(HW - 80 - (n - 1 - k) * 30, HH - 64, k === i ? 9 : 6, 0, Math.PI * 2); g.fillStyle = k === i ? CY : 'rgba(159,246,255,.35)'; g.fill(); }
      g.fillStyle = CY;
    };
    const finish = g => {   // scanlines: thin rows cut out of the image
      g.shadowBlur = 0; g.globalCompositeOperation = 'destination-out'; g.fillStyle = 'rgba(0,0,0,.28)';
      for (let y = 0; y < HH; y += 5) g.fillRect(0, y, HW, 2);
      g.globalCompositeOperation = 'source-over';
    };
    const lines = (g, arr, x, y, maxW, px, lh, font = MIX, max = 99) => { g.font = `${px}px ${font}`; let n = 0;
      for (const t of arr) for (const l of wrap(g, t, maxW)) { if (n++ >= max) return y; g.fillText(l, x, y); y += lh; } return y; };
    const picture = (g, im, x, y, w, h, fallback) => {
      g.save(); g.beginPath(); g.roundRect(x, y, w, h, 18); g.clip();
      if (ok(im)) { const r = Math.max(w / im.naturalWidth, h / im.naturalHeight), iw = im.naturalWidth * r, ih = im.naturalHeight * r;
        g.shadowBlur = 0; g.globalAlpha = .92; g.drawImage(im, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih); g.globalAlpha = 1;
        g.fillStyle = 'rgba(60,210,255,.16)'; g.fillRect(x, y, w, h); }
      else fallback();
      g.restore(); g.strokeStyle = 'rgba(159,246,255,.6)'; g.lineWidth = 3; g.beginPath(); g.roundRect(x, y, w, h, 18); g.stroke();
    };

    // what each building shows
    const projects = hooks.projects || [], songs = (hooks.playlist || []).flatMap(gr => gr.songs.map(([n, k]) => ({ n, a: gr.a, k }))), albums = hooks.albums || {};
    const contact = hooks.contact || [], about = hooks.about || [];
    const shotImg = projects.map(p => p.shots && p.shots[0] ? loadImg(p.shots[0][0]) : null), coverImg = {};
    const cover = k => { const a = albums[k]; if (!a || !a.img) return null; return coverImg[k] || (coverImg[k] = loadImg(`https://is1-ssl.mzstatic.com/image/thumb/${a.img}/400x400bb.jpg`, true)); };
    const CONTENT = {
      work: { n: () => projects.length, draw(g, i) {
        const p = projects[i]; if (!p) { frame(g, '作品', '', ''); return; }
        const meta = Object.fromEntries((p.meta || []).map(([k, v]) => [k, strip(v)]));
        frame(g, p.n, `${p.y || ''}${meta['类型'] ? ' · ' + meta['类型'] : ''}`, `${i + 1} / ${projects.length} · Enter 下一个作品`, projects.length, i);
        picture(g, shotImg[i], 70, 240, 520, 420, () => { g.fillStyle = p.c ? p.c[0] : '#0b2f4a'; g.fillRect(70, 240, 520, 420); g.fillStyle = p.c ? p.c[1] : CY; g.font = `220px ${CN}`; g.textAlign = 'center'; g.fillText([...p.n][0], 330, 530); g.textAlign = 'left'; });
        g.fillStyle = CY; let y = lines(g, [p.d], 640, 270, 570, 36, 52, CN, 4) + 18;
        g.fillStyle = DIM; for (const k of ['我做的', '技术', '状态']) if (meta[k] && y < 640) { g.font = `26px ${CN}`; g.fillStyle = DIM; g.fillText(k, 640, y); y = lines(g, [meta[k]], 640, y + 40, 570, 27, 38, MIX, 2) + 14; }
      } },
      music: { n: () => songs.length, draw(g, i) {
        const s0 = songs[i]; if (!s0) { frame(g, '单曲循环', '', ''); return; }
        const a = albums[s0.k];
        frame(g, '单曲循环', `${s0.a} · ${songs.length} 首在循环`, 'Enter 下一首 · 唱片店的招牌会换成这张专辑的颜色', 0, 0);
        picture(g, cover(s0.k), 70, 240, 420, 420, () => { const cx = 280, cy = 450; g.fillStyle = a ? a.bg : '#111'; g.fillRect(70, 240, 420, 420);
          g.fillStyle = '#0b0b0d'; g.beginPath(); g.arc(cx, cy, 170, 0, Math.PI * 2); g.fill(); g.strokeStyle = 'rgba(255,255,255,.08)'; g.lineWidth = 2;
          for (let r = 70; r < 165; r += 12) { g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke(); }
          g.fillStyle = a ? a.ac : CY; g.beginPath(); g.arc(cx, cy, 52, 0, Math.PI * 2); g.fill(); });
        g.fillStyle = CY; g.font = `110px ${MIX}`; let y = lines(g, [s0.n], 550, 360, 660, 104, 116, MIX, 2);
        g.fillStyle = DIM; g.font = `44px ${CN}`; g.fillText(s0.a, 554, y + 20);
        if (a) { g.font = `40px ${MIX}`; g.fillText(`《${a.n}》`, 540, y + 90); }
        // a little level meter
        for (let k = 0; k < 18; k++) { const hh = 14 + Math.abs(Math.sin(k * 1.7 + i)) * 60; g.fillStyle = 'rgba(159,246,255,.55)'; g.fillRect(554 + k * 34, 650 - hh, 22, hh); }
      } },
      contact: { n: () => contact.length, draw(g, i) {
        frame(g, '一起做点什么', '停在这里，按 Enter 复制高亮的那一行', '再按一次 Enter，换到下一行', contact.length, i);
        contact.forEach(([k, v], j) => { const y = 270 + j * 62, on = j === i;
          if (on) { g.fillStyle = 'rgba(159,246,255,.16)'; g.beginPath(); g.roundRect(60, y - 44, HW - 120, 58, 14); g.fill(); }
          g.fillStyle = on ? CY : DIM; g.font = `34px ${CN}`; g.fillText(k, 90, y); g.font = `34px ${MIX}`; g.fillText(v, 330, y);
          if (on) { g.font = `28px ${CN}`; g.textAlign = 'right'; g.fillText('Enter 复制', HW - 90, y); g.textAlign = 'left'; } });
      } },
      about: { n: () => about.length, draw(g, i) {
        const p = about[i]; if (!p) { frame(g, '关于', '', ''); return; }
        frame(g, p.t, p.sub || '', `${i + 1} / ${about.length} · Enter 翻页`, about.length, i);
        g.fillStyle = CY; lines(g, p.lines, 74, 290, HW - 150, 46, 74, MIX, 6);
      } }
    };

    const sweepTex = (() => { const cv = document.createElement('canvas'); cv.width = 4; cv.height = 256; const g = cv.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 256);
      gr.addColorStop(0, 'rgba(160,250,255,0)'); gr.addColorStop(.47, 'rgba(160,250,255,0)'); gr.addColorStop(.5, 'rgba(160,250,255,.55)'); gr.addColorStop(.53, 'rgba(160,250,255,0)'); gr.addColorStop(1, 'rgba(160,250,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 4, 256); const t = new THREE.CanvasTexture(cv); t.wrapT = THREE.RepeatWrapping; return t; })();
    const beamTex = (() => { const cv = document.createElement('canvas'); cv.width = 4; cv.height = 128; const g = cv.getContext('2d'), gr = g.createLinearGradient(0, 128, 0, 0);
      gr.addColorStop(0, 'rgba(140,240,255,.7)'); gr.addColorStop(1, 'rgba(140,240,255,.06)'); g.fillStyle = gr; g.fillRect(0, 0, 4, 128); return new THREE.CanvasTexture(cv); })();
    const baseM = mat(0x2a2f37, { flatShading: false, roughness: .4, metalness: .5 }), ringM = new THREE.MeshBasicMaterial({ color: 0x9ff6ff });
    SITES.forEach(st => {
      const C2 = CONTENT[st.id]; if (!C2) return;
      const cv = document.createElement('canvas'); cv.width = HW; cv.height = HH; const g = cv.getContext('2d');
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
      const geo = new THREE.PlaneGeometry(PW, PH).translate(0, PH / 2, 0);
      const pm = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false, depthTest: false, side: THREE.DoubleSide, fog: false });
      const sm = new THREE.MeshBasicMaterial({ map: sweepTex, transparent: true, opacity: 0, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, fog: false });
      const panel = new THREE.Mesh(geo, pm), sweep = new THREE.Mesh(geo, sm); panel.renderOrder = 30; sweep.renderOrder = 31;
      // a trapezoid of light from the projector up to the panel's lower edge
      const lift = 1.1, sh = new THREE.Shape(); sh.moveTo(-.5, -lift); sh.lineTo(.5, -lift); sh.lineTo(PW / 2, 0); sh.lineTo(-PW / 2, 0); sh.closePath();
      const bgeo = new THREE.ShapeGeometry(sh), uv = bgeo.attributes.uv, bp = bgeo.attributes.position; for (let k = 0; k < uv.count; k++) uv.setXY(k, .5, (bp.getY(k) + lift) / lift);
      const bm = new THREE.MeshBasicMaterial({ map: beamTex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
      const beam = new THREE.Mesh(bgeo, bm); beam.renderOrder = 29;
      const grp = new THREE.Group(); grp.add(beam, panel, sweep);
      const px = st.bay[0] + CAMF.x * 4.2, pz = st.bay[1] + CAMF.z * 4.2;
      grp.position.set(px, lift, pz); grp.rotation.y = Math.atan2(9, 11); grp.visible = false; scene.add(grp);
      // the projector on the ground: a dark puck with a glowing ring
      const base = new THREE.Mesh(new THREE.CylinderGeometry(.75, .9, .16, 28), baseM); base.position.set(px, .08, pz); base.castShadow = base.receiveShadow = true; scene.add(base);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(.62, .04, 6, 40), ringM); ring.rotation.x = Math.PI / 2; ring.position.set(px, .17, pz); scene.add(ring);
      const h = { id: st.id, st, px, pz, g, tex, grp, panel, pm, sm, bm, ring, i: 0, k: 0, glitch: 0, dirty: true,
        draw() { C2.draw(g, this.i); finish(g); tex.needsUpdate = true; this.dirty = false; },
        next() { const n = C2.n(); if (n) this.i = (this.i + 1) % n; this.glitch = .28; this.draw(); } };
      if (st.id === 'music') h.i = Math.max(0, songs.findIndex(x => x.a === '周杰伦'));
      holos.push(h);
      // redraw once pictures arrive
      const imgs = st.id === 'work' ? shotImg : [];
      imgs.forEach(im => im && im.addEventListener('load', () => { h.dirty = true; }));
      if (st.id === 'music') h.coverWatch = true;
    });
    holos.cover = cover; holos.ok = ok; holos.songs = songs;
  }

  /* ---------- map: a minimap in the corner, a full map on M / tap, both drawn from the camera's angle ---------- */
  const spots = [
    ...SITES.map(st => ({ name: st.name, x: st.bay[0], z: st.bay[1], col: st.col, go: [st.bay[0] + st.f[0] * 5, st.bay[1] + st.f[1] * 5, Math.atan2(-st.f[0], -st.f[1])] })),
    { name: '100 米跑道', x: 0, z: STRIP.z, col: C.track, go: [STRIP.x0 - 4, STRIP.z, Math.PI / 2] },
    { name: '点球大战', x: GOAL.x - 9, z: GOAL.z + 6, col: 0x3f9a5a, go: [GOAL.x - 17, GOAL.z + 6, Math.PI / 2] },   // on the pitch, west of the pad: the stand sits along the south touchline
    { name: '台球桌', x: PAD.x, z: PAD.z, col: 0x1d7a4c, go: [PAD.x - 21, PAD.z, Math.PI / 2] },
    { name: '飞跃台', x: JUMP.x, z: JUMP.z, col: C.coral, go: [JUMP.x, -6, Math.PI] },
    { name: '保龄球馆', x: (BOWL.x0 + BOWL.x1) / 2, z: BOWL.z, col: 0xc8102e, go: [BOWL.x0 - BOWL.d * 2, BOWL.z, BOWL.d * Math.PI / 2] },
    { name: '电路板', x: CHIP.x, z: CHIP.z, col: 0x0f5132, go: [CHIP.x - 14, CHIP.z, Math.PI / 2] },
    { name: '倒车入库', x: PARK.x, z: PARK.z, col: 0x8a8f99, go: [PARK.x, PARK.z + 10, 0] },
    { name: '环岛赛', x: LAP.x, z: LAP.z, col: C.klein, go: [LAP.x - LAP.tx * 9, LAP.z - LAP.tz * 9, Math.atan2(LAP.tx, LAP.tz)] },
    { name: '灯塔', x: LIGHT.x, z: LIGHT.z, col: 0xc8102e, go: [100, -100, Math.PI * .75] },
    { name: 'NJR', x: -14, z: -14, col: C.klein, go: [-14.5, -6, Math.PI] }
  ];
  const fl = Math.hypot(9, 11), F = { x: -9 / fl, z: -11 / fl }, Rt = { x: 11 / fl, z: -9 / fl };   // camera forward / right on the ground
  const proj = (x, z) => [x * Rt.x + z * Rt.z, -(x * F.x + z * F.z)];
  const hex = c => '#' + new THREE.Color(c).getHexString();
  const bigFit = (() => {
    const pts = [...spots.map(s => [s.x, s.z]), [STRIP.x0 - 4, STRIP.z - 3], [STRIP.x1 + 4, STRIP.z + 3], [STRIP.x0 - 4, STRIP.z + 3], [STRIP.x1 + 4, STRIP.z - 3],
      [PITCH.x + PITCH.w / 2 + 2, PITCH.z + PITCH.h / 2], [PITCH.x + PITCH.w / 2 + 2, PITCH.z - PITCH.h / 2]].map(([x, z]) => proj(x, z));
    const us = pts.map(p => p[0]), vs = pts.map(p => p[1]), c = [(Math.min(...us) + Math.max(...us)) / 2, (Math.min(...vs) + Math.max(...vs)) / 2];
    return { c, ext: Math.max(Math.max(...us) - Math.min(...us), Math.max(...vs) - Math.min(...vs)) / 2 + 4 };
  })();
  const mini = document.createElement('canvas'); mini.className = 'g-mini'; mini.title = '地图（M）'; mini.setAttribute('role', 'button'); mini.setAttribute('aria-label', '打开地图');
  const mapEl = document.createElement('div'); mapEl.className = 'g-map';
  mapEl.innerHTML = '<div class="g-map-in"><span class="g-map-t">地图 <small class="g-eggs"></small></span><canvas></canvas><div class="g-egglist"></div><p>点一下点位，直接开过去<span class="g-map-k"> · M / Esc 关闭</span></p></div>';
  root.append(mini, mapEl);
  const bigCv = mapEl.querySelector('canvas');
  let mapOpen = false, bigSize = 0, bigHits = [];
  const sizeCanvas = (cv, css) => { const dpr = Math.min(devicePixelRatio, 2); cv.width = cv.height = Math.round(css * dpr); cv.style.width = cv.style.height = css + 'px'; return dpr; };
  const drawMap = (cv, css, big) => {
    const g = cv.getContext('2d'), dpr = cv.width / css, R = css / 2, k = big ? R * .88 / bigFit.ext : R / 44;
    const [ou, ov] = big ? bigFit.c : proj(chassis.position.x, chassis.position.z);   // the minimap follows the car; the big map frames the playable area
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, css, css);
    const P = (x, z) => { const [u, v] = proj(x, z); return [R + (u - ou) * k, R + (v - ov) * k]; };
    const poly = (pts, fill, stroke) => { g.beginPath(); pts.forEach(([x, z], i) => { const [a, b] = P(x, z); i ? g.lineTo(a, b) : g.moveTo(a, b); }); g.closePath(); if (fill) { g.fillStyle = fill; g.fill(); } if (stroke) { g.strokeStyle = stroke; g.lineWidth = 1; g.stroke(); } };
    g.save(); g.beginPath(); if (big) g.roundRect(1, 1, css - 2, css - 2, 22); else g.arc(R, R, R - 1, 0, Math.PI * 2); g.clip();
    if (big) { g.fillStyle = 'rgba(11,31,58,.06)'; g.fillRect(0, 0, css, css); }
    g.fillStyle = '#4c93bd'; g.fillRect(0, 0, css, css);
    poly([[-EDGE, -EDGE], [EDGE, -EDGE], [EDGE, EDGE], [-EDGE, EDGE]], '#e4d0a0');
    poly([[-HALF, -HALF], [HALF, -HALF], [HALF, HALF], [-HALF, HALF]], '#78a85f', 'rgba(255,255,255,.6)');
    const disc = (x, z, r, c) => { g.beginPath(); g.arc(...P(x, z), r * k, 0, Math.PI * 2); g.fillStyle = c; g.fill(); };
    const ringPath = () => { g.beginPath(); CIRCUIT.pts.forEach(([x, z], i) => { const [a, b] = P(x, z); i ? g.lineTo(a, b) : g.moveTo(a, b); }); g.closePath(); };
    g.lineCap = 'butt'; g.lineJoin = 'round'; g.lineWidth = (RW + WALK * 2) * k; g.strokeStyle = '#c9c4b9';
    ROADS.forEach(([a, b]) => { g.beginPath(); g.moveTo(...P(...a)); g.lineTo(...P(...b)); g.stroke(); }); ringPath(); g.stroke();
    g.lineWidth = RW * k; g.strokeStyle = '#5a5d63';
    ROADS.forEach(([a, b]) => { g.beginPath(); g.moveTo(...P(...a)); g.lineTo(...P(...b)); g.stroke(); }); ringPath(); g.stroke();
    if (lap) { g.lineWidth = Math.max(2, RW * k * .45); g.strokeStyle = 'rgba(0,47,167,.75)'; ringPath(); g.stroke(); const c = ringAt(CPS[lap.i] ?? LAP.i); disc(c.x, c.z, Math.max(4, 6 / k), '#f4c430'); }
    g.beginPath(); g.arc(...P(PLAZA.x, PLAZA.z), PLAZA.r * k, 0, Math.PI * 2); g.fillStyle = '#d9d2c3'; g.fill();
    SITES.forEach(st => { const [w, dd] = st.size, along = Math.abs(st.f[0]) > .5, hw = (along ? dd : w) / 2, hd = (along ? w : dd) / 2;
      poly([[st.b[0] - hw, st.b[1] - hd], [st.b[0] + hw, st.b[1] - hd], [st.b[0] + hw, st.b[1] + hd], [st.b[0] - hw, st.b[1] + hd]], '#8a8f99'); });
    poly([[STRIP.x0 - 4, STRIP.z - STRIP.w / 2], [STRIP.x1 + 4, STRIP.z - STRIP.w / 2], [STRIP.x1 + 4, STRIP.z + STRIP.w / 2], [STRIP.x0 - 4, STRIP.z + STRIP.w / 2]], hex(C.track));
    poly([[PITCH.x - PITCH.w / 2, PITCH.z - PITCH.h / 2], [PITCH.x + PITCH.w / 2, PITCH.z - PITCH.h / 2], [PITCH.x + PITCH.w / 2, PITCH.z + PITCH.h / 2], [PITCH.x - PITCH.w / 2, PITCH.z + PITCH.h / 2]], '#5ba84f');
    const rect = (x0, z0, x1, z1, c) => poly([[x0, z0], [x1, z0], [x1, z1], [x0, z1]], c);
    rect(POOL.x - POOL.w / 2 - 1.3, POOL.z - POOL.d / 2 - 1.3, POOL.x + POOL.w / 2 + 1.3, POOL.z + POOL.d / 2 + 1.3, '#1d7a4c');
    rect(JUMP.x - 3.5, -3.6, JUMP.x + 3.5, JUMP.lip - 42, '#5a5d63'); rect(JUMP.x - JUMP.w, JUMP.z - JUMP.L, JUMP.x + JUMP.w, JUMP.z + JUMP.L, hex(C.coral));
    rect(BOWL.x1, BOWL.z - BOWL.w / 2, BOWL.x0, BOWL.z + BOWL.w / 2, '#d9a86c');
    rect(CHIP.x - CHIP.w / 2, CHIP.z - CHIP.d / 2, CHIP.x + CHIP.w / 2, CHIP.z + CHIP.d / 2, '#0f5132');
    rect(PARK.x - 4.5, PARK.z - 3.5, PARK.x + 4.5, PARK.z + 8.5, '#5a5d63');
    disc(LIGHT.x, LIGHT.z, 9, '#cdc8bc'); disc(LIGHT.x, LIGHT.z, 3, '#c8102e');
    if (big) bigHits = [];
    const marks = spots.map(s => [...P(s.x, s.z), s]);
    for (const [a, b, s] of marks) {
      const r = big ? 7 : 4.5;
      g.beginPath(); g.arc(a, b, r + (big ? 2.5 : 1.5), 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill();
      g.beginPath(); g.arc(a, b, r, 0, Math.PI * 2); g.fillStyle = hex(s.col); g.fill();
      if (big) bigHits.push([a, b, s]);
    }
    if (big) {
      // labels: above the dot if there is room, else below, right or left, so neighbours never overlap
      g.font = '16px "Ma Shan Zheng", serif'; g.textBaseline = 'middle';
      const taken = marks.map(([a, b]) => [a - 9, b - 9, a + 9, b + 9]), hit = r => taken.some(q => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1]);
      for (const [a, b, s] of marks) {
        const w = g.measureText(s.name).width + 6, h = 18;
        const opts = [[a - w / 2, b - 12 - h], [a - w / 2, b + 12], [a + 12, b - h / 2], [a - 12 - w, b - h / 2], [a - w / 2, b - 30 - h], [a - w / 2, b + 30]];
        const [x, y] = opts.find(([x, y]) => !hit([x, y, x + w, y + h])) || opts[0];
        taken.push([x, y, x + w, y + h]);
        g.textAlign = 'left'; g.lineWidth = 4; g.strokeStyle = 'rgba(255,255,255,.92)'; g.strokeText(s.name, x + 3, y + h / 2); g.fillStyle = '#0b1f3a'; g.fillText(s.name, x + 3, y + h / 2);
      }
    }
    // the car: an arrow pointing where the nose points
    const fw = new CANNON.Vec3(); chassis.quaternion.vmult(new CANNON.Vec3(0, 0, 1), fw);
    const [cx, cy] = P(chassis.position.x, chassis.position.z), [du, dv] = proj(fw.x, fw.z), ang = Math.atan2(dv, du), s = big ? 11 : 7;
    g.save(); g.translate(cx, cy); g.rotate(ang);
    g.beginPath(); g.moveTo(s, 0); g.lineTo(-s * .7, s * .62); g.lineTo(-s * .35, 0); g.lineTo(-s * .7, -s * .62); g.closePath();
    g.fillStyle = hex(C.coral); g.strokeStyle = '#fff'; g.lineWidth = 2; g.lineJoin = 'round'; g.stroke(); g.fill(); g.restore();
    g.restore(); g.beginPath(); if (big) g.roundRect(1, 1, css - 2, css - 2, 22); else g.arc(R, R, R - 1, 0, Math.PI * 2); g.strokeStyle = 'rgba(11,31,58,.18)'; g.lineWidth = 1; g.stroke();
  };
  let miniSize = 0;
  const layoutMaps = () => {
    miniSize = root.clientWidth < 600 ? 108 : 148; sizeCanvas(mini, miniSize);
    bigSize = Math.round(Math.min(560, root.clientWidth * .88, root.clientHeight * .58)); sizeCanvas(bigCv, bigSize);
  };
  layoutMaps();
  const setMap = open => { if (open !== mapOpen) sfx('map'); mapOpen = open; root.classList.toggle('map-open', open); keys.clear(); if (open) { mapEl.querySelector('.g-eggs').textContent = `彩蛋 ${found.size} / ${EGG_N}`; mapEl.querySelector('.g-egglist').innerHTML = Object.entries(EGGS).map(([id, [n, h]]) => found.has(id) ? `<span class="on">${n}</span>` : `<span title="提示">？ ${h}</span>`).join(''); drawMap(bigCv, bigSize, true); } };
  mini.addEventListener('click', () => setMap(true));
  mapEl.addEventListener('click', e => {
    if (e.target !== bigCv) { setMap(false); return; }
    const r = bigCv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    let best = null, bd = 26;
    for (const [a, b, s] of bigHits) { const d = Math.hypot(a - x, b - y); if (d < bd) { bd = d; best = s; } }
    if (best) { teleport(...best.go); setMap(false); say(best.name); }
  });
  function teleport(x, z, yaw) {
    chassis.position.set(x, 1.2, z); chassis.velocity.setZero(); chassis.angularVelocity.setZero();
    chassis.quaternion.setFromEuler(0, yaw, 0); firstFrame = true; sfx('whoosh');
  }

  const VINYL = { x: -128, z: 128 };   // the hidden record (easter egg), out in a far corner
  const rnd = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
  // free lawn: off roads and pavements, clear of the strip, pitch, buildings, bays, plaza, pad, ramps and the hidden record
  const free = (x, z, m = 0) => roadD(x, z) > RW / 2 + WALK + m && Math.hypot(x - VINYL.x, z - VINYL.z) > 3 + m && Math.hypot(x - PLAZA.x, z - PLAZA.z) > PLAZA.r + 1 + m
    && !(Math.abs(z - STRIP.z) < STRIP.w / 2 + 3 + m && Math.abs(x) < 57 + m) && !(Math.abs(x - PITCH.x) < PITCH.w / 2 + 2 + m && Math.abs(z - PITCH.z) < PITCH.h / 2 + 6 + m)
    && SITES.every(st => Math.hypot(x - st.b[0], z - st.b[1]) > 7 + m && Math.hypot(x - st.bay[0], z - st.bay[1]) > 6 + m)
    && Math.hypot(x - PAD.x, z - PAD.z) > PAD.r + 1 + m && !(Math.abs(x - JUMP.x) < 9 + m && z < -2 + m && z > JUMP.lip - 44 - m)
    && !((x - BOWL.x0) * BOWL.d > -2 - m && (x - BOWL.x1) * BOWL.d < 3 + m && Math.abs(z - BOWL.z) < BOWL.w / 2 + 4 + m) && !(Math.abs(x - CHIP.x) < 14 + m && Math.abs(z - CHIP.z) < 9 + m)
    && Math.hypot(x - PARK.x, z - PARK.z - 2) > 8 + m && Math.hypot(x - LIGHT.x, z - LIGHT.z) > 10 + m && Math.hypot(x - LAP.x, z - LAP.z) > 6 + m
    && Math.abs(x) < HALF - 2 && Math.abs(z) < HALF - 2;
  /* ---------- wildflowers in loose clumps: colour on the big lawns, nothing to crash into ---------- */
  {
    const pts = [], fcols = [0xfdfcf7, 0xf4c430, 0xe76f9a, 0x9b5de5, 0xff8c6b];
    for (let c = 0; c < 170; c++) { const cx = (rnd() * 2 - 1) * (HALF - 4), cz = (rnd() * 2 - 1) * (HALF - 4), col = fcols[c % fcols.length];
      for (let k = 0; k < 14; k++) { const x = cx + (rnd() - .5) * 3.2, z = cz + (rnd() - .5) * 3.2; if (free(x, z)) pts.push([x, z, col]); } }
    const im = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(.09, 0), mat(0xffffff), pts.length), m4 = new THREE.Matrix4(), col = new THREE.Color();
    pts.forEach(([x, z, c], i) => { im.setMatrixAt(i, m4.makeTranslation(x, .1 + rnd() * .06, z)); im.setColorAt(i, col.set(c)); });
    scene.add(im);
  }

  /* ---------- decoration: fence, lamps, signpost, stand, flower beds, beach, sea life, sky ---------- */
  let cloudMat = null;
  // a white picket fence: posts every 2 m, two rails
  {
    const posts = [];
    for (let a = -FENCE; a <= FENCE + .01; a += 2) posts.push([a, -FENCE], [a, FENCE], [-FENCE, a], [FENCE, a]);
    const pm = new THREE.InstancedMesh(new THREE.BoxGeometry(.14, .85, .14), mat(0xf4f2ec), posts.length), m4 = new THREE.Matrix4();
    posts.forEach(([x, z], i) => { m4.makeTranslation(x, .425, z); pm.setMatrixAt(i, m4); });
    pm.castShadow = pm.receiveShadow = true; scene.add(pm);
    const railM = mat(0xf4f2ec);
    for (const y of [.34, .66]) [[0, -FENCE, FENCE * 2, .06], [0, FENCE, FENCE * 2, .06], [-FENCE, 0, .06, FENCE * 2], [FENCE, 0, .06, FENCE * 2]].forEach(([x, z, w, d]) => {
      const r = new THREE.Mesh(new THREE.BoxGeometry(w, .07, d), railM); r.position.set(x, y, z); r.castShadow = true; scene.add(r); });
  }
  // street lamps on the pavements; at night they switch on and throw a warm pool of light
  const lampHeadM = mat(0xfff1c2, { emissive: 0xffd88a, emissiveIntensity: .15 });
  const poolM = (() => { const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,214,140,.9)'); gr.addColorStop(.5, 'rgba(255,200,120,.35)'); gr.addColorStop(1, 'rgba(255,190,110,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    return new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }); })();
  // street lamps along every road. Hit one and it falls over (and goes dark); a while later it stands up again.
  const lamps = [], deadHeadM = mat(0x8d8a83);
  {
    const poleM = mat(0x2e333b), off = RW / 2 + WALK * .55, pts = [];
    const okSpot = (x, z, i) => Math.hypot(x - PLAZA.x, z - PLAZA.z) > PLAZA.r + 3 && !((x - BOWL.x0) * BOWL.d > -4 && (x - BOWL.x1) * BOWL.d < 3 && Math.abs(z - BOWL.z) < BOWL.w / 2 + 2) && ROADS.every((r, k) => k === i || segD(x, z, r) > RW / 2 + WALK + 2.5) && (i === -1 || RINGSEG.every(r => segD(x, z, r) > RW / 2 + WALK + 2.5))
          && SITES.every(st => Math.hypot(x - st.bay[0], z - st.bay[1]) > 6) && Math.abs(z - STRIP.z) > STRIP.w / 2 + 3 && !(Math.abs(x - JUMP.x) < 7 && Math.abs(z) < 6) && Math.hypot(x - LAP.x, z - LAP.z) > 6 && Math.hypot(x - LIGHT.x, z - LIGHT.z) > 10 && !(Math.abs(z - PITCH.z) < PITCH.h / 2 + 3 && Math.abs(x) < PITCH.w / 2 + 3);
    ROADS.forEach(([[ax, az], [bx, bz]], i) => { const L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L;
      let sd = 1;
      for (let t = 8; t < L - 4; t += 21) { sd = -sd; const x = ax + ux * t - uz * off * sd, z = az + uz * t + ux * off * sd;
        if (okSpot(x, z, i)) pts.push([x, z]); } });
    // along the circuit: on the straights only, one every 30 m, set back off the pavement so cutting a corner never meets a pole
    for (let i = 4, k = 0; i < CIRCUIT.n; i += 4) { const a = ringAt(i - 5), b = ringAt(i + 5), r = ringAt(i); if (Math.abs(a.tx * b.tz - a.tz * b.tx) > .12) continue;
      const sd = k % 2 ? 1 : -1, o = RW / 2 + WALK + 1.1, x = r.x - r.tz * o * sd, z = r.z + r.tx * o * sd;
      if (okSpot(x, z, -1) && Math.hypot(x - LAP.x, z - LAP.z) > 9) { pts.push([x, z]); k++; i += 8; } }
    pts.forEach(([x, z]) => {
      // the arm should reach out over the road: point it at the nearest road centre line
      let best = null, bd = 1e9; for (const [[ax, az], [bx, bz]] of SEGS) { const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))), qx = ax + t * dx, qz = az + t * dz, d = Math.hypot(x - qx, z - qz); if (d < bd) { bd = d; best = [qx - x, qz - z]; } }
      const yaw = Math.atan2(-best[1], best[0]);
      const g = new THREE.Group(), pole = new THREE.Mesh(new THREE.CylinderGeometry(.06, .09, 3.2, 8), poleM), arm = new THREE.Mesh(new THREE.BoxGeometry(.8, .06, .06), poleM), head = new THREE.Mesh(new THREE.BoxGeometry(.5, .1, .24), lampHeadM);
      arm.position.set(.36, 1.55, 0); head.position.set(.66, 1.48, 0); g.add(pole, arm, head); shadowy(g); head.castShadow = false; scene.add(g);   // pivot at the pole's middle, where the body's centre is
      const pool = new THREE.Mesh(new THREE.PlaneGeometry(5, 5), poolM); flat(pool, x + Math.cos(yaw) * .66, z - Math.sin(yaw) * .66, 0, .04); pool.renderOrder = 3;
      const b = new CANNON.Body({ mass: 0, material: propMat, shape: new CANNON.Cylinder(.1, .1, 3.2, 6) }); b.position.set(x, 1.6, z); b.quaternion.setFromEuler(0, yaw, 0); world.addBody(b);
      g.position.copy(b.position); g.quaternion.copy(b.quaternion);
      const L = { g, b, head, pool, home: [x, z, yaw], down: 0 }; b.lamp = L; lamps.push(L);
    });
  }
  // a signpost by the plaza pointing at the places
  {
    const sx = 9, sz = 9, g = new THREE.Group(), woodM = mat(0x5a4636);
    const post = new THREE.Mesh(new THREE.BoxGeometry(.12, 3.3, .12), woodM); post.position.y = 1.65; g.add(post);
    [['作品', -55, -50, 0x1f3f8f], ['唱片店', 55, -50, 0x8e3b4a], ['邮局', 55, 50, 0x2f5f4a], ['关于', -55, 50, 0x8a4630], ['跑道', 0, -117, 0x8e3b2a], ['球场', 0, 122, 0x2f6e3c], ['保龄球', -74, 30, 0x8a2a1a], ['灯塔', 122, -122, 0xa0182e]].forEach(([name, x, z, col], i) => {
      const arm = new THREE.Group(), board = new THREE.Mesh(new THREE.BoxGeometry(1.5, .34, .06), mat(col)), tip = new THREE.Mesh(new THREE.CylinderGeometry(.24, .24, .06, 3), mat(col));
      board.position.x = .82; tip.rotation.x = Math.PI / 2; tip.position.x = 1.6; arm.add(board, tip);
      [1, -1].forEach(sd => { const t = label(name, { size: 64, color: '#ffffff', w: 256, h: 80 }); t.scale.setScalar(.4); t.position.set(.78, 0, sd * .035); if (sd < 0) t.rotation.y = Math.PI; arm.add(t); });
      arm.position.y = 3.1 - i * .33; arm.rotation.y = Math.atan2(-(z - sz), x - sx); g.add(arm);
    });
    g.position.set(sx, 0, sz); shadowy(g); scene.add(g);
    const b = new CANNON.Body({ mass: 0, shape: new CANNON.Box(new CANNON.Vec3(.1, 1.65, .1)) }); b.position.set(sx, 1.65, sz); world.addBody(b);
  }
  /* ---------- the circuit's furniture: arrows on the tarmac, chevrons on the bends, warning signs, checkpoint gates ---------- */
  // and props all over the island that the car can knock flying: tyre walls, hay bales, barrels, barriers, benches, bins, pots, tables
  const props = [], circuitFx = {};
  const prop = (g, shape, mass, x, y, z, yaw = 0, sfx = 'crate', off) => {
    shadowy(g); const b = new CANNON.Body({ mass, material: propMat, linearDamping: .3, angularDamping: .35 });
    b.addShape(shape, off); b.position.set(x, y, z); b.quaternion.setFromEuler(0, yaw, 0); b.sfx = sfx; b.sleep(); link(g, b); b.home = [b.position.clone(), b.quaternion.clone()]; props.push(b); return b;
  };
  const canvasTex = (w, h, draw) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; draw(cv.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  const PK = {
    tyres: (() => { const m = mat(0x1d1f24), w = mat(C.white); return () => { const g = new THREE.Group();
      for (let k = 0; k < 3; k++) { const t = new THREE.Mesh(new THREE.CylinderGeometry(.42, .42, .24, 14), k === 1 ? w : m); t.position.y = -.26 + k * .26; g.add(t); }
      return [g, new CANNON.Cylinder(.42, .42, .78, 10), 6, .39, 'letter']; }; })(),
    hay: (() => { const m = mat(0xd9b04f), end = mat(0xc49a3a), band = mat(0x8a6a2a); return () => { const g = new THREE.Group(), b = new THREE.Mesh(new THREE.CylinderGeometry(.55, .55, 1.1, 14), [m, end, end]); b.rotation.z = Math.PI / 2; g.add(b);
      [-.28, .28].forEach(x => { const r = new THREE.Mesh(new THREE.CylinderGeometry(.565, .565, .05, 14), band); r.rotation.z = Math.PI / 2; r.position.x = x; g.add(r); });
      return [g, new CANNON.Box(new CANNON.Vec3(.55, .5, .5)), 8, .55, 'letter']; }; })(),
    barrel: (() => { const ms = [mat(C.klein), mat(0xc8102e), mat(0x2f7d4f)], w = mat(C.white); let n = 0; return () => { const g = new THREE.Group();
      g.add(new THREE.Mesh(new THREE.CylinderGeometry(.3, .3, .9, 12), ms[n++ % 3])); [-.22, .22].forEach(y => { const r = new THREE.Mesh(new THREE.CylinderGeometry(.31, .31, .07, 12), w); r.position.y = y; g.add(r); });
      return [g, new CANNON.Cylinder(.3, .3, .9, 8), 4, .45, 'crate']; }; })(),
    barrier: (() => { const tex = canvasTex(256, 48, (g, w, h) => { for (let i = -1; i < 12; i++) { g.fillStyle = i % 2 ? '#fdfcf7' : '#c8102e'; g.beginPath(); g.moveTo(i * 24, h); g.lineTo(i * 24 + 24, h); g.lineTo(i * 24 + 48, 0); g.lineTo(i * 24 + 24, 0); g.fill(); } });
      const bm = mat(0xffffff, { map: tex }), leg = mat(0x9aa0a8); return () => { const g = new THREE.Group(), b = new THREE.Mesh(new THREE.BoxGeometry(1.6, .32, .07), bm); b.position.y = .2; g.add(b);
        [-.62, .62].forEach(x => { const l = new THREE.Mesh(new THREE.BoxGeometry(.06, .9, .5), leg); l.position.set(x, -.05, 0); g.add(l); });
        return [g, new CANNON.Box(new CANNON.Vec3(.8, .48, .25)), 3, .5, 'cone']; }; })(),
    bench: (() => { const wood = mat(0xa0683c), iron = mat(0x2e333b); return () => { const g = new THREE.Group();
      const seat = new THREE.Mesh(new THREE.BoxGeometry(1.6, .07, .42), wood); seat.position.y = .05; const back = new THREE.Mesh(new THREE.BoxGeometry(1.6, .3, .06), wood); back.position.set(0, .3, -.2); g.add(seat, back);
      [-.7, .7].forEach(x => { const l = new THREE.Mesh(new THREE.BoxGeometry(.06, .44, .44), iron); l.position.set(x, -.17, 0); g.add(l); });
      return [g, new CANNON.Box(new CANNON.Vec3(.8, .3, .24)), 10, .4, 'crate']; }; })(),
    bin: (() => { const m = mat(0x2f6e3c), lid = mat(0x22262c); return () => { const g = new THREE.Group(), b = new THREE.Mesh(new THREE.CylinderGeometry(.26, .22, .72, 12), m), l = new THREE.Mesh(new THREE.CylinderGeometry(.28, .28, .06, 12), lid);
      l.position.y = .38; g.add(b, l); return [g, new CANNON.Cylinder(.27, .23, .78, 8), 2.5, .39, 'crate']; }; })(),
    pot: (() => { const m = mat(0xc26a3d), leaf = mat(0x4f8a3c), fl = [mat(0xe63946), mat(0xf4c430), mat(0xe76f9a)]; let n = 0; return () => { const g = new THREE.Group(), p = new THREE.Mesh(new THREE.CylinderGeometry(.36, .26, .55, 10), m); p.position.y = -.2;
      const bush = new THREE.Mesh(new THREE.IcosahedronGeometry(.4, 0), leaf); bush.position.y = .25; g.add(p, bush);
      for (let k = 0; k < 4; k++) { const f = new THREE.Mesh(new THREE.IcosahedronGeometry(.09, 0), fl[(n + k) % 3]); const a = k * 1.6 + n; f.position.set(Math.cos(a) * .3, .4, Math.sin(a) * .3); g.add(f); } n++;
      return [g, new CANNON.Cylinder(.36, .3, .95, 8), 5, .48, 'letter']; }; })(),
    hydrant: (() => { const m = mat(0xc8102e), cap = mat(0xd9d4c8); return () => { const g = new THREE.Group(), b = new THREE.Mesh(new THREE.CylinderGeometry(.16, .19, .6, 10), m), t = new THREE.Mesh(new THREE.SphereGeometry(.17, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), cap), s = new THREE.Mesh(new THREE.CylinderGeometry(.07, .07, .46, 8), m);
      t.position.y = .3; s.rotation.z = Math.PI / 2; s.position.y = .08; g.add(b, t, s); return [g, new CANNON.Cylinder(.2, .2, .76, 8), 6, .38, 'hit']; }; })(),
    table: (() => { const wood = mat(0xb8834f); return () => { const g = new THREE.Group(), top = new THREE.Mesh(new THREE.BoxGeometry(1.7, .07, .8), wood); top.position.y = .33; g.add(top);
      [-.62, .62].forEach(z => { const s = new THREE.Mesh(new THREE.BoxGeometry(1.7, .06, .3), wood); s.position.set(0, -.02, z); g.add(s); });
      [-.7, .7].forEach(x => { const l = new THREE.Mesh(new THREE.BoxGeometry(.08, .7, 1.5), wood); l.position.set(x, -.02, 0); g.add(l); });
      return [g, new CANNON.Box(new CANNON.Vec3(.85, .38, .75)), 12, .38, 'crate']; }; })(),
    mailbox: (() => { const m = mat(0x2f7d4f), post = mat(0x2e333b); return () => { const g = new THREE.Group(), b = new THREE.Mesh(new THREE.BoxGeometry(.5, .6, .45), m), p = new THREE.Mesh(new THREE.BoxGeometry(.12, .7, .12), post);
      b.position.y = .3; p.position.y = -.35; g.add(b, p); return [g, new CANNON.Box(new CANNON.Vec3(.25, .65, .23)), 4, .65, 'crate']; }; })()
  };
  const put = (kind, x, z, yaw = 0) => { const [g, shape, mass, y, sfx] = PK[kind](); return prop(g, shape, mass, x, y, z, yaw, sfx); };
  const lampNear = (x, z, r) => lamps.some(L => Math.hypot(x - L.home[0], z - L.home[1]) < r);
  const holoNear = (x, z, r) => holos.some(h => Math.hypot(x - h.px, z - h.pz) < r);
  const spot = (x, z, m = 0) => free(x, z, m) && !lampNear(x, z, 1.8) && !holoNear(x, z, 3.5);
  {
    // arrows painted on the tarmac every 25 m, pointing the race direction
    const arrowTex = canvasTex(64, 128, (g, w, h) => { g.fillStyle = 'rgba(255,255,255,.92)'; g.beginPath(); g.moveTo(32, 4); g.lineTo(60, 46); g.lineTo(42, 46); g.lineTo(42, 124); g.lineTo(22, 124); g.lineTo(22, 46); g.lineTo(4, 46); g.closePath(); g.fill(); });
    const arrowM = new THREE.MeshBasicMaterial({ map: arrowTex, transparent: true, depthWrite: false });
    const nearJunction = (x, z) => ROADS.some(r => segD(x, z, r) < RW / 2 + 3) || Math.hypot(x - LAP.x, z - LAP.z) < 6;
    for (let i = 3; i < CIRCUIT.n; i += 10) { const r = ringAt(i); if (nearJunction(r.x, r.z)) continue;
      const a = flat(new THREE.Mesh(new THREE.PlaneGeometry(.9, 1.8), arrowM), r.x, r.z, Math.atan2(-r.tx, -r.tz), .021); a.renderOrder = 1; }
    // bends: red chevron boards round the outside, facing the traffic; tyre walls on the tight ones, hay bales on the rest
    const chevTex = dir => canvasTex(128, 96, (g, w, h) => { g.fillStyle = '#c8102e'; g.fillRect(0, 0, w, h); g.strokeStyle = '#fdfcf7'; g.lineWidth = 15; g.lineJoin = 'miter';
      for (const o of [-22, 18]) { g.beginPath(); g.moveTo(w / 2 + o * dir - 14 * dir, 16); g.lineTo(w / 2 + o * dir + 16 * dir, h / 2); g.lineTo(w / 2 + o * dir - 14 * dir, h - 16); g.stroke(); } });
    const chevM = { 1: mat(0xffffff, { map: chevTex(1) }), [-1]: mat(0xffffff, { map: chevTex(-1) }) }, backM = mat(0x8d9299), postM = mat(0x8d9299);
    const sign = (front, x, z, yaw, w = .9, h = .66) => { const g = new THREE.Group(), p = new THREE.Mesh(new THREE.BoxGeometry(.07, 1.3, .07), postM); p.position.y = -.25; g.add(p);
      const board = new THREE.Mesh(new THREE.BoxGeometry(w, h, .05), [backM, backM, backM, backM, front, backM]); board.position.set(0, .55, .05); g.add(board);
      return prop(g, new CANNON.Box(new CANNON.Vec3(w / 2, .9, .1)), 3, x, .9, z, yaw, 'cone'); };
    const turnAt = i => { const a = ringAt(i - 3), b = ringAt(i + 3), r = ringAt(i); return Math.atan2(a.tx * b.tz - a.tz * b.tx, a.tx * b.tx + a.tz * b.tz) ; };
    for (let i = 0; i < CIRCUIT.n; i++) {
      const turn = turnAt(i), r = ringAt(i); if (Math.abs(turn) < .32) continue;
      const out = -Math.sign(turn), nx = -r.tz * out, nz = r.tx * out, yaw = Math.atan2(-r.tx, -r.tz);
      if (i % 3 === 0) { const x = r.x + nx * 4.3, z = r.z + nz * 4.3; if (spot(x, z, -1)) sign(chevM[Math.sign(turn)], x, z, yaw); }
      if (i % 2 === 0) { const x = r.x + nx * 5.8, z = r.z + nz * 5.8; if (spot(x, z, -1)) put(Math.abs(turn) > .7 ? 'tyres' : 'hay', x, z, Math.atan2(-r.tz, r.tx)); }
    }
    // the hairpin gets a striped barrier round its far end
    for (let a = -1.2; a <= 1.21; a += .4) { const x = 126 + Math.cos(a) * 12.5, z = 38 + Math.sin(a) * 12.5; if (Math.abs(x) < HALF - 1.5) put('barrier', x, z, -a + Math.PI / 2); }
    // yellow warning signs before the twisty sections
    const warnTex = text => canvasTex(160, 160, (g, w, h) => { g.translate(w / 2, h / 2); g.rotate(Math.PI / 4); g.fillStyle = '#f4c430'; g.fillRect(-52, -52, 104, 104); g.lineWidth = 6; g.strokeStyle = '#0b1f3a'; g.strokeRect(-46, -46, 92, 92);
      g.rotate(-Math.PI / 4); g.fillStyle = '#0b1f3a'; g.font = `${text.length > 2 ? 30 : 40}px "Ma Shan Zheng", serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 0, 3); });
    [['S 弯', -14, 95], ['掉头弯', 95, 76], ['S 弯', 95, -12], ['连续弯道', 76, -95], ['连续弯道', -93, -80], ['S 弯', -95, 14]].forEach(([text, x0, z0]) => {
      const r = ringAt(ringNear(x0, z0)), x = r.x - r.tz * 4.3, z = r.z + r.tx * 4.3;
      const m = new THREE.MeshStandardMaterial({ map: warnTex(text), transparent: true, alphaTest: .5, roughness: .6 });
      const g = new THREE.Group(), p = new THREE.Mesh(new THREE.BoxGeometry(.07, 1.5, .07), postM); p.position.y = -.2; g.add(p);
      const board = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.15), m); board.position.set(0, .75, .05); g.add(board);
      prop(g, new CANNON.Box(new CANNON.Vec3(.5, .95, .1)), 3, x, .95, z, Math.atan2(-r.tx, -r.tz), 'cone');
    });
    // checkpoint gates: a striped pole each side and the number on a flag; the next one lights up during a race
    const gateM = mat(C.white), flagMs = [];
    CPS.forEach((ci, k) => { const r = ringAt(ci), th = Math.atan2(-r.tz, r.tx);
      const fm = mat(C.gold, { emissive: C.gold, emissiveIntensity: 0 }); flagMs.push(fm);
      [-1, 1].forEach(sd => { const g = new THREE.Group(), p = new THREE.Mesh(new THREE.CylinderGeometry(.06, .06, 3.2, 8), gateM); p.position.y = 1.6; g.add(p);
        const f = new THREE.Mesh(new THREE.BoxGeometry(.04, .55, .8), fm); f.position.set(0, 2.85, -sd * .42); g.add(f);
        [1, -1].forEach(s2 => { const t = label(String(k + 1), { size: 80, color: '#0b1f3a', font: '"Permanent Marker", sans-serif', w: 100, h: 100 }); t.scale.setScalar(.45); t.rotation.y = s2 * Math.PI / 2; t.position.set(s2 * .03, 2.85, -sd * .42); g.add(t); });
        g.position.set(r.x - r.tz * sd * 4.4, 0, r.z + r.tx * sd * 4.4); g.rotation.y = th; shadowy(g); scene.add(g); });
    });
    circuitFx.flags = flagMs;
    // the beacon: a tall column of light over the next checkpoint, with an arrow bobbing above it
    const beacon = new THREE.Group(), col = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 22, 20, 1, true), new THREE.MeshBasicMaterial({ color: C.gold, transparent: true, opacity: .22, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    col.position.y = 11; const arr = new THREE.Mesh(new THREE.ConeGeometry(.9, 1.6, 4), mat(C.gold, { emissive: C.gold, emissiveIntensity: .6 })); arr.rotation.x = Math.PI; arr.position.y = 6;
    beacon.add(col, arr); beacon.visible = false; scene.add(beacon); circuitFx.beacon = beacon; circuitFx.arrow = arr;
  }
  {
    // benches, bins and hydrants along the avenues; pots by the doors and round the plaza; tables, barrels and bales out on the lawns
    ROADS.slice(0, 4).forEach(([[ax, az], [bx, bz]], ri) => { const L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L;
      for (let t = 12, k = 0; t < L - 8; t += 9, k++) { const sd = k % 2 ? 1 : -1, o = RW / 2 + WALK + .7, x = ax + ux * t - uz * o * sd, z = az + uz * t + ux * o * sd;
        if (!spot(x, z, -.6)) continue; const face = Math.atan2(uz * sd, -ux * sd);
        const kind = ['bench', 'bin', 'hydrant', 'bench', 'pot'][(k + ri) % 5]; put(kind, x, z, kind === 'bench' ? face : 0); } });
    for (let a = 0; a < 8; a++) { const t = a / 8 * Math.PI * 2 + .2, x = PLAZA.x + Math.cos(t) * (PLAZA.r + 2.4), z = PLAZA.z + Math.sin(t) * (PLAZA.r + 2.4); if (spot(x, z, -2)) put(a % 2 ? 'bench' : 'pot', x, z, -t - Math.PI / 2); }
    SITES.forEach(st => { const [fx, fz] = st.f; [-1, 1].forEach(sd => { const x = st.bay[0] + fz * sd * 3.6 + fx * 2, z = st.bay[1] - fx * sd * 3.6 + fz * 2; if (!holoNear(x, z, 2.5)) put('pot', x, z); }); });
    { const st = SITES.find(s => s.id === 'contact'); [-1, 0, 1].forEach(k => { const x = st.bay[0] + 5.2, z = st.bay[1] + k * 1.1; if (!holoNear(x, z, 2.5)) put('mailbox', x, z, Math.PI / 2); }); }
    for (let k = 0; k < 10; k++) { const a = k / 10 * Math.PI * 2, x = PAD.x + Math.cos(a) * (PAD.r + 3), z = PAD.z + Math.sin(a) * (PAD.r + 3); if (Math.cos(a) < -.8) continue; /* keep the way into the pool table clear */ if (spot(x, z, -1)) put('barrel', x, z); }
    let tables = 0, groups = 0, bales = 0;
    for (let tries = 0; tries < 900 && (tables < 14 || groups < 22 || bales < 10); tries++) {
      const x = (rnd() * 2 - 1) * (HALF - 8), z = (rnd() * 2 - 1) * (HALF - 8); if (!spot(x, z, 3)) continue;
      if (tables < 14 && tries % 3 === 0) { put('table', x, z, rnd() * 3); tables++; }
      else if (groups < 22 && tries % 3 === 1) { put('barrel', x, z); put('barrel', x + .7, z + .1); put('barrel', x + .35, z + .65); groups++; }
      else if (bales < 10) { const y = rnd() * 3; put('hay', x, z, y); put('hay', x + Math.cos(y) * 1.3, z - Math.sin(y) * 1.3, y); bales++; }
    }
  }
  // a stand beside the pitch: solid concrete steps (no overlapping faces, so nothing flickers) with coloured seats on top
  {
    const g = new THREE.Group(), seatCols = [C.klein, C.coral, C.klein], concrete = mat(0xd3d0c8);
    seatCols.forEach((c, r) => {
      const h = (r + 1) * .42, step = new THREE.Mesh(new THREE.BoxGeometry(16, h, .796), concrete); step.position.set(0, h / 2, r * .8); g.add(step);
      const seat = new THREE.Mesh(new THREE.BoxGeometry(15.6, .07, .5), mat(c)); seat.position.set(0, h + .04, r * .8 - .1); g.add(seat);
    });
    g.position.set(PITCH.x, 0, PITCH.z + PITCH.h / 2 + 1.4); shadowy(g); scene.add(g);
    const b = new CANNON.Body({ mass: 0, shape: new CANNON.Box(new CANNON.Vec3(8, .7, 1.2)) }); b.position.set(PITCH.x, .7, PITCH.z + PITCH.h / 2 + 2.2); world.addBody(b);
  }
  // flower beds beside each door and around the plaza (no physics)
  {
    const beds = [];
    SITES.forEach(st => { const [w, dd] = st.size, c = Math.cos(st.yaw), sn = Math.sin(st.yaw);
      [-1, 1].forEach(sd => { const lx = sd * (w / 2 - .7), lz = dd / 2 + .55, x = st.b[0] + lx * c + lz * sn, z = st.b[1] - lx * sn + lz * c;
        if (holos.every(h => Math.hypot(x - h.px, z - h.pz) > 2.4)) beds.push([x, z, st.yaw]); }); });
    for (let a = 0; a < 8; a++) { const t = (a + .5) / 8 * Math.PI * 2; if (Math.abs(Math.cos(t)) > .92 || Math.abs(Math.sin(t)) > .92) continue; beds.push([PLAZA.x + Math.cos(t) * (PLAZA.r + .9), PLAZA.z + Math.sin(t) * (PLAZA.r + .9), -t]); }
    const soil = mat(0x6b4f3a), edge = mat(0xc9c4b9), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(1, 1, 1), col = new THREE.Color(), up = new THREE.Vector3(0, 1, 0);
    const fl = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(.1, 0), mat(0xffffff), beds.length * 14), lv = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(.16, 0).scale(1, .6, 1), mat(0x4f8a3c), beds.length * 6);
    const fcols = [0xe63946, 0xfdfcf7, 0xf4c430, 0xe76f9a, 0x9b5de5]; let fi = 0, li = 0;
    beds.forEach(([x, z, yaw]) => {
      const box = new THREE.Mesh(new THREE.BoxGeometry(1.5, .16, .7), edge); box.position.set(x, .08, z); box.rotation.y = yaw; box.receiveShadow = true; scene.add(box);
      const top = new THREE.Mesh(new THREE.BoxGeometry(1.36, .02, .56), soil); top.position.set(x, .17, z); top.rotation.y = yaw; scene.add(top);
      q.setFromAxisAngle(up, yaw); const c = Math.cos(yaw), sn = Math.sin(yaw);
      for (let k = 0; k < 6; k++) { const lx = (rnd() - .5) * 1.2, lz = (rnd() - .5) * .4; lv.setMatrixAt(li++, m4.compose(v.set(x + lx * c + lz * sn, .24, z - lx * sn + lz * c), q, sc)); }
      for (let k = 0; k < 14; k++) { const lx = (rnd() - .5) * 1.2, lz = (rnd() - .5) * .4; fl.setMatrixAt(fi, m4.compose(v.set(x + lx * c + lz * sn, .3 + rnd() * .06, z - lx * sn + lz * c), q, sc)); fl.setColorAt(fi++, col.set(fcols[Math.floor(rnd() * fcols.length)])); }
    });
    [fl, lv].forEach(o => { o.castShadow = true; scene.add(o); });
  }
  // the beach: umbrellas and towels on the sand outside the fence
  {
    const towelCols = [C.coral, C.klein, C.gold, C.white];
    [[-98, -1], [-28, -1], [17, -1], [90, -1], [-62, 1], [42, 1], [-98, 1], [-1, -84], [1, 25], [-1, 90], [1, -42], [-1, 28], [1, 98]].forEach(([u, sd], i) => {
      const onX = i < 7, d = (HALF + 2) * sd, x = onX ? u : d, z = onX ? d : u, g = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(.04, .04, 1.6, 5), mat(C.white)); pole.position.y = .8;
      const top = new THREE.Mesh(new THREE.ConeGeometry(1, .45, 8), mat(towelCols[i % 3])); top.position.y = 1.65;
      g.add(pole, top); g.position.set(x, 0, z); g.rotation.z = (i % 2 ? .12 : -.12); shadowy(g); scene.add(g);
      const towel = new THREE.Mesh(new THREE.PlaneGeometry(.7, 1.5), new THREE.MeshStandardMaterial({ color: towelCols[(i + 1) % 4], roughness: 1 }));
      flat(towel, x + (onX ? .9 : 0), z + (onX ? 0 : .9), i * .7, .03);
    });
  }
  // buoys bobbing around the island, and a sailboat going round
  {
    const buoyM = mat(C.coral), bandM = mat(C.white), buoys = [];
    for (let a = -EDGE; a <= EDGE; a += 30) [[a, -EDGE - 5], [a, EDGE + 5], [-EDGE - 5, a], [EDGE + 5, a]].forEach(([x, z]) => {
      const g = new THREE.Group(), b = new THREE.Mesh(new THREE.CylinderGeometry(.22, .34, .7, 8), buoyM), band = new THREE.Mesh(new THREE.CylinderGeometry(.25, .27, .14, 8), bandM);
      b.position.y = .2; band.position.y = .25; g.add(b, band); g.position.set(x, -.32, z); scene.add(g); buoys.push([g, rnd() * 6]); });
    const boat = new THREE.Group(), hull = new THREE.Mesh(new THREE.BoxGeometry(.9, .4, 2.4), mat(C.white)), mast = new THREE.Mesh(new THREE.CylinderGeometry(.04, .04, 2.4, 5), mat(C.ink));
    const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.lineTo(0, 2); sh.lineTo(1.3, 0); sh.closePath();
    const sail = new THREE.Mesh(new THREE.ShapeGeometry(sh), new THREE.MeshStandardMaterial({ color: C.coral, side: THREE.DoubleSide, roughness: .8 }));
    hull.position.y = .1; mast.position.y = 1.4; sail.rotation.y = Math.PI / 2; sail.position.set(0, .45, .05); boat.add(hull, mast, sail); shadowy(boat); scene.add(boat);
    let ba = 1.2;
    anims.push((dt, t) => {
      for (const [g, ph] of buoys) { g.position.y = -.32 + Math.sin(t * 1.6 + ph) * .06; g.rotation.z = Math.sin(t * 1.3 + ph) * .1; }
      ba += dt * .025; const R = EDGE + 12; boat.position.set(Math.cos(ba) * R, -.3 + Math.sin(t * 1.4) * .05, Math.sin(ba) * R); boat.rotation.y = -ba; boat.rotation.z = Math.sin(t * 1.1) * .05;
      seaTex.offset.x = t * .004; seaTex.offset.y = t * .0025;
    });
  }
  // clouds drifting over, and a hot-air balloon
  {
    const cloudM = mat(0xffffff, { emissive: 0xffffff, emissiveIntensity: .25 }), clouds = []; cloudMat = cloudM;
    for (let i = 0; i < 24; i++) {
      const g = new THREE.Group(), n = 3 + Math.floor(rnd() * 3);
      for (let k = 0; k < n; k++) { const b = new THREE.Mesh(new THREE.IcosahedronGeometry(1 + rnd() * 1.1, 0), cloudM); b.position.set((k - n / 2) * 1.3, rnd() * .5, (rnd() - .5) * 1.4); b.scale.y = .62; g.add(b); }
      g.position.set((rnd() * 2 - 1) * 175, 15 + rnd() * 5, (rnd() * 2 - 1) * 165); scene.add(g); clouds.push(g);   // no shadows: hard-edged blobs on the lawn looked wrong
    }
    const balloon = new THREE.Group();
    const bTex = (() => { const cv = document.createElement('canvas'); cv.width = 256; cv.height = 8; const g = cv.getContext('2d');
      for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#fdfcf7' : '#ff6b6b'; g.fillRect(i * 32, 0, 32, 8); } const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t; })();
    const env = new THREE.Mesh(new THREE.SphereGeometry(2, 16, 12), new THREE.MeshStandardMaterial({ map: bTex, roughness: .7, flatShading: true })); env.scale.y = 1.15;
    const basket = new THREE.Mesh(new THREE.BoxGeometry(.8, .6, .8), mat(0x8a6a4f)); basket.position.y = -3.3;
    const ropeM = mat(C.ink); [[-.35, -.35], [.35, -.35], [-.35, .35], [.35, .35]].forEach(([x, z]) => { const r = new THREE.Mesh(new THREE.CylinderGeometry(.02, .02, 1.3, 3), ropeM); r.position.set(x, -2.4, z); balloon.add(r); });
    balloon.add(env, basket); balloon.position.set(-48, 13, -66); shadowy(balloon); scene.add(balloon);
    anims.push((dt, t) => {
      for (const c of clouds) { c.position.x += dt * .7; if (c.position.x > 180) c.position.x = -180; }
      balloon.position.y = 13 + Math.sin(t * .5) * .8; balloon.rotation.y = t * .08;
    });
  }

  /* ---------- dust puffs and skid marks ---------- */
  const puffGeo = new THREE.IcosahedronGeometry(.18, 0), puffs = [];
  const puff = (p, s = 1) => {
    let o = puffs.find(q => q.life <= 0);
    if (!o) { if (puffs.length > 120) return; o = { m: new THREE.Mesh(puffGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .7, depthWrite: false })), life: 0 }; scene.add(o.m); puffs.push(o); }
    o.m.position.set(p.x + (Math.random() - .5) * .2, p.y + .05, p.z + (Math.random() - .5) * .2);
    o.v = new THREE.Vector3((Math.random() - .5) * .6, .6 + Math.random() * .6, (Math.random() - .5) * .6); o.life = o.max = .6 + Math.random() * .4; o.s = s; o.m.visible = true;
  };
  const SKID = 400, skidGeo = new THREE.PlaneGeometry(.22, .5); skidGeo.rotateX(-Math.PI / 2);
  const skids = new THREE.InstancedMesh(skidGeo, new THREE.MeshBasicMaterial({ color: 0x2d4a40, transparent: true, opacity: .22, depthWrite: false }), SKID);
  skids.count = 0; scene.add(skids); let skidI = 0;
  const skidAt = (p, yaw) => { const m = new THREE.Matrix4().compose(new THREE.Vector3(p.x, .022, p.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(1, 1, 1));
    skids.setMatrixAt(skidI, m); skidI = (skidI + 1) % SKID; skids.count = Math.min(skids.count + 1, SKID); skids.instanceMatrix.needsUpdate = true; };

  /* ---------- easter eggs: ten of them, each found a different way ---------- */
  const vinyl = new THREE.Group();
  {
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(.95, .95, .05, 40), mat(0x15171c, { flatShading: false, roughness: .35 }));
    const groove = new THREE.Mesh(new THREE.TorusGeometry(.62, .012, 4, 48), mat(0x2b2f38)); groove.rotation.x = Math.PI / 2; groove.position.y = .03;
    const groove2 = groove.clone(); groove2.scale.setScalar(.78);
    const lbl = new THREE.Mesh(new THREE.CylinderGeometry(.32, .32, .06, 32), mat(C.coral, { flatShading: false }));
    vinyl.add(disc, groove, groove2, lbl); vinyl.position.set(VINYL.x, .12, VINYL.z); vinyl.rotation.z = .12; shadowy(vinyl); scene.add(vinyl);
  }
  const EGGS = {   // id: [name, hint shown on the map until it is found]
    vinyl: ['藏起来的唱片', '岛的某个角落'], hat: ['帽子戏法', '点球连进 3 个'], back: ['倒着跑完 100 米', '跑道，换个方向想'],
    strike: ['全中', '保龄球馆'], chip: ['通电', '电路板，连续解开 3 道题'], pool: ['清台', '台球桌，6 个球全部进袋'],
    jump: ['飞人', `飞跃台，按住加速跳过 ${JUMP.egg} 米`], night: ['守夜人', '天黑以后去灯塔'], lamps: ['路灯杀手', '撞倒 10 盏路灯'], tour: ['环岛打卡', '每个地点都去一次']
  }, EGG_N = Object.keys(EGGS).length;
  const found = new Set((() => { try { return JSON.parse(localStorage.getItem('njr-game-eggs') || '[]'); } catch (e) { return []; } })().filter(id => id in EGGS));
  const findEgg = (id, extra = '') => {
    const fresh = !found.has(id);
    if (fresh) { found.add(id); localStorage.setItem('njr-game-eggs', JSON.stringify([...found])); }
    sfx(fresh ? 'egg' : 'chime'); say(`${fresh ? '发现彩蛋：' : ''}${EGGS[id][0]}<small>${extra}${extra ? ' · ' : ''}彩蛋 ${found.size} / ${EGG_N}</small>`, 3800);
  };
  // confetti: small flat squares thrown up, tumbling down
  const confGeo = new THREE.PlaneGeometry(.16, .1), confs = [];
  const confetti = (p, cols, n = 70) => {
    for (let i = 0; i < n; i++) {
      let o = confs.find(q => q.life <= 0);
      if (!o) { if (confs.length > 220) break; o = { m: new THREE.Mesh(confGeo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), life: 0 }; scene.add(o.m); confs.push(o); }
      o.m.material.color.set(cols[i % cols.length]); o.m.position.set(p.x, p.y + .6, p.z); o.m.visible = true;
      const a = Math.random() * Math.PI * 2, sp = 2 + Math.random() * 4;
      o.v = new THREE.Vector3(Math.cos(a) * sp, 6 + Math.random() * 5, Math.sin(a) * sp);
      o.w = new THREE.Vector3(Math.random() * 9, Math.random() * 9, Math.random() * 9); o.life = 2.2 + Math.random();
    }
  };
  const jayKeys = ['a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6'].filter(k => hooks.albums && hooks.albums[k]);
  let vinylCool = 0;
  // paints: the default, and Barça colours unlocked by a hat-trick
  const blaugrana = (() => { const cv = document.createElement('canvas'); cv.width = 8; cv.height = 160; const g = cv.getContext('2d');
    for (let i = 0; i < 5; i++) { g.fillStyle = i % 2 ? '#a50044' : '#004d98'; g.fillRect(0, i * 32, 8, 32); }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, 1 / 1.2); t.offset.y = .2 / 1.2; return t; })();
  const PAINTS = { base: { body: C.klein, stripe: C.red, wing: C.coral, w: 1, map: null }, barca: { body: 0xffffff, stripe: 0xedbb00, wing: 0x004d98, w: .3, map: blaugrana } };
  let paint = localStorage.getItem('njr-game-paint') || 'base';
  const applyPaint = k => { const P = PAINTS[k] || PAINTS.base, U = car.userData.paint; paint = k; localStorage.setItem('njr-game-paint', k);
    U.bodyM.color.set(P.body); U.bodyM.map = P.map; U.bodyM.needsUpdate = true; U.stripeM.color.set(P.stripe); U.wingM.color.set(P.wing); U.stripe.scale.x = P.w; };
  applyPaint(found.has('hat') ? paint : 'base');
  const paintBtn = root.querySelector('.g-paint'); paintBtn.hidden = !found.has('hat');
  const togglePaint = () => { if (found.has('hat')) { sfx('chime'); applyPaint(paint === 'barca' ? 'base' : 'barca'); say(paint === 'barca' ? '巴萨涂装' : '原厂涂装', 1000); } else say('还没解锁新涂装<small>提示：去球场</small>', 1600); };
  paintBtn.addEventListener('click', togglePaint);

  /* ---------- HUD ---------- */
  const $ = s => root.querySelector(s);
  const toast = $('.g-toast'), prompt = $('.g-prompt'), timerEl = $('.g-timer');
  let toastT = 0;
  const say = (html, ms = 2200) => { toast.innerHTML = html; toast.classList.add('on'); toastT = ms / 1000; };

  /* ---------- headlights: off by default, L or the 车灯 button; tail lamps flare when braking ---------- */
  let lightsOn = false, lampK = 0, autoNight = false;
  const setLights = on => { sfx('click'); lightsOn = on; root.querySelector('.g-light').classList.toggle('on', on); say(on ? '开灯' : '关灯', 900); };
  root.querySelector('.g-light').classList.toggle('on', lightsOn);

  /* ---------- input ---------- */
  const keys = new Set();
  const onKey = e => {
    const k = e.key.toLowerCase(), down = e.type === 'keydown';
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
    if (down) keys.add(k); else keys.delete(k);
    if (down && k === 'm') { setMap(!mapOpen); return; }
    if (down && k === 'escape' && mapOpen) { setMap(false); return; }
    if (pk.on) { if (down && (k === ' ' || k === 'enter') && !e.repeat) pkShoot(); if (down && k === 'escape') endPK(); return; }
    if (mapOpen) { keys.clear(); return; }
    if (overboard) { keys.clear(); return; }
    if (down && k === 'l') setLights(!lightsOn);
    if (down && k === 'p') togglePaint();
    if (down && k === 'r') { reset(); sfx('pop'); }
    if (down && k === 'h' && !e.repeat) sfx('horn');
    if (down && k === 'enter' && activePad) activate(activePad);
  };
  addEventListener('keydown', onKey); addEventListener('keyup', onKey);
  const touch = { x: 0, y: 0, brake: false, boost: false };
  const stick = $('.g-stick'), knob = $('.g-knob');
  let stickId = null, sc = { x: 0, y: 0 };
  const stickMove = e => {
    for (const t of e.changedTouches) if (t.identifier === stickId) {
      let dx = t.clientX - sc.x, dy = t.clientY - sc.y; const l = Math.hypot(dx, dy), R = 46;
      if (l > R) { dx *= R / l; dy *= R / l; }
      knob.style.transform = `translate(${dx}px,${dy}px)`; touch.x = dx / R; touch.y = dy / R;
    }
  };
  const stickEnd = e => { for (const t of e.changedTouches) if (t.identifier === stickId) { stickId = null; touch.x = touch.y = 0; knob.style.transform = ''; } };
  stick.addEventListener('touchstart', e => { e.preventDefault(); const t = e.changedTouches[0], r = stick.getBoundingClientRect(); stickId = t.identifier; sc = { x: r.left + r.width / 2, y: r.top + r.height / 2 }; stickMove(e); }, { passive: false });
  stick.addEventListener('touchmove', e => { e.preventDefault(); stickMove(e); }, { passive: false });
  stick.addEventListener('touchend', stickEnd); stick.addEventListener('touchcancel', stickEnd);
  const hold = (sel, key) => { const el = $(sel); const on = v => e => { e.preventDefault(); touch[key] = v; el.classList.toggle('on', v); };
    el.addEventListener('touchstart', on(true), { passive: false }); el.addEventListener('touchend', on(false)); el.addEventListener('touchcancel', on(false)); };
  hold('.g-brake', 'brake'); hold('.g-boost', 'boost');
  $('.g-reset').addEventListener('click', () => { reset(); sfx('pop'); });
  $('.g-light').addEventListener('click', () => setLights(!lightsOn));
  $('.g-horn').addEventListener('pointerdown', e => { e.preventDefault(); if (audio && audio.ctx.state === 'suspended') audio.ctx.resume().then(() => sfx('horn')); else sfx('horn'); });
  prompt.addEventListener('click', () => activePad && activate(activePad));
  let zoom = 1;
  const onWheel = e => { e.preventDefault(); zoom = THREE.MathUtils.clamp(zoom * (1 + e.deltaY * .001), .6, 1.7); };
  canvas.addEventListener('wheel', onWheel, { passive: false });

  /* ---------- sound: everything is synthesised with Web Audio, no files ----------
     engine (two detuned oscillators + road noise), a tyre squeal loop, and one-shot effects */
  const VOL = .3;   // master volume: the engine is company, not the point
  let audio = null, muted = localStorage.getItem('njr-game-mute') === '1';
  const muteBtn = $('.g-mute');
  const setMute = m => { muted = m; localStorage.setItem('njr-game-mute', m ? '1' : '0'); muteBtn.textContent = m ? '声音：关' : '声音：开'; muteBtn.setAttribute('aria-pressed', !m); if (audio) audio.out.gain.setTargetAtTime(m ? 0 : VOL, audio.ctx.currentTime, .05); };
  try {
    const ctx = new AudioContext(), out = ctx.createGain(), comp = ctx.createDynamicsCompressor(), lp = ctx.createBiquadFilter(), g = ctx.createGain();
    comp.threshold.value = -14; comp.ratio.value = 4;
    lp.type = 'lowpass'; lp.frequency.value = 600; g.gain.value = .06; out.gain.value = muted ? 0 : VOL;
    const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(); o1.type = 'sawtooth'; o2.type = 'triangle'; o1.frequency.value = 48; o2.frequency.value = 24.5;
    o1.connect(lp); o2.connect(lp); lp.connect(g); g.connect(out); out.connect(comp); comp.connect(ctx.destination); o1.start(); o2.start();
    const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), nd = nb.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    const loopNoise = (type, f, q) => { const src = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), gg = ctx.createGain();
      src.buffer = nb; src.loop = true; fl.type = type; fl.frequency.value = f; fl.Q.value = q; gg.gain.value = 0;
      src.connect(fl); fl.connect(gg); gg.connect(out); src.start(0, Math.random() * 2); return { f: fl, g: gg }; };
    audio = { ctx, o1, o2, lp, g, out, nb, road: loopNoise('lowpass', 300, .7), skid: loopNoise('bandpass', 1700, 5), last: {} };
    ctx.resume();
  } catch (e) { audio = null; }
  // browsers may start the context suspended; wake it on the next key or tap, and pause it while the tab is hidden
  const wake = () => { if (audio && audio.ctx.state === 'suspended' && !document.hidden) audio.ctx.resume(); };
  const onVis = () => { if (!audio) return; if (document.hidden) audio.ctx.suspend(); else audio.ctx.resume(); };
  addEventListener('keydown', wake); root.addEventListener('pointerdown', wake); document.addEventListener('visibilitychange', onVis);

  function sfx(name, k = 1) {
    if (!audio || muted || audio.ctx.state !== 'running') return;
    const { ctx, out, nb, last } = audio, t = ctx.currentTime + .005;
    if (t - (last[name] || 0) < .05) return; last[name] = t;   // the same sound at most every 50 ms
    const env = (gn, a, peak, d, t0 = t) => { gn.gain.setValueAtTime(.0001, t0); gn.gain.exponentialRampToValueAtTime(Math.max(peak, .0002), t0 + a); gn.gain.exponentialRampToValueAtTime(.0001, t0 + a + d); };
    const tone = (type, f0, f1, dur, peak, t0 = t, dest = out) => { const o = ctx.createOscillator(), gn = ctx.createGain(); o.type = type;
      o.frequency.setValueAtTime(f0, t0); if (f1) o.frequency.exponentialRampToValueAtTime(f1, t0 + dur); env(gn, .004, peak, dur, t0);
      o.connect(gn); gn.connect(dest); o.start(t0); o.stop(t0 + dur + .05); return o; };
    const noise = (dur, peak, type, f0, f1, q = 1, t0 = t, a = .003) => { const src = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), gn = ctx.createGain();
      src.buffer = nb; src.loop = true; fl.type = type; fl.Q.value = q; fl.frequency.setValueAtTime(f0, t0); if (f1) fl.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
      env(gn, a, peak, dur, t0); src.connect(fl); fl.connect(gn); gn.connect(out); src.start(t0, Math.random() * 1.5); src.stop(t0 + a + dur + .05); };
    const r = () => .9 + Math.random() * .2;
    switch (name) {
      case 'hit': tone('sine', 120 * r(), 42, .28, .55 * k); noise(.14, .4 * k, 'lowpass', 1100, 180); break;
      case 'crate': tone('triangle', 250 * r(), 170, .12, .3 * k); noise(.05, .22 * k, 'bandpass', 1300 * r(), 0, 2.5); break;
      case 'cone': tone('sine', 720 * r(), 430, .08, .16 * k); noise(.03, .12 * k, 'highpass', 2200); break;
      case 'note': tone('triangle', k, 0, .9, .15); tone('sine', k * 2, 0, .5, .05); tone('sine', k * 3, 0, .3, .02); break;
      case 'pin': tone('triangle', 900 * r(), 500, .1, .25 * k + .05); noise(.06, .25 * k + .05, 'bandpass', 2400 * r(), 0, 3); break;
      case 'lamp': tone('triangle', 540 * r(), 250, .5, .2 * k + .05); tone('sine', 1320 * r(), 980, .4, .06); noise(.12, .3, 'bandpass', 2600, 0, 2); break;
      case 'letter': tone('triangle', 150 * r(), 85, .22, .38 * k); noise(.08, .26 * k, 'lowpass', 800); break;
      case 'ball': tone('sine', 170 * r(), 70, .16, .5 * k); noise(.025, .3 * k, 'bandpass', 2600, 0, 1); break;
      case 'pad': tone('sine', 659, 0, .25, .1); tone('sine', 988, 0, .35, .08, t + .07); break;
      case 'chime': [784, 988, 1175].forEach((f, i) => tone('triangle', f, 0, .4, .1, t + i * .05)); break;
      case 'egg': [523, 659, 784, 1047, 1319].forEach((f, i) => { tone('triangle', f, 0, .35, .12, t + i * .075); tone('sine', f * 2, 0, .2, .03, t + i * .075); }); break;
      case 'beep': tone('triangle', 880, 0, .16, .14); break;
      case 'finish': tone('triangle', 1047, 0, .3, .13); tone('triangle', 1319, 0, .45, .12, t + .12); break;
      case 'fail': tone('triangle', 330, 220, .35, .12); break;
      case 'whistle': [[0, .16], [.24, .5]].forEach(([d, dur]) => { const o = tone('sine', 2650, 0, dur, .09, t + d), lfo = ctx.createOscillator(), lg = ctx.createGain();
        lfo.frequency.value = 28; lg.gain.value = 140; lfo.connect(lg); lg.connect(o.frequency); lfo.start(t + d); lfo.stop(t + d + dur + .05); }); break;
      case 'cheer': noise(1.9, .16, 'bandpass', 850, 1100, .8, t + .1, .35); noise(1.6, .08, 'bandpass', 2000, 0, 1.5, t + .15, .3); break;
      case 'splash': noise(.9, .5, 'lowpass', 1800, 300, 1); noise(.5, .25, 'bandpass', 900, 0, 1.2, t + .08); tone('sine', 160, 60, .4, .25); break;
      case 'whoosh': noise(.45, .22, 'bandpass', 300, 3200, 1.6); break;
      case 'click': tone('square', 1900, 0, .018, .05); break;
      case 'pop': tone('sine', 300, 620, .1, .14); break;
      case 'map': tone('sine', 1250, 0, .05, .06); break;
      case 'horn': { const fl = ctx.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 1400; fl.connect(out);
        [370, 466].forEach(f => { const o = ctx.createOscillator(), gn = ctx.createGain(); o.type = 'square'; o.frequency.value = f;
          gn.gain.setValueAtTime(.0001, t); gn.gain.exponentialRampToValueAtTime(.07, t + .015); gn.gain.setValueAtTime(.07, t + .3); gn.gain.exponentialRampToValueAtTime(.0001, t + .38);
          o.connect(gn); gn.connect(fl); o.start(t); o.stop(t + .42); }); break; }
    }
  }
  // impacts: each prop knows its sound; the car only sounds against the static world (props sound for themselves)
  const lastHit = new WeakMap();
  const onCollide = e => {
    const a = e.target, b = e.body, kind = a === chassis ? (b.lamp ? null : b.mass === 0 ? 'hit' : null) : a.sfx;
    if (!kind) return;
    const v = Math.abs(e.contact.getImpactVelocityAlongNormal()); if (v < 1.4) return;
    const now = performance.now(); if (now - (lastHit.get(a) || 0) < 90) return; lastHit.set(a, now);
    sfx(kind, Math.min(1, (v - 1.2) / 7));
  };
  chassis.addEventListener('collide', onCollide);
  // the car meets a standing lamp: knock it over after this physics step (changing a body mid-step is unsafe)
  const knockQ = new Set();
  chassis.addEventListener('collide', e => { const L = e.body.lamp; if (L && !L.down) knockQ.add(L); if (e.body.fence && !overboard) overboard = { n: e.body.fence, t: 0, go: false, splash: false }; });
  for (const [, b] of dynamic) if (b.sfx) b.addEventListener('collide', onCollide);
  muteBtn.addEventListener('click', () => setMute(!muted)); setMute(muted);

  /* ---------- game logic ---------- */
  function reset(toSpawn = false) {
    const p = toSpawn || chassis.position.y < -3 ? SPAWN : new CANNON.Vec3(chassis.position.x, 1.4, chassis.position.z);
    const fwd = new CANNON.Vec3(); chassis.quaternion.vmult(new CANNON.Vec3(0, 0, 1), fwd);
    chassis.position.copy(p); chassis.velocity.setZero(); chassis.angularVelocity.setZero();
    chassis.quaternion.setFromEuler(0, toSpawn ? Math.PI : Math.atan2(fwd.x, fwd.z), 0);
  }
  reset(true);
  let activePad = null;
    function activate(p) {
    if (p.id === 'pk') { startPK(); return; }
    const h = holos.find(x => x.id === p.id); if (!h) return;
    sfx('chime');
    if (p.id === 'contact') {   // copy the highlighted line, then move the highlight on
      const row = (hooks.contact || [])[h.i];
      if (row) { const done = () => say(`已复制<small>${row[0]} · ${row[1]}</small>`, 1800);
        if (navigator.clipboard) navigator.clipboard.writeText(row[1]).then(done, () => say(row[1], 2400)); else say(row[1], 2400); }
    }
    h.next();
    if (p.id === 'music') { const sng = holos.songs[h.i], a = sng && hooks.albums[sng.k]; if (a) neonCol.copy(brightOf(a)); }
  }
  const brightOf = a => { const c1 = new THREE.Color(a.bg), c2 = new THREE.Color(a.ac || a.bg); return c1.getHSL({}).l > c2.getHSL({}).l ? c1 : c2; };
  // the 100 m run
  let run = null, best = Number(localStorage.getItem('njr-game-best')) || 0;
  const fmt = t => t.toFixed(2).replace('.', '"');
  // penalties: aim, time the power bar, shoot; the keeper guesses
  const pkEl = $('.g-pk'), pkScore = $('.g-pk-score'), pkBar = $('.g-pk-bar i'), pkTip = $('.g-pk-tip');
  const brakeBtn = $('.g-brake'), boostBtn = $('.g-boost');
  const pkReset = () => { ball.position.set(PEN.x, .46, PEN.z); ball.velocity.setZero(); ball.angularVelocity.setZero(); ball.quaternion.set(0, 0, 0, 1);
    pk.phase = 'aim'; pk.pt = 0; pk.t = 0; pk.touched = false; pk.result = ''; pk.dive = null; pk.kz = 0; pk.ky = 0; pk.rot = 0; aimRing.visible = true;
    pkScore.innerHTML = `第 ${pk.shots + 1} / 5 球 · 进 ${pk.goals}`; };
  const startPK = () => {
    if (pk.on) return; pk.on = true; pk.shots = 0; pk.goals = 0; pk.streak = 0; pk.ay = 1.1; pk.az = 0;
    root.classList.add('pk-open'); keeper.visible = true; prompt.classList.remove('on'); activePad = null;
    brakeBtn.textContent = '退出'; boostBtn.textContent = '射门';
    pkTip.textContent = COARSE ? '摇杆瞄准 · 力度条到绿色时点“射门”' : '方向键瞄准 · 力度条到绿色时按空格射门 · Esc 退出';
    sfx('whistle'); pkReset();
  };
  const endPK = () => {
    if (!pk.on) return; pk.on = false; root.classList.remove('pk-open'); keeper.visible = false; aimRing.visible = false;
    keeperBody.position.set(GOAL.x - .45, -20, GOAL.z); keeperBody.velocity.setZero();
    brakeBtn.textContent = '漂移'; boostBtn.textContent = '加速';
    ball.position.copy(BALL0); ball.velocity.setZero(); ball.angularVelocity.setZero();
    if (pk.shots) { const pb = pk.goals > pkBest; if (pb) { pkBest = pk.goals; localStorage.setItem('njr-game-pk', pk.goals); }
      say(`点球 ${pk.goals} / ${pk.shots}${pb ? ' · 新纪录' : ''}<small>${pk.goals === 5 ? '五发全中' : pk.goals >= 3 ? '踢得不错' : '再来一轮？'}</small>`, 3000); }
  };
  const pkShoot = () => {
    if (!pk.on || pk.phase !== 'aim') return;
    const pw = pk.power, sp = 15 + pw * 13, spread = .12 + Math.abs(pw - .68) * .7;
    const tz = PEN.z + pk.az + (Math.random() - .5) * spread, ty = pk.ay + (pw > .84 ? (pw - .84) * 10 : 0) + (Math.random() - .5) * spread;
    const dx = GOAL.x - PEN.x, dz = tz - PEN.z, dh = Math.hypot(dx, dz), T = dh / sp;
    ball.wakeUp(); ball.position.y = .5;   // lift it off the turf, or ground friction eats a third of the shot in the first step
    ball.velocity.set(dx / T, (ty - .5) / T + 9 * T, dz / T); ball.angularVelocity.set(0, (Math.random() - .5) * 6, 0);
    pk.phase = 'fly'; pk.t = 0; pk.touched = false; aimRing.visible = false; sfx('ball', 1.2);
    // the keeper: a short reaction, then a guess that is right a bit more often than not
    const right = Math.random() < .55, side = Math.sign(pk.az) || (Math.random() < .5 ? -1 : 1);
    const gz = right ? THREE.MathUtils.clamp(pk.az, -1.45, 1.45) : (Math.random() < .25 ? 0 : -side * (1 + Math.random() * .8));
    pk.dive = { at: .22 + Math.random() * .1, z: gz, high: right && pk.ay > 1.5 };
  };
  const pkStep = dt => {
    pk.t += dt;
    // input: aim with the arrows or the stick; shoot / leave with the touch buttons
    if (pk.phase === 'aim') {
      const ax = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0) + touch.x;
      const ay = (keys.has('w') || keys.has('arrowup') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? 1 : 0) - touch.y;
      pk.az = THREE.MathUtils.clamp(pk.az + ax * dt * 2.6, -GOAL.w / 2 + .1, GOAL.w / 2 - .1); pk.ay = THREE.MathUtils.clamp(pk.ay + ay * dt * 1.8, .25, GOAL.h + .3);
      pk.pt += dt; pk.power = .5 - .5 * Math.cos(pk.pt * Math.PI * 2 / 1.4);
      pkBar.style.width = `${Math.round(pk.power * 100)}%`; pkBar.style.background = pk.power > .84 ? '#ff6b6b' : pk.power > .55 ? '#3fbf6a' : '#ffd27a';
      aimRing.position.set(GOAL.x - .02, pk.ay, PEN.z + pk.az);
    }
    if (touch.boost && !pk.lastB) pkShoot(); pk.lastB = touch.boost;
    if (touch.brake && !pk.lastX) { endPK(); return; } pk.lastX = touch.brake;
    // keeper: sways on the line while you aim, dives once the ball is struck
    let tz = Math.sin(pk.t * 1.6) * .5, tr = 0, ty = 0;
    if (pk.phase !== 'aim' && pk.dive && pk.t > pk.dive.at) { tz = pk.dive.z; tr = Math.abs(tz) > .5 ? Math.sign(tz) * Math.min(.85, Math.abs(tz) * .6) : 0; ty = pk.dive.high ? .45 : 0; }
    pk.kz += THREE.MathUtils.clamp(tz - pk.kz, -dt * 4, dt * 4); pk.rot += THREE.MathUtils.clamp(tr - pk.rot, -dt * 3.4, dt * 3.4); pk.ky += (ty - pk.ky) * (1 - Math.exp(-dt * 8));
    keeper.position.set(GOAL.x - .45, pk.ky, GOAL.z + pk.kz); keeper.rotation.set(pk.rot, 0, 0);
    pk.prev.copy(keeperBody.position); keeperBody.position.set(keeper.position.x, keeper.position.y, keeper.position.z);
    keeperBody.quaternion.setFromEuler(pk.rot, 0, 0); keeperBody.velocity.set(0, (keeperBody.position.y - pk.prev.y) / Math.max(dt, 1e-3), (keeperBody.position.z - pk.prev.z) / Math.max(dt, 1e-3));
    // the shot: in, saved or wide
    if (pk.phase === 'fly') {
      const b = ball.position, inGoal = b.x > GOAL.x + .15 && b.x < GOAL.x + GOAL.d && Math.abs(b.z - GOAL.z) < GOAL.w / 2 && b.y < GOAL.h;
      if (inGoal) pk.result = 'goal';
      else if (pk.t > 2.4 || b.x > GOAL.x + 4 || Math.abs(b.z - GOAL.z) > 9 || (pk.t > .8 && ball.velocity.length() < .6)) pk.result = pk.touched ? 'save' : 'miss';
      if (pk.result) { pk.phase = 'result'; pk.t = 0; pk.shots++;
        if (pk.result === 'goal') { pk.goals++; pk.streak++; sfx('whistle'); sfx('cheer');
          for (let i = 0; i < 18; i++) puff(new THREE.Vector3(GOAL.x + .4, .5 + Math.random(), GOAL.z + (Math.random() - .5) * GOAL.w), 1.4);
          if (pk.streak === 3) { findEgg('hat', '解锁巴萨涂装，按 P 切换'); applyPaint('barca'); paintBtn.hidden = false; confetti(new THREE.Vector3(GOAL.x, 0, GOAL.z), [0xa50044, 0x004d98, 0xedbb00]); }
          else say(`进球！<small>${pk.goals} / ${pk.shots}</small>`, 1400); }
        else { pk.streak = 0; sfx('fail'); say(pk.result === 'save' ? '被门将扑出' : pk.ay > GOAL.h ? '高出横梁' : '打偏了', 1400); }
        pkScore.innerHTML = `第 ${pk.shots} / 5 球 · 进 ${pk.goals}`; } }
    else if (pk.phase === 'result' && pk.t > 1.7) { if (pk.shots >= 5) endPK(); else pkReset(); }
  };
  // state for the new venues
  const UPV = new CANNON.Vec3(0, 1, 0), tmpUp = new CANNON.Vec3();
  const pool = { on: false, t: 0, potted: 0, idle: 0, done: false }, bowl = { phase: 'ready', t: 0 }, park = { t0: 0, hold: 0, done: false, warned: false };
  let propScan = 0, overboard = null, air = null, lap = null, lapCool = 0, lightNear = false, lampsHit = 0;
  let poolBest = Number(localStorage.getItem('njr-game-pool')) || 0;
  let jumpBest = Number(localStorage.getItem('njr-game-jump')) || 0, parkBest = Number(localStorage.getItem('njr-game-park')) || 0, lapBest = Number(localStorage.getItem('njr-game-lap')) || 0;
  const visited = new Set((() => { try { return JSON.parse(localStorage.getItem('njr-game-visited') || '[]'); } catch (e) { return []; } })().filter(n => spots.some(sp => sp.name === n)));

  const DAYLEN = 240;   // seconds for a whole day
  let tod = .3, lampOn = 0, lastMin = -1;   // start in the morning
  const SKY = { day: new THREE.Color(0xb7dcf2), dusk: new THREE.Color(0xf2a97c), night: new THREE.Color(0x0c1730), sunDay: new THREE.Color(0xfff4e6), sunDusk: new THREE.Color(0xffa35c),
    moon: new THREE.Color(0x9db3ff), white: new THREE.Color(0xffffff), hemiNight: new THREE.Color(0x4a5d8f), groundDay: new THREE.Color(0x8fae7a), groundNight: new THREE.Color(0x1d2638) };
  const clockEl = document.createElement('span'); clockEl.className = 'g-clock'; root.querySelector('.g-title').append(clockEl);

  /* ---------- resize ---------- */
  const resize = () => { const w = root.clientWidth, h = root.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = w < h ? 52 : 36; camera.updateProjectionMatrix(); if (typeof layoutMaps === 'function' && miniSize) layoutMaps(); };
  resize(); addEventListener('resize', resize);

  /* ---------- loop ---------- */
  const qInv = new THREE.Quaternion(), qTmp = new THREE.Quaternion();
  const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), tmpV = new THREE.Vector3(), up = new CANNON.Vec3(), fwdV = new CANNON.Vec3();
  const STICK_SIGN = 1; let stickRev = false;
  let steer = 0, last = performance.now(), flipT = 0, raf = 0, firstFrame = true, puffAcc = 0, skidAcc = 0;
  const loop = now => {
    raf = requestAnimationFrame(loop);
    const rawMs = now - last, dt = Math.min(rawMs / 1000, 1 / 20); last = now;
    if (rawMs < 100 && !document.hidden && now - qStart > 3000) {   // the governor
      qAcc += rawMs; qSq += rawMs * rawMs; qN++; qT += rawMs;
      if (qT > 2000) { const avg = qAcc / qN, sd = Math.sqrt(Math.max(0, qSq / qN - avg * avg)); qAcc = qSq = qN = qT = 0;
        if (((avg > 24 && sd > 4) || avg > 45) && qLevel < PR.length - 1) { qLevel++; renderer.setPixelRatio(PR[qLevel]); resize(); if (qLevel === PR.length - 1) sun.castShadow = false; } }
    }

    // controls → forces
    if (overboard) keys.clear();   // over the fence: no more driving
    const stickMag = Math.hypot(touch.x, touch.y);
    let kUp = keys.has('w') || keys.has('arrowup'), kDown = keys.has('s') || keys.has('arrowdown');
    const kL = keys.has('a') || keys.has('arrowleft'), kR = keys.has('d') || keys.has('arrowright');
    const hand = keys.has(' ') || touch.brake, boost = keys.has('shift') || touch.boost;
    chassis.quaternion.vmult(new CANNON.Vec3(0, 0, 1), fwdV);
    const speed = chassis.velocity.dot(fwdV);   // signed, forward > 0
    const absV = Math.abs(speed);
    // the stick points where the car should go, in screen terms. Roughly ahead: turn the nose towards it and drive.
    // Pulled back behind the car: brake, then reverse, swinging the tail towards it.
    let steerIn = (kL ? 1 : 0) - (kR ? 1 : 0);
    if (stickMag > .25) {
      const dx = -CAMF.z * touch.x - CAMF.x * touch.y, dz = CAMF.x * touch.x - CAMF.z * touch.y;   // screen right / up, laid on the ground
      const ang = Math.atan2(fwdV.z * dx - fwdV.x * dz, fwdV.x * dx + fwdV.z * dz);
      stickRev = Math.abs(ang) > (stickRev ? 1.3 : 2.1);   // ~120° to start backing up, back under ~75° to drive forward again
      if (stickRev) { const angT = ang - Math.sign(ang) * Math.PI; steerIn = THREE.MathUtils.clamp(-STICK_SIGN * angT * 2.2, -1, 1); kDown = true; }
      else { steerIn = THREE.MathUtils.clamp(STICK_SIGN * ang * 2.2, -1, 1); kUp = true; }
    } else stickRev = false;
    if (pk.on) { kUp = kDown = false; steerIn = 0; }
    const maxSteer = THREE.MathUtils.lerp(.62, .22, Math.min(absV / 20, 1));
    steer += (steerIn * maxSteer - steer) * (1 - Math.exp(-dt * 10));
    vehicle.setSteeringValue(steer, 0); vehicle.setSteeringValue(steer, 1);
    const topV = boost ? 27 : 17;
    let force = 0;
    if (kUp) force = absV < topV || speed < 0 ? (boost ? 1250 : 820) : 0;
    else if (kDown) force = speed > 1 ? 0 : (speed > -9 ? -520 : 0);   // reverse is capped at a crawl-ish 9
    const braking = kDown && speed > 1;
    for (let i = 0; i < 4; i++) { vehicle.applyEngineForce(-(i >= 2 ? force : force * .35), i); /* positive force pushes towards local -z */ vehicle.setBrake(braking ? 9 : (!kUp && !kDown ? .9 : 0), i); }
    if (hand || pk.on) { vehicle.setBrake(5, 2); vehicle.setBrake(5, 3); }
    vehicle.wheelInfos[2].frictionSlip = vehicle.wheelInfos[3].frictionSlip = hand ? .95 : GRIP;

    const preV = chassis.velocity.clone();
    world.step(1 / 60, dt, 4);
    // knocked lamps topple the way the car was going; the car keeps most of its speed
    for (const L of knockQ) {
      const b = L.b, v = Math.hypot(preV.x, preV.z);
      if (v < 2.5) continue;   // a nudge is just a bump
      b.type = CANNON.Body.DYNAMIC; b.mass = 7; b.updateMassProperties(); b.wakeUp();
      b.velocity.set(preV.x * .6, 1.2, preV.z * .6); b.angularVelocity.set(preV.z * .5, 0, -preV.x * .5);
      chassis.velocity.set(preV.x * .8, chassis.velocity.y, preV.z * .8);
      L.down = 22; L.head.material = deadHeadM; L.pool.visible = false; sfx('lamp', Math.min(1, v / 14));
      if (++lampsHit === 10) findEgg('lamps', '一路撞倒了 10 盏');
    }
    knockQ.clear();
    // knocked props quietly go back where they stood once the car is well out of sight
    for (let k = 0; k < 6 && props.length; k++) { const b = props[propScan = (propScan + 1) % props.length], [hp, hq] = b.home;
      if ((b.sleepState === CANNON.Body.SLEEPING || b.position.y < -5) && (b.position.distanceTo(hp) > .4 || Math.abs(b.quaternion.y - hq.y) + Math.abs(b.quaternion.w - hq.w) > .1) && Math.hypot(b.position.x - chassis.position.x, b.position.z - chassis.position.z) > 45 && Math.hypot(hp.x - chassis.position.x, hp.z - chassis.position.z) > 45) {
        b.position.copy(hp); b.quaternion.copy(hq); b.velocity.setZero(); b.angularVelocity.setZero(); b.sleep(); } }
    // over the fence: the fences stop holding the car, which sails over onto the sand and into the sea; a splash, and back to the page
    if (overboard) { const o = overboard; o.t += dt;
      if (!o.go) { o.go = true; fences.forEach(f => { f.collisionResponse = false; }); const v = Math.max(7, Math.hypot(preV.x, preV.z) * .7);
        chassis.velocity.set(o.n[0] * v, 5.5, o.n[1] * v); chassis.angularVelocity.set(o.n[1] * 1.5, 0, -o.n[0] * 1.5); sfx('whoosh'); say('冲出围栏啦', 1400); }
      if (!o.splash && chassis.position.y < -.2) { o.splash = true; o.ts = o.t; chassis.linearDamping = .92; chassis.angularDamping = .9; sfx('splash');
        confetti(new THREE.Vector3(chassis.position.x, -.3, chassis.position.z), [0xffffff, 0xd6eef8, 0x9fd3ea], 90); say('扑通！掉进海里了<small>这趟兜风就到这里</small>', 2400); }
      if (o.splash && o.t - o.ts > 2 && !o.left) { o.left = true; if (hooks.onExit) hooks.onExit('exit'); }
      if (o.splash && chassis.position.y < -1.6) { chassis.velocity.set(0, 0, 0); chassis.type = CANNON.Body.STATIC; } }

    // sync meshes
    // draw the in-between of the last two physics steps: screens run at 60/90/120 Hz, physics at a fixed 60, and drawing raw steps judders
    car.position.copy(chassis.interpolatedPosition); car.quaternion.copy(chassis.interpolatedQuaternion);
    qInv.copy(chassis.quaternion).invert();
    for (let i = 0; i < 4; i++) { vehicle.updateWheelTransform(i); const t = vehicle.wheelInfos[i].worldTransform, wm = wheelMeshes[i];
      wm.position.copy(t.position).sub(chassis.position).applyQuaternion(qInv).applyQuaternion(car.quaternion).add(car.position);   // wheel in car space, put back on the drawn car
      wm.quaternion.copy(qInv).multiply(qTmp.copy(t.quaternion)).premultiply(car.quaternion); }
    for (const [m, b] of dynamic) { m.position.copy(b.interpolatedPosition); m.quaternion.copy(b.interpolatedQuaternion); }
    for (const L of lamps) if (L.down) {
      L.g.position.copy(L.b.interpolatedPosition); L.g.quaternion.copy(L.b.interpolatedQuaternion);
      L.down -= dt;
      if (L.down <= 0) {   // stand back up, but never right next to the car
        const [x, z, yaw] = L.home;
        if (Math.hypot(chassis.position.x - x, chassis.position.z - z) < 14) L.down = 2;
        else { const b = L.b; b.type = CANNON.Body.STATIC; b.mass = 0; b.updateMassProperties(); b.velocity.setZero(); b.angularVelocity.setZero();
          b.position.set(x, 1.6, z); b.quaternion.setFromEuler(0, yaw, 0); b.aabbNeedsUpdate = true; L.down = 0;
          L.g.position.copy(b.position); L.g.quaternion.copy(b.quaternion); L.head.material = lampHeadM; L.pool.visible = true; }
      }
    }

    // dust and skids where the tyres slide
    const sliding = vehicle.wheelInfos.some((w, i) => i >= 2 && w.raycastResult.hasHit && w.skidInfo < .7);
    const onGround = vehicle.wheelInfos.filter(w => w.raycastResult.hasHit).length >= 3;
    if (onGround && (sliding || (kUp && absV < 4) || (boost && kUp))) {
      puffAcc += dt * (sliding ? 40 : 18);
      while (puffAcc > 1) { puffAcc--; const w = vehicle.wheelInfos[2 + (Math.random() < .5 ? 0 : 1)]; puff(w.raycastResult.hitPointWorld); }
    }
    if (onGround && sliding && absV > 3) { skidAcc += absV * dt; if (skidAcc > .35) { skidAcc = 0; const yaw = Math.atan2(fwdV.x, fwdV.z); for (const i of [2, 3]) { const w = vehicle.wheelInfos[i]; if (w.raycastResult.hasHit) skidAt(w.raycastResult.hitPointWorld, yaw); } } }
    for (const o of puffs) if (o.life > 0) {
      o.life -= dt; o.m.position.addScaledVector(o.v, dt); o.v.multiplyScalar(1 - dt * 2);
      const k = 1 - o.life / o.max; o.m.scale.setScalar(o.s * (.6 + k * 2.2)); o.m.material.opacity = .55 * (1 - k);
      if (o.life <= 0) o.m.visible = false;
    }

    // upside down for a moment → flip back; fell off → respawn
    chassis.quaternion.vmult(new CANNON.Vec3(0, 1, 0), up);
    if (!overboard && up.y < .3 && absV < 2) { flipT += dt; if (flipT > 1.4) { flipT = 0; reset(); } } else flipT = 0;
    if (!overboard && chassis.position.y < -5) reset(true);

    // pads
    let near = null;
    for (const p of pads) { const d = Math.hypot(chassis.position.x - p.x, chassis.position.z - p.z), on = d < padR;
      p.hl.material.opacity += ((on ? .3 : 0) - p.hl.material.opacity) * (1 - Math.exp(-dt * 10));
      if (on) near = p; }
    if (pk.on) near = null;
    if (near !== activePad) {
      activePad = near;
      prompt.classList.toggle('on', !!near);
      if (near) sfx('pad');
      if (near) prompt.innerHTML = `<b>${near.name}</b><span>${near.hint}</span><kbd>Enter</kbd>`;
    }

    // holograms: rise as the car rolls up, flicker a little, a light band sweeps up the panel
    for (const h of holos) {
      const d = Math.hypot(chassis.position.x - h.st.bay[0], chassis.position.z - h.st.bay[1]), want = d < 7.5 ? 1 : 0;
      h.k += (want - h.k) * (1 - Math.exp(-dt * (want ? 3.2 : 5)));
      if (h.k < .005 && !want) { if (h.grp.visible) h.grp.visible = false; continue; }
      if (!h.grp.visible) { h.grp.visible = true; h.draw(); sfx('whoosh'); }
      if (h.dirty || (h.coverWatch && h.coverFor !== h.i && holos.ok(holos.cover(holos.songs[h.i] && holos.songs[h.i].k)))) { h.coverFor = h.i; h.draw(); }
      const t = now / 1000, e = 1 - (1 - h.k) ** 3; h.glitch = Math.max(0, h.glitch - dt);
      const flick = .93 + Math.sin(t * 37) * .03 + (Math.random() < .015 ? -.25 : 0) - (h.glitch > 0 ? Math.random() * .5 : 0);
      h.panel.scale.set(1 + (h.glitch > 0 ? (Math.random() - .5) * .04 : 0), Math.max(e, .001), 1);
      h.pm.opacity = Math.min(1, e * 1.2) * flick; h.sm.opacity = .5 * e; h.bm.opacity = .55 * e * flick;
      h.sm.map.offset.y = -t * .35; h.panel.position.x = h.glitch > 0 ? (Math.random() - .5) * .12 : 0;
      h.ring.material.color.setHSL(.52, 1, .6 + Math.sin(t * 4) * .1);
    }

    // ---- the new venues ----
    const P0 = chassis.position, yawNow = Math.atan2(fwdV.x, fwdV.z);
    // pool: the clock starts when a ball first moves; pot all six; balls knocked off the table go back to their spots
    { const inT = Math.abs(P0.x - POOL.x) < POOL.w / 2 + 1.5 && Math.abs(P0.z - POOL.z) < POOL.d / 2 + 1.5;
      if (!pool.on && !pool.done && inT && poolBalls.some(b => !b.potted && b.position.distanceTo(b.home) > .3)) {
        pool.on = true; pool.t = 0; pool.idle = 0; sfx('beep'); say('台球开局<small>把 6 个彩球都撞进袋口，计时开始</small>', 2400); if (!run && !lap) timerEl.classList.add('on'); }
      for (const b of poolBalls) if (!b.potted) {
        if (POCKETS.some(([px, pz]) => Math.hypot(b.position.x - px, b.position.z - pz) < 1.05)) {
          b.potted = true; b.type = CANNON.Body.STATIC; b.mass = 0; b.updateMassProperties(); b.velocity.setZero(); b.angularVelocity.setZero(); b.position.set(b.position.x, -6, b.position.z);
          pool.potted++; sfx('pop'); if (pool.potted < 6) say(`进袋 ${pool.potted} / 6`, 1200);
        } else if (b.position.y < -2 || Math.abs(b.position.x - POOL.x) > POOL.w / 2 + 2 || Math.abs(b.position.z - POOL.z) > POOL.d / 2 + 2) {
          b.position.copy(b.home); b.velocity.setZero(); b.angularVelocity.setZero(); b.quaternion.set(0, 0, 0, 1); b.sleep(); }
      }
      if (pool.on) { pool.t += dt; if (!run && !lap) timerEl.textContent = fmt(pool.t);
        if (pool.potted === 6) { const t = pool.t, pb = !poolBest || t < poolBest; pool.on = false; pool.done = true;
          if (pb) { poolBest = t; localStorage.setItem('njr-game-pool', t.toFixed(2)); }
          if (!found.has('pool')) findEgg('pool', `${fmt(t)} 清台`); else { sfx(pb ? 'egg' : 'finish'); say(`清台 ${fmt(t)}${pb ? ' · 新纪录' : ''}`, 3000); }
          confetti(new THREE.Vector3(POOL.x, 0, POOL.z), ['#f2c230', '#2456c9', '#d23a2f'].map(c => new THREE.Color(c).getHex()));
          setTimeout(() => { if (!run && !lap) timerEl.classList.remove('on'); }, 2400); }
        else if (!inT) { if ((pool.idle += dt) > 6) { pool.on = false; pool.done = true; if (!run && !lap) timerEl.classList.remove('on'); say('台球中断了<small>离开球桌太久</small>', 1800); } }
        else pool.idle = 0; }
      if (pool.done && Math.hypot(P0.x - POOL.x, P0.z - POOL.z) > 30) {   // rack them again once the car has gone
        for (const b of poolBalls) { if (b.potted) { b.potted = false; b.type = CANNON.Body.DYNAMIC; b.mass = 10; b.updateMassProperties(); }
          b.position.copy(b.home); b.velocity.setZero(); b.angularVelocity.setZero(); b.quaternion.set(0, 0, 0, 1); b.sleep(); }
        pool.done = false; pool.potted = 0; } }
    // airtime: measure every real jump from take-off to landing
    const wheelsOn = vehicle.wheelInfos.filter(w => w.raycastResult.hasHit).length;
    if (wheelsOn === 0) { if (!air) air = { t: 0, x: P0.x, z: P0.z }; air.t += dt; }
    else if (air) {
      if (air.t > .45 && wheelsOn >= 2) { const d = Math.hypot(P0.x - air.x, P0.z - air.z);
        if (d > 5) { const pb = d > jumpBest; if (pb) { jumpBest = d; localStorage.setItem('njr-game-jump', d.toFixed(1)); }
          if (d >= JUMP.egg) findEgg('jump', `飞了 ${d.toFixed(1)} 米`); else { sfx(pb ? 'finish' : 'pop'); say(`飞了 ${d.toFixed(1)} 米${pb ? ' · 新纪录' : ''}<small>滞空 ${air.t.toFixed(2)} 秒 · 过 22 米有惊喜</small>`, 2400); } } }
      air = null;
    }
    // circuit board: driving onto a switch flips it; when the LEDs match the sign, the puzzle is solved and a new one comes up
    { const u = P0.x - CHIP.x, v = P0.z - CHIP.z, near = Math.abs(u) < CHIP.w / 2 + 3 && Math.abs(v) < CHIP.d / 2 + 3;
      if (near && !chip.met) { chip.met = true; chipNewTarget(); say('电路板<small>开过 A B C 拨开关，让三盏灯亮成牌子上的样子</small>', 3200); }
      let on = -1; CHIP_SW.forEach((sv, i) => { if (Math.abs(u + 8) < 1.6 && Math.abs(v - sv) < 1.6) on = i; });
      if (on !== chip.inside) { chip.inside = on;
        if (on >= 0 && chip.target) { chip.sw[on] ^= 1; sfx('click'); sfx('note', [392, 494, 587][on] * (chip.sw[on] ? 1 : .75));
          if (chipShow() === chip.target) { chip.solved++; chip.prev = chip.target; chip.target = ''; sfx('finish');
            chipSign(chip.prev, chip.solved >= 3 ? '全部接通' : `接通 ${chip.solved} / 3`);
            if (chip.solved === 3) { findEgg('chip', '三道题全部解开'); confetti(new THREE.Vector3(CHIP.x + 7, 0, CHIP.z), [0xffd27a, 0xff3b30, C.white]); }
            else say(`电路接通<small>第 ${chip.solved} 题 · 下一题马上来</small>`, 1600);
            setTimeout(() => { if (chip.solved < 3) chipNewTarget(); }, 1600); } } }
      if (chip.met && Math.hypot(u, v) > 45) { chip.met = false; chip.solved = 0; chip.target = ''; chipSign('', '开到 A B C 上拨开关'); } }
    // bowling: wait for the pins to settle, count them, put them back when the car has gone
    { const down = p => { p.b.quaternion.vmult(UPV, tmpUp); return tmpUp.y < .8 || p.b.position.distanceTo(p.home) > .6; };
      if (bowl.phase === 'ready') { if (pins.some(p => p.b.position.distanceTo(p.home) > .2)) { bowl.phase = 'roll'; bowl.t = 0; } }
      else if (bowl.phase === 'roll') { if ((bowl.t += dt) > 3.5) { const n = pins.filter(down).length; bowl.phase = 'done'; bowl.t = 0;
        if (n === 10) { findEgg('strike', '一次撞倒全部 10 个瓶'); confetti(new THREE.Vector3(BOWL.head + BOWL.d * 2, 0, BOWL.z), [0xc8102e, C.white, C.gold]); }
        else { sfx(n ? 'finish' : 'fail'); say(`击倒 ${n} 个瓶<small>${n >= 7 ? '差一点就全中了' : '倒回去再来一次'}</small>`, 2400); } } }
      else if ((bowl.t += dt) > 2.5 && !((P0.x - BOWL.x0) * BOWL.d > 4 && (P0.x - BOWL.x1) * BOWL.d < 6 && Math.abs(P0.z - BOWL.z) < 8)) {
        for (const p of pins) { p.b.position.copy(p.home); p.b.quaternion.set(0, 0, 0, 1); p.b.velocity.setZero(); p.b.angularVelocity.setZero(); p.b.sleep(); }
        bowl.phase = 'ready'; } }
    // reverse parking: timed from when the car rolls up to the box
    { const d = Math.hypot(P0.x - PARK.x, P0.z - PARK.z);
      if (d < 14 && !park.t0) park.t0 = now; if (d > 20) { park.t0 = 0; park.done = false; park.warned = false; }
      const inBox = Math.abs(P0.x - PARK.x) < .9 && Math.abs(P0.z - PARK.z) < 1.2;
      if (inBox && absV < .4 && !park.done) { park.hold += dt;
        if (park.hold > 1) { if (fwdV.z > .85) { park.done = true; const t = (now - park.t0) / 1000, pb = !parkBest || t < parkBest; if (pb) { parkBest = t; localStorage.setItem('njr-game-park', t.toFixed(1)); }
            sfx(pb ? 'egg' : 'finish'); say(`入库成功 · ${t.toFixed(1)} 秒${pb ? ' · 新纪录' : ''}<small>车头朝外，停得很正</small>`, 2800); }
          else if (!park.warned) { park.warned = true; sfx('fail'); say('车头要朝外<small>倒着开进去</small>', 2000); } } }
      else park.hold = 0; }
    // the lap: cross the line going the arrows' way, pass the seven checkpoints in order, cross it again
    { const dx = P0.x - LAP.x, dz = P0.z - LAP.z, along = dx * LAP.tx + dz * LAP.tz, across = -dx * LAP.tz + dz * LAP.tx, vAlong = chassis.velocity.x * LAP.tx + chassis.velocity.z * LAP.tz;
      const onLine = Math.abs(along) < 1.6 && Math.abs(across) < RW / 2 + 1.5;
      if (!lap && onLine && lapCool <= 0) {
        if (vAlong > 3) { lap = { t: 0, i: 0, wrong: 0 }; sfx('beep'); say('环岛赛开始<small>顺着路面箭头跑，黄色光柱是下一个检查点</small>', 2600); timerEl.classList.add('on'); }
        else if (vAlong < -3) { lapCool = 2.5; say('环岛赛要顺着箭头跑<small>掉个头再过起点</small>', 2000); } }
      lapCool -= dt;
      if (lap) { lap.t += dt; if (!run) timerEl.textContent = fmt(lap.t);
        const ni = CPS[lap.i];
        if (ni !== undefined) { const c = ringAt(ni); if (Math.hypot(P0.x - c.x, P0.z - c.z) < 9) { lap.i++; sfx('beep'); say(lap.i === CPS.length ? '最后冲回起点' : `检查点 ${lap.i} / ${CPS.length}`, 1000); } }
        const rr = ringAt(ringNear(P0.x, P0.z)), offR = Math.hypot(P0.x - rr.x, P0.z - rr.z), vT = chassis.velocity.x * rr.tx + chassis.velocity.z * rr.tz;
        lap.wrong = vT < -2 && offR < 8 ? lap.wrong + dt : Math.min(lap.wrong, 0); if (lap.wrong > 1.2) { lap.wrong = -4; sfx('fail'); say('方向反了<small>掉头，跟着箭头走</small>', 1600); }
        if (lap.i === CPS.length && onLine && vAlong > 0) { const t = lap.t, pb = !lapBest || t < lapBest; lap = null; lapCool = 3; if (pb) { lapBest = t; localStorage.setItem('njr-game-lap', t.toFixed(2)); }
          sfx(pb ? 'egg' : 'finish'); say(`环岛一圈 ${fmt(t)}${pb ? ' · 新纪录' : ''}`, 3200); setTimeout(() => { if (!run && !lap) timerEl.classList.remove('on'); }, 2400); }
        else if (offR > 40 || lap.t > 300) { lap = null; sfx('fail'); say('离开赛道太远<small>环岛赛取消了</small>', 1800); if (!run) timerEl.classList.remove('on'); } }
      const nb = lap && CPS[lap.i] !== undefined ? ringAt(CPS[lap.i]) : lap ? LAP : null;
      circuitFx.beacon.visible = !!nb; if (nb) { circuitFx.beacon.position.set(nb.x, 0, nb.z); circuitFx.arrow.position.y = 6 + Math.sin(now / 250) * .5; circuitFx.arrow.rotation.y += dt * 2; }
      circuitFx.flags.forEach((m, k) => { m.emissiveIntensity = lap && k === lap.i ? 1.2 : 0; }); }
    // the lighthouse: at night it is an egg
    { const near = Math.hypot(P0.x - LIGHT.x, P0.z - LIGHT.z) < 10;
      if (near && !lightNear) { if (lampOn > .5) findEgg('night', '灯塔在夜里替你亮着'); else say('灯塔<small>天黑以后再来看看</small>', 2000); }
      lightNear = near; }
    if (beamM) { beamM.opacity = .16 * lampOn; lanternM.emissiveIntensity = .3 + 2.2 * lampOn; }
    // check-ins: every place on the map, once
    for (const sp of spots) if (!visited.has(sp.name) && Math.hypot(P0.x - sp.x, P0.z - sp.z) < 9) {
      visited.add(sp.name); localStorage.setItem('njr-game-visited', JSON.stringify([...visited]));
      if (visited.size >= spots.length) findEgg('tour', `${spots.length} 个地点都去过了`);
      else if (toastT <= 0) say(`${sp.name}<small>打卡 ${visited.size} / ${spots.length}</small>`, 1500);
    }

    // the 100 m strip
    const inLane = Math.abs(chassis.position.z - STRIP.z) < STRIP.w / 2 + .6, cx = chassis.position.x;
    if (!run && !lap && inLane && cx > STRIP.x0 && cx < STRIP.x0 + 1.5 && chassis.velocity.x > 0) { run = { t: 0, back: 0, n: 0 }; timerEl.classList.add('on'); sfx('beep'); }
    if (run) {
      run.t += dt; run.n++; if (speed < -1) run.back++; timerEl.textContent = fmt(run.t);
      if (!inLane || cx < STRIP.x0 - 2) { run = null; timerEl.classList.remove('on'); sfx('fail'); say('出了跑道，这次不算'); }
      else if (cx >= STRIP.x1) {
        const t = run.t, reversed = run.back > run.n * .8; run = null; setTimeout(() => timerEl.classList.remove('on'), 2400);
        if (reversed) { findEgg('back', fmt(t)); confetti(chassis.position, [C.coral, C.gold, C.white, C.klein]); }
        else {
          const pb = !best || t < best; sfx(pb ? 'egg' : 'finish'); if (pb) { best = t; localStorage.setItem('njr-game-best', t); }
          say(`${fmt(t)}${pb ? ' · 新纪录' : ''}<small>NJR 本人跑 100 米：11"78</small>`, 3600);
        }
      }
    }

    // penalties
    const bp = ball.position;
    if (pk.on) pkStep(dt);
    if (!pk.on && (bp.y < -3 || Math.abs(bp.x) > HALF + 2 || Math.abs(bp.z) > HALF + 2)) { ball.position.copy(BALL0); ball.velocity.setZero(); }

    // the hidden record spins; drive over it for a Jay album's colours
    vinyl.rotation.y += dt * 1.6; vinylCool -= dt;
    if (vinylCool <= 0 && Math.hypot(chassis.position.x - VINYL.x, chassis.position.z - VINYL.z) < 1.8) {
      vinylCool = 4;
      const k = jayKeys.length ? jayKeys[Math.floor(Math.random() * jayKeys.length)] : null, a = k && hooks.albums[k];
      if (a) neonCol.copy(brightOf(a));
      findEgg('vinyl', a ? `周杰伦《${a.n}》` : '');
      confetti(vinyl.position, a ? [a.bg, a.ac, a.ink] : [C.coral, C.gold]);
    }
    for (const o of confs) if (o.life > 0) {
      o.life -= dt; o.v.y -= 14 * dt; o.v.multiplyScalar(1 - dt * 1.4); o.m.position.addScaledVector(o.v, dt);
      o.m.rotation.x += o.w.x * dt; o.m.rotation.y += o.w.y * dt; o.m.rotation.z += o.w.z * dt;
      if (o.m.position.y < .02) { o.m.position.y = .02; o.v.set(0, 0, 0); o.w.set(0, 0, 0); }
      if (o.life <= 0) o.m.visible = false;
    }
    // engine note
    if (audio) {
      const rpm = Math.min(absV / 27, 1), t = audio.ctx.currentTime;
      audio.o1.frequency.setTargetAtTime(48 + rpm * 110 + (kUp ? 12 : 0), t, .08);
      audio.o2.frequency.setTargetAtTime(24.5 + rpm * 55, t, .08);
      audio.lp.frequency.setTargetAtTime(260 + rpm * 700 + (kUp ? 120 : 0), t, .1);
      audio.g.gain.setTargetAtTime(.012 + rpm * .028 + (kUp ? .008 : 0), t, .1);
      audio.road.g.gain.setTargetAtTime(onGround ? rpm * .035 : 0, t, .15); audio.road.f.frequency.setTargetAtTime(180 + rpm * 900, t, .15);
      const sq = onGround && sliding && absV > 3; audio.skid.g.gain.setTargetAtTime(sq ? Math.min(.07, .02 + absV * .003) : 0, t, sq ? .04 : .09);
      audio.skid.f.frequency.setTargetAtTime(1400 + absV * 25, t, .1);
    }

    // camera: fixed angle, follows with lag and leads a little in the direction of travel
    const lead = tmpV.set(chassis.velocity.x, 0, chassis.velocity.z).multiplyScalar(.28).clampLength(0, 5);
    const target = new THREE.Vector3(car.position.x, 0, car.position.z).add(lead);
    const hk = Math.max(0, ...holos.map(h => h.k)); target.x += CAMF.x * 5.6 * hk; target.z += CAMF.z * 5.6 * hk;
    const off = new THREE.Vector3(9, 13, 11).multiplyScalar(zoom * (camera.aspect < 1 ? 1.25 : 1) * (1 + .22 * hk));
    if (firstFrame) { camLook.copy(target); camPos.copy(target).add(off); firstFrame = false; }
    if (pk.on) { camLook.lerp(tmpV.set(GOAL.x, .8, GOAL.z), 1 - Math.exp(-dt * 4)); camPos.lerp(tmpV.set(PEN.x - (camera.aspect < 1 ? 11 : 8.5), 3.1, PEN.z), 1 - Math.exp(-dt * 3.2)); }
    else { camLook.lerp(target, 1 - Math.exp(-dt * 4)); camPos.lerp(tmpV.copy(target).add(off), 1 - Math.exp(-dt * 3.2)); }
    camera.position.copy(camPos); camera.lookAt(camLook);
    // day and night: one full day every DAYLEN seconds. The sun rises in the east, crosses, sets; then the moon lights the island blue.
    tod = (tod + dt / DAYLEN) % 1;
    const th = (tod - .25) * Math.PI * 2, elev = Math.sin(th), S = THREE.MathUtils.smoothstep;
    const dayK = S(elev, -.06, .22), nightK = 1 - S(elev, -.22, .02), duskK = Math.exp(-(((elev - .03) / .13) ** 2));
    bgCol.copy(SKY.night).lerp(SKY.day, dayK).lerp(SKY.dusk, duskK * .5);
    const sunUp = elev > -.04, dx = sunUp ? Math.cos(th) : -Math.cos(th), dy = Math.max(sunUp ? elev : -elev, .28);
    sun.position.set(camLook.x + dx * 22, 8 + dy * 22, camLook.z + 10); sun.target.position.copy(camLook);
    sun.color.copy(SKY.sunDay).lerp(SKY.sunDusk, duskK * (1 - nightK)).lerp(SKY.moon, nightK);
    sun.intensity = 1.6 * dayK + .45 * duskK * (1 - dayK) + .32 * nightK;
    hemi.intensity = .34 + .72 * dayK; hemi.color.copy(SKY.hemiNight).lerp(SKY.white, dayK); hemi.groundColor.copy(SKY.groundNight).lerp(SKY.groundDay, dayK);
    lampOn += ((nightK > .35 ? 1 : 0) - lampOn) * (1 - Math.exp(-dt * 3));
    lampHeadM.emissiveIntensity = .15 + 2 * lampOn; poolM.opacity = .55 * lampOn; winM.emissiveIntensity = 1.2 * lampOn;
    if (cloudMat) cloudMat.emissiveIntensity = .05 + .25 * dayK;
    neonM.color.lerp(neonCol, 1 - Math.exp(-dt * 4));
    if ((nightK > .5) !== autoNight) { autoNight = nightK > .5; lightsOn = autoNight; root.querySelector('.g-light').classList.toggle('on', lightsOn); root.classList.toggle('g-night', autoNight); }
    const mins = Math.floor(tod * 1440); if (mins !== lastMin) { lastMin = mins; clockEl.textContent = `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`; }

    lampK += ((lightsOn ? 1 : 0) - lampK) * (1 - Math.exp(-dt * 8));
    const L = car.userData.lamps;
    L.heads.forEach(h => { h.intensity = 22 * lampK; });
    L.lightM.emissiveIntensity = .12 + 1.5 * lampK;
    for (const f of anims) f(dt, now / 1000);
    // brake lamps only when actually braking; the tail glows softly whenever the headlights are on; reversing lamps when going backwards
    L.tailM.emissiveIntensity += (((braking || hand) ? 2 : .25 + .5 * lampK) - L.tailM.emissiveIntensity) * (1 - Math.exp(-dt * 14));
    L.revM.emissiveIntensity += ((kDown && !braking && speed < .3 ? 1.8 : 0) - L.revM.emissiveIntensity) * (1 - Math.exp(-dt * 14));
    if (toastT > 0) { toastT -= dt; if (toastT <= 0) toast.classList.remove('on'); }
    drawMap(mini, miniSize, false); if (mapOpen) drawMap(bigCv, bigSize, true);
    renderer.render(scene, camera);
  };
  raf = requestAnimationFrame(loop);
  say(COARSE ? '摇杆推向哪，车就开向哪<small>往车尾方向拉是倒车 · 点小地图看全岛</small>' : 'WASD 或方向键开车<small>M 打开地图，14 个地点、10 个彩蛋等你找</small>', 3600);

  /* ---------- teardown ---------- */
  return function stop() {
    cancelAnimationFrame(raf);
    removeEventListener('keydown', onKey); removeEventListener('keyup', onKey); removeEventListener('resize', resize);
    canvas.removeEventListener('wheel', onWheel);
    removeEventListener('keydown', wake); document.removeEventListener('visibilitychange', onVis);
    if (audio) audio.ctx.close();
    scene.traverse(o => { if (o.geometry) o.geometry.dispose(); const m = o.material; if (m) (Array.isArray(m) ? m : [m]).forEach(x => { x.map && x.map.dispose(); x.dispose(); }); });
    renderer.dispose(); mini.remove(); mapEl.remove(); root.classList.remove('map-open');
  };
}
