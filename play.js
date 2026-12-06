/* Playground — drive a little car around NJR's world.
   three.js renders, cannon-es simulates. A raycast vehicle (suspension, grip, handbrake drift), knockable props,
   a 100 m strip timed against NJR's 11"78, a football pitch with a goal, and pads that lead back into the site.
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
  const PR = [Math.min(devicePixelRatio, 2), Math.min(devicePixelRatio, 1.5), 1, .8];
  let qLevel = matchMedia('(pointer: coarse)').matches ? 1 : 0, qAcc = 0, qSq = 0, qN = 0, qT = 0, qStart = performance.now();
  renderer.setPixelRatio(PR[qLevel]);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;   // keep the site's flat, saturated palette
  const scene = new THREE.Scene();
  const bgCol = new THREE.Color(C.mint);
  scene.background = bgCol; scene.fog = new THREE.Fog(bgCol, 46, 95);
  const camera = new THREE.PerspectiveCamera(36, 1, .1, 300);

  scene.add(new THREE.HemisphereLight(0xffffff, 0x9fc7b6, 1.05));
  const sun = new THREE.DirectionalLight(0xfff4e6, 1.55);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 90 }); sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -.0004; sun.shadow.normalBias = .03;
  scene.add(sun, sun.target);

  /* ---------- physics world ---------- */
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -18, 0) });
  world.broadphase = new CANNON.NaiveBroadphase();   // SAP only re-sorts on add/remove here, so far-off props were missed
  world.allowSleep = true;
  const groundMat = new CANNON.Material('ground'), propMat = new CANNON.Material('prop'), ballMat = new CANNON.Material('ball');
  world.defaultContactMaterial.friction = .35; world.defaultContactMaterial.restitution = .15;
  world.addContactMaterial(new CANNON.ContactMaterial(groundMat, propMat, { friction: .45, restitution: .1 }));
  world.addContactMaterial(new CANNON.ContactMaterial(groundMat, ballMat, { friction: .4, restitution: .55 }));
  world.addContactMaterial(new CANNON.ContactMaterial(propMat, ballMat, { friction: .3, restitution: .5 }));

  // boxes, not planes: SAP broadphase misses infinite planes in ray queries, which the wheels rely on
  const ground = new CANNON.Body({ mass: 0, material: groundMat, shape: new CANNON.Box(new CANNON.Vec3(70, 1, 70)) });
  ground.position.set(0, -1, 0); world.addBody(ground);
  // the play area is an island: grass inside a fence, a sandy rim, then the sea. The walls stand exactly where the fence is.
  const HALF = 48, FENCE = HALF + .7, EDGE = HALF + 3.2;
  [[0, -FENCE, FENCE + .3, .25], [0, FENCE, FENCE + .3, .25], [-FENCE, 0, .25, FENCE + .3], [FENCE, 0, .25, FENCE + .3]].forEach(([x, z, hx, hz]) => {
    const w = new CANNON.Body({ mass: 0, shape: new CANNON.Box(new CANNON.Vec3(hx, 4, hz)) });
    w.position.set(x, 4, z); world.addBody(w);
  });
  // roads joining the places worth visiting: [from, to] in world x, z
  const ROADS = [[[0, 18], [0, -21]], [[-24, 4], [11.5, 4]], [[-14, 4], [-14, -6]], [[11.5, -6], [11.5, 12]], [[-14, 4], [-14, 7]]], RW = 3.2;
  const segD = (x, z, [[ax, az], [bx, bz]]) => { const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))); return Math.hypot(x - ax - t * dx, z - az - t * dz); };
  const roadD = (x, z) => Math.min(...ROADS.map(r => segD(x, z, r)));

  /* ---------- ground: mint with contour lines, like the site's background ---------- */
  const groundTex = (() => {
    const N = 1024, cv = document.createElement('canvas'); cv.width = cv.height = N;
    const g = cv.getContext('2d'), img = g.createImageData(N, N), d = img.data;
    const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
    const noise = (x, y) => {
      const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
      const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), e = hash(xi + 1, yi + 1);
      return a + (b - a) * u + (c - a) * v + (a - b - c + e) * u * v;
    };
    const fbm = (x, y) => noise(x, y) * .55 + noise(x * 2.1 + 5, y * 2.1) * .28 + noise(x * 4.3, y * 4.3 + 9) * .17;
    const base = [216, 243, 232], line = [150, 205, 184];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const h = fbm(i / N * 7, j / N * 7) * 14, f = h - Math.floor(h);
      const dist = Math.min(f, 1 - f), k = Math.max(0, 1 - dist / .06) * (Math.floor(h) % 4 === 0 ? 1 : .55);
      const p = (j * N + i) * 4;
      for (let c = 0; c < 3; c++) d[p + c] = base[c] + (line[c] - base[c]) * k;
      d[p + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    const N2 = 2048, cv2 = document.createElement('canvas'); cv2.width = cv2.height = N2;
    const g2 = cv2.getContext('2d'); g2.imageSmoothingQuality = 'high'; g2.drawImage(cv, 0, 0, N2, N2);
    return paintRoads(cv2, g2, N2);
  })();
  function paintRoads(cv, g, N) {
    // world → canvas: x across, z down
    const px = N / (EDGE * 2), W = (x, z) => [(x + EDGE) * px, (z + EDGE) * px];
    g.lineCap = g.lineJoin = 'round';
    const strokeRoads = (w, style, dash) => { g.setLineDash(dash ? dash.map(d => d * px) : []); g.lineWidth = w * px; g.strokeStyle = style;
      ROADS.forEach(([a, b]) => { g.beginPath(); g.moveTo(...W(...a)); g.lineTo(...W(...b)); g.stroke(); }); };
    strokeRoads(RW + .5, '#e3cfa2'); strokeRoads(RW, '#f6ead0');
    g.beginPath(); g.arc(...W(0, 4), 4.6 * px, 0, Math.PI * 2); g.fillStyle = '#e3cfa2'; g.fill();
    g.beginPath(); g.arc(...W(0, 4), 4.2 * px, 0, Math.PI * 2); g.fillStyle = '#f6ead0'; g.fill();
    strokeRoads(.14, 'rgba(255,255,255,.95)', [1.1, 1.3]); g.setLineDash([]);
    g.beginPath(); g.arc(...W(0, 4), 3.2 * px, 0, Math.PI * 2); g.lineWidth = .12 * px; g.strokeStyle = 'rgba(176,64,44,.45)'; g.stroke();
    // the sandy rim, with a darker wet line where it meets the sea
    g.beginPath(); g.rect(0, 0, N, N); g.roundRect(...W(-HALF - .2, -HALF - .2), (HALF + .2) * 2 * px, (HALF + .2) * 2 * px, 1.5 * px);
    g.fillStyle = '#f3e3bd'; g.fill('evenodd');
    g.lineWidth = .9 * px; g.strokeStyle = '#e2cc9c'; g.strokeRect(.45 * px, .45 * px, N - .9 * px, N - .9 * px);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    return t;
  }
  const groundMesh = new THREE.Mesh(new THREE.PlaneGeometry(EDGE * 2, EDGE * 2), new THREE.MeshStandardMaterial({ map: groundTex, roughness: 1 }));
  groundMesh.rotation.x = -Math.PI / 2; groundMesh.receiveShadow = true; scene.add(groundMesh);
  // the island's sandy flank, and the sea around it
  const slab = new THREE.Mesh(new THREE.BoxGeometry(EDGE * 2, 1.2, EDGE * 2), new THREE.MeshStandardMaterial({ color: 0xe8d4a6, roughness: 1 }));
  slab.position.y = -.61; scene.add(slab);
  const seaTex = (() => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 256; const g = cv.getContext('2d');
    g.fillStyle = '#8cc6ea'; g.fillRect(0, 0, 256, 256); g.strokeStyle = 'rgba(255,255,255,.22)'; g.lineWidth = 2.5; g.lineCap = 'round';
    for (let i = 0; i < 9; i++) { const y = (i * 71) % 256, x = (i * 113) % 256; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 14, y - 6, x + 28, y); g.quadraticCurveTo(x + 42, y + 6, x + 56, y); g.stroke(); }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(36, 36); return t;
  })();
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ map: seaTex, roughness: .55 }));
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

  /* ---------- the car: raycast vehicle ---------- */
  const car = new THREE.Group();
  {
    // front = +z. The cabin sits back, the hood is long, the nose has a grille, bumper and bright lamps throwing
    // two beams on the ground; the tail has a wing and red lamps. The car reads its direction at a glance.
    const bodyM = mat(C.klein), stripeM = mat(C.red);
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.25, .42, 2.3), bodyM);
    body.position.y = .12; car.add(body);
    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.15, .08, .9), bodyM); hood.position.set(0, .35, .62); hood.rotation.x = .1; car.add(hood);
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.05, .42, 1), mat(C.white));
    cabin.position.set(0, .54, -.32); car.add(cabin);
    const glass = mat(0x1d2b44, { roughness: .25 });
    const ws = new THREE.Mesh(new THREE.BoxGeometry(.95, .34, .05), glass); ws.position.set(0, .56, .19); ws.rotation.x = -.35; car.add(ws);
    const rs = new THREE.Mesh(new THREE.BoxGeometry(.9, .26, .04), glass); rs.position.set(0, .58, -.83); car.add(rs);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(.32, .44, 2.32), stripeM); stripe.position.y = .121; car.add(stripe);
    const num = label('11', { size: 120, color: '#ffd27a', font: '"Permanent Marker", sans-serif', w: 256, h: 160 });
    num.scale.setScalar(.32); num.rotation.x = -Math.PI / 2; num.position.set(0, .762, -.32); car.add(num);
    const dark = mat(0x1b1f27);
    const bumper = new THREE.Mesh(new THREE.BoxGeometry(1.32, .16, .16), dark); bumper.position.set(0, -.02, 1.18); car.add(bumper);
    const grille = new THREE.Mesh(new THREE.BoxGeometry(.5, .16, .04), dark); grille.position.set(0, .2, 1.16); car.add(grille);
    const lightM = mat(0xfff6d0, { emissive: 0xfff3c4, emissiveIntensity: 1.6 });
    [-.44, .44].forEach(x => { const l = new THREE.Mesh(new THREE.BoxGeometry(.3, .16, .06), lightM); l.position.set(x, .2, 1.16); car.add(l); });
    const tailM = mat(0xe0213a, { emissive: 0xe0213a, emissiveIntensity: .8 });
    [-.44, .44].forEach(x => { const l = new THREE.Mesh(new THREE.BoxGeometry(.3, .1, .05), tailM); l.position.set(x, .24, -1.16); car.add(l); });
    const rbump = new THREE.Mesh(new THREE.BoxGeometry(1.3, .12, .12), dark); rbump.position.set(0, -.02, -1.16); car.add(rbump);
    const wingM = mat(C.coral);
    car.userData.paint = { bodyM, stripeM, wingM, stripe };
    const wing = new THREE.Mesh(new THREE.BoxGeometry(1.3, .06, .34), wingM); wing.position.set(0, .66, -1.0); wing.rotation.x = -.12; car.add(wing);
    [-.42, .42].forEach(x => { const p = new THREE.Mesh(new THREE.BoxGeometry(.06, .3, .1), wingM); p.position.set(x, .48, -1.0); car.add(p); });
    // headlight beams painted on the ground in front of the car
    const beamTex = (() => {
      const cv = document.createElement('canvas'); cv.width = 128; cv.height = 256; const g = cv.getContext('2d');
      const lin = g.createLinearGradient(0, 256, 0, 0); lin.addColorStop(0, 'rgba(255,246,200,.85)'); lin.addColorStop(1, 'rgba(255,246,200,0)');
      g.fillStyle = lin; g.beginPath(); g.moveTo(52, 256); g.lineTo(76, 256); g.lineTo(128, 0); g.lineTo(0, 0); g.closePath(); g.fill();
      return new THREE.CanvasTexture(cv);
    })();
    const beamM = new THREE.MeshBasicMaterial({ map: beamTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: .55 });
    car.userData.lamps = { lightM, tailM, beamM };
    [-.44, .44].forEach(x => { const b = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 3.2), beamM); b.rotation.x = -Math.PI / 2; b.position.set(x, -.5, 2.75); b.renderOrder = 2; car.add(b); car.userData.beams = (car.userData.beams || []).concat(b); });
    shadowy(car); car.userData.beams.forEach(b => { b.castShadow = b.receiveShadow = false; }); scene.add(car);
  }
  const chassis = new CANNON.Body({ mass: 150, material: propMat });
  chassis.addShape(new CANNON.Box(new CANNON.Vec3(.62, .22, 1.15)), new CANNON.Vec3(0, .12, 0));
  chassis.addShape(new CANNON.Box(new CANNON.Vec3(.52, .21, .5)), new CANNON.Vec3(0, .54, -.32));
  chassis.angularDamping = .55; chassis.allowSleep = false;
  const SPAWN = new CANNON.Vec3(0, 1.4, 4);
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
  const wheelGeo = new THREE.CylinderGeometry(wheelR, wheelR, .28, 18); wheelGeo.rotateZ(Math.PI / 2);
  const wheelMeshes = vehicle.wheelInfos.map(() => {
    const g = new THREE.Group(), tyre = new THREE.Mesh(wheelGeo, mat(0x1b1f27)), hub = new THREE.Mesh(new THREE.CylinderGeometry(.15, .15, .3, 10).rotateZ(Math.PI / 2), mat(C.white));
    g.add(tyre, hub); shadowy(g); scene.add(g); return g;
  });

  /* ---------- props ---------- */
  // NJR letters, standing near the spawn, waiting to be knocked over
  const font = await new FontLoader().loadAsync('./vendor/helvetiker_bold.typeface.json').catch(() => null);
  const letterBodies = [];
  if (font) {
    const cols = [C.klein, C.coral, C.klein]; let x = -3.3;
    [...'NJR'].forEach((ch, i) => {
      const geo = new TextGeometry(ch, { font, size: 1.9, depth: .55, curveSegments: 4, bevelEnabled: true, bevelThickness: .05, bevelSize: .04, bevelSegments: 2 });
      geo.computeBoundingBox(); const bb = geo.boundingBox, sz = new THREE.Vector3(), mid = new THREE.Vector3();
      bb.getSize(sz); bb.getCenter(mid); geo.translate(-mid.x, -mid.y, -mid.z);
      const m = shadowy(new THREE.Mesh(geo, mat(cols[i])));
      const b = new CANNON.Body({ mass: 5, material: propMat, shape: new CANNON.Box(new CANNON.Vec3(sz.x / 2, sz.y / 2, sz.z / 2)) });
      b.position.set(x + sz.x / 2, sz.y / 2 + .01, -6); b.sleep(); x += sz.x + .35;
      b.sfx = 'letter'; link(m, b); letterBodies.push([b, b.position.clone()]);
    });
  }
  // a pyramid of crates
  const crateGeo = new THREE.BoxGeometry(.9, .9, .9), crateMats = [mat(C.sand), mat(C.white), mat(C.coral)];
  const crates = [];
  for (let row = 0; row < 4; row++) for (let i = 0; i < 4 - row; i++) {
    const m = shadowy(new THREE.Mesh(crateGeo, crateMats[(row + i) % 3]));
    const b = new CANNON.Body({ mass: 2.2, material: propMat, shape: new CANNON.Box(new CANNON.Vec3(.45, .45, .45)) });
    b.position.set(-14 + (i - (3 - row) / 2) * .95, .45 + row * .92, 10); b.sfx = 'crate'; b.sleep(); link(m, b); crates.push([b, b.position.clone()]);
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
  for (let i = 0; i < 7; i++) cone(-18 + i * 6, -19.5 + (i % 2) * 1.2);
  [[9, 3], [10.2, 4.5], [8, 5.2], [-6, 16], [-7.4, 17]].forEach(([x, z]) => cone(x, z));

  /* ---------- the 100 m strip: drive it and get timed against 11"78 ---------- */
  const STRIP = { x0: -20, x1: 20, z: -24, w: 5 };
  const strip = new THREE.Mesh(new THREE.PlaneGeometry(STRIP.x1 - STRIP.x0 + 8, STRIP.w), mat(C.track, { flatShading: false, roughness: .95 }));
  flat(strip, 0, STRIP.z, 0, .015); strip.receiveShadow = true;
  for (let k = 1; k < 4; k++) { const l = new THREE.Mesh(new THREE.PlaneGeometry(STRIP.x1 - STRIP.x0 + 8, .05), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .6 })); flat(l, 0, STRIP.z - STRIP.w / 2 + k * STRIP.w / 4, 0, .02); }
  [STRIP.x0, STRIP.x1].forEach((x, i) => {
    const cv = document.createElement('canvas'); cv.width = 32; cv.height = 256; const g = cv.getContext('2d');
    for (let r = 0; r < 16; r++) for (let c = 0; c < 2; c++) { g.fillStyle = (r + c) % 2 ? '#111' : '#fff'; g.fillRect(c * 16, r * 16, 16, 16); }
    const t = new THREE.CanvasTexture(cv); t.magFilter = THREE.NearestFilter;
    flat(new THREE.Mesh(new THREE.PlaneGeometry(.6, STRIP.w), new THREE.MeshBasicMaterial({ map: t })), x, STRIP.z, 0, .025);
    flat(label(i ? '终点' : '起点', { size: 72, color: '#ffffff' }), x + (i ? 2.2 : -2.2), STRIP.z, Math.PI / 2, .03).scale.setScalar(.7);
  });
  flat(label('100 米 · NJR 最好成绩 11"78', { size: 54, color: '#b0402c', w: 900 }), 0, STRIP.z + STRIP.w / 2 + 1.2, 0, .03);

  /* ---------- football: a pitch, a goal and a ball ---------- */
  const PITCH = { x: 20, z: 12, w: 14, h: 10 };
  {
    const lineM = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .8 });
    const turf = new THREE.Mesh(new THREE.PlaneGeometry(PITCH.w, PITCH.h), mat(0x9ed9a8, { flatShading: false, roughness: 1 }));
    flat(turf, PITCH.x, PITCH.z, 0, .012).receiveShadow = true;
    const ln = (w, h, x, z) => flat(new THREE.Mesh(new THREE.PlaneGeometry(w, h), lineM), PITCH.x + x, PITCH.z + z, 0, .02);
    ln(PITCH.w, .08, 0, -PITCH.h / 2); ln(PITCH.w, .08, 0, PITCH.h / 2); ln(.08, PITCH.h, -PITCH.w / 2, 0); ln(.08, PITCH.h, PITCH.w / 2, 0); ln(.08, PITCH.h, 0, 0);
    flat(new THREE.Mesh(new THREE.RingGeometry(1.4, 1.48, 40), lineM), PITCH.x, PITCH.z, 0, .02);
  }
  const GOAL = { x: PITCH.x + PITCH.w / 2, z: PITCH.z, w: 3.6, h: 1.6, d: 1.2 };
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
  const BALL0 = new CANNON.Vec3(PITCH.x - 1, .6, PITCH.z);
  const ball = link(shadowy(new THREE.Mesh(new THREE.SphereGeometry(.45, 24, 16), new THREE.MeshStandardMaterial({ map: ballTex, roughness: .5 }))),
    new CANNON.Body({ mass: .9, material: ballMat, shape: new CANNON.Sphere(.45), linearDamping: .25, angularDamping: .3 }));
  ball.position.copy(BALL0); ball.sfx = 'ball';

  /* ---------- pads that lead back into the site ---------- */
  const pads = [
    { id: 'work', name: '作品', hint: '看看 NJR 做过的东西', x: -14, z: -6, col: C.klein },
    { id: 'music', name: '单曲循环', hint: '换一张专辑的颜色', x: 12, z: -6, col: C.coral },
    { id: 'contact', name: '联系', hint: '加个好友', x: 0, z: 18, col: C.ink },
    { id: 'exit', name: '回到主页', hint: '下车', x: -24, z: 4, col: 0x5c6f66 }
  ];
  const padR = 2.4;
  pads.forEach(p => {
    const ring = new THREE.Mesh(new THREE.RingGeometry(padR - .14, padR, 64), new THREE.MeshBasicMaterial({ color: p.col, transparent: true, opacity: .85 }));
    const disc = new THREE.Mesh(new THREE.CircleGeometry(padR - .14, 64), new THREE.MeshBasicMaterial({ color: p.col, transparent: true, opacity: .1 }));
    flat(ring, p.x, p.z, 0, .03); flat(disc, p.x, p.z, 0, .028);
    const t = flat(label(p.name, { size: 80, color: '#' + new THREE.Color(p.col).getHexString() }), p.x, p.z + padR + .9, 0, .03);
    t.scale.setScalar(.75); Object.assign(p, { ring, disc });
  });

  /* ---------- map: a minimap in the corner, a full map on M / tap, both drawn from the camera's angle ---------- */
  const spots = [
    ...pads.map(p => ({ name: p.name, x: p.x, z: p.z, col: p.col, go: [p.x, p.z, Math.PI] })),
    { name: '100 米跑道', x: 0, z: STRIP.z, col: C.track, go: [STRIP.x0 - 3, STRIP.z, Math.PI / 2] },
    { name: '球场', x: PITCH.x, z: PITCH.z, col: 0x3f9a5a, go: [PITCH.x - 5, PITCH.z, Math.PI / 2] },
    { name: 'NJR', x: 0, z: -6, col: C.klein, go: [0, 1, Math.PI] },
    { name: '箱子堆', x: -14, z: 10, col: 0xc98f4a, go: [-14, 4, 0] }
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
  mapEl.innerHTML = '<div class="g-map-in"><span class="g-map-t">地图 <small class="g-eggs"></small></span><canvas></canvas><p>点一下点位，直接开过去<span class="g-map-k"> · M / Esc 关闭</span></p></div>';
  root.append(mini, mapEl);
  const bigCv = mapEl.querySelector('canvas');
  let mapOpen = false, bigSize = 0, bigHits = [];
  const sizeCanvas = (cv, css) => { const dpr = Math.min(devicePixelRatio, 2); cv.width = cv.height = Math.round(css * dpr); cv.style.width = cv.style.height = css + 'px'; return dpr; };
  const drawMap = (cv, css, big) => {
    const g = cv.getContext('2d'), dpr = cv.width / css, R = css / 2, k = big ? R * .88 / bigFit.ext : R / 30;
    const [ou, ov] = big ? bigFit.c : proj(chassis.position.x, chassis.position.z);   // the minimap follows the car; the big map frames the playable area
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, css, css);
    const P = (x, z) => { const [u, v] = proj(x, z); return [R + (u - ou) * k, R + (v - ov) * k]; };
    const poly = (pts, fill, stroke) => { g.beginPath(); pts.forEach(([x, z], i) => { const [a, b] = P(x, z); i ? g.lineTo(a, b) : g.moveTo(a, b); }); g.closePath(); if (fill) { g.fillStyle = fill; g.fill(); } if (stroke) { g.strokeStyle = stroke; g.lineWidth = 1; g.stroke(); } };
    g.save(); g.beginPath(); if (big) g.roundRect(1, 1, css - 2, css - 2, 22); else g.arc(R, R, R - 1, 0, Math.PI * 2); g.clip();
    if (big) { g.fillStyle = 'rgba(11,31,58,.06)'; g.fillRect(0, 0, css, css); }
    g.fillStyle = '#a8d5ef'; g.fillRect(0, 0, css, css);
    poly([[-EDGE, -EDGE], [EDGE, -EDGE], [EDGE, EDGE], [-EDGE, EDGE]], '#f3e3bd');
    poly([[-HALF, -HALF], [HALF, -HALF], [HALF, HALF], [-HALF, HALF]], hex(bgCol), 'rgba(11,31,58,.25)');
    g.lineCap = 'round'; g.lineWidth = RW * k; g.strokeStyle = '#f6ead0';
    ROADS.forEach(([a, b]) => { g.beginPath(); g.moveTo(...P(...a)); g.lineTo(...P(...b)); g.stroke(); });
    g.beginPath(); g.arc(...P(0, 4), 4.2 * k, 0, Math.PI * 2); g.fillStyle = '#f6ead0'; g.fill();
    poly([[STRIP.x0 - 4, STRIP.z - STRIP.w / 2], [STRIP.x1 + 4, STRIP.z - STRIP.w / 2], [STRIP.x1 + 4, STRIP.z + STRIP.w / 2], [STRIP.x0 - 4, STRIP.z + STRIP.w / 2]], hex(C.track));
    poly([[PITCH.x - PITCH.w / 2, PITCH.z - PITCH.h / 2], [PITCH.x + PITCH.w / 2, PITCH.z - PITCH.h / 2], [PITCH.x + PITCH.w / 2, PITCH.z + PITCH.h / 2], [PITCH.x - PITCH.w / 2, PITCH.z + PITCH.h / 2]], '#9ed9a8');
    if (big) bigHits = [];
    for (const s of spots) {
      const [a, b] = P(s.x, s.z), r = big ? 7 : 4.5;
      g.beginPath(); g.arc(a, b, r + (big ? 2.5 : 1.5), 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill();
      g.beginPath(); g.arc(a, b, r, 0, Math.PI * 2); g.fillStyle = hex(s.col); g.fill();
      if (big) {
        g.font = '17px "Ma Shan Zheng", serif'; g.textAlign = 'center'; g.textBaseline = 'bottom';
        g.lineWidth = 4; g.strokeStyle = 'rgba(255,255,255,.9)'; g.strokeText(s.name, a, b - 12); g.fillStyle = '#0b1f3a'; g.fillText(s.name, a, b - 12);
        bigHits.push([a, b, s]);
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
    bigSize = Math.round(Math.min(560, root.clientWidth * .88, root.clientHeight * .7)); sizeCanvas(bigCv, bigSize);
  };
  layoutMaps();
  const setMap = open => { if (open !== mapOpen) sfx('map'); mapOpen = open; root.classList.toggle('map-open', open); keys.clear(); if (open) { mapEl.querySelector('.g-eggs').textContent = `彩蛋 ${found.size} / 3`; drawMap(bigCv, bigSize, true); } };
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

  const VINYL = { x: -40, z: -38 };   // the hidden record (easter egg) — trees keep clear of it
  /* ---------- a few trees and rocks, for scale ---------- */
  const treeM = [mat(0x6fbf98), mat(0x4fa37f)], trunkM = mat(0x8a6a4f), rockM = mat(0xc7d6cf);
  const rnd = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
  // free ground: off the roads, clear of the strip, pitch, pads, crates, letters, spawn and the hidden record
  const free = (x, z, m = 0) => roadD(x, z) > RW / 2 + m && Math.hypot(x - VINYL.x, z - VINYL.z) > 4 + m && !(Math.abs(z - STRIP.z) < 4 + m && Math.abs(x) < 26 + m)
    && !(Math.abs(x - PITCH.x) < 9 + m && Math.abs(z - PITCH.z) < 9.5 + m) && pads.every(p => Math.hypot(x - p.x, z - p.z) > 3 + m)
    && !(Math.abs(x + 14) < 3 + m && Math.abs(z - 10) < 3 + m) && !(Math.abs(z + 6) < 2 + m && Math.abs(x) < 5 + m) && Math.hypot(x, z - 4) > 5 + m;
  const clearOf = (x, z) => free(x, z, 1.8) && (Math.max(Math.abs(x), Math.abs(z)) > 27 || rnd() < .45);
  for (let n = 0; n < 170; n++) {
    const x = (rnd() * 2 - 1) * (HALF - 3), z = (rnd() * 2 - 1) * (HALF - 3);
    if (!clearOf(x, z)) continue;
    if (rnd() < .7) {
      const h = 1.1 + rnd() * .9, g = new THREE.Group();
      const top = new THREE.Mesh(new THREE.IcosahedronGeometry(.55 + rnd() * .35, 0), treeM[n % 2]); top.position.y = h;
      const tr = new THREE.Mesh(new THREE.CylinderGeometry(.12, .16, h, 6), trunkM); tr.position.y = h / 2;
      g.add(top, tr); g.position.set(x, 0, z); g.rotation.y = rnd() * 6; shadowy(g); scene.add(g);
      const b = new CANNON.Body({ mass: 0, shape: new CANNON.Cylinder(.2, .2, h, 6) }); b.position.set(x, h / 2, z); world.addBody(b);
    } else {
      const s = .4 + rnd() * .6, r = shadowy(new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), rockM));
      r.position.set(x, s * .5, z); r.rotation.set(rnd() * 3, rnd() * 3, 0); scene.add(r);
      const b = new CANNON.Body({ mass: 0, shape: new CANNON.Sphere(s * .85) }); b.position.set(x, s * .5, z); world.addBody(b);
    }
  }

  /* ---------- decoration: fence, lamps, signpost, stand, flowers, beach, sea life, sky ---------- */
  const anims = [];   // (dt, t) → void, run every frame
  // the fence: posts every 2 m, white and coral, with two rails
  {
    const posts = [];
    for (let a = -FENCE; a <= FENCE + .01; a += 2) posts.push([a, -FENCE], [a, FENCE], [-FENCE, a], [FENCE, a]);
    const pm = new THREE.InstancedMesh(new THREE.BoxGeometry(.16, .8, .16), mat(0xffffff), posts.length), m4 = new THREE.Matrix4(), cWhite = new THREE.Color(C.white), cCoral = new THREE.Color(C.coral);
    posts.forEach(([x, z], i) => { m4.makeTranslation(x, .4, z); pm.setMatrixAt(i, m4); pm.setColorAt(i, (Math.round((x + z) / 2) & 1) ? cCoral : cWhite); });
    pm.castShadow = pm.receiveShadow = true; scene.add(pm);
    const railM = mat(C.white);
    for (const y of [.36, .64]) [[0, -FENCE, FENCE * 2, .07], [0, FENCE, FENCE * 2, .07], [-FENCE, 0, .07, FENCE * 2], [FENCE, 0, .07, FENCE * 2]].forEach(([x, z, w, d]) => {
      const r = new THREE.Mesh(new THREE.BoxGeometry(w, .08, d), railM); r.position.set(x, y, z); r.castShadow = true; scene.add(r); });
  }
  // street lamps along the roads; they light up with the car's headlights
  const lampHeadM = mat(0xfff1c2, { emissive: 0xffe39a, emissiveIntensity: .2 });
  {
    const poleM = mat(C.ink);
    // [x, z, yaw]: the arm (local +x) reaches over the road
    const spots = [[-18, -12, 10, 15].map((z, i) => [i % 2 ? 2.4 : -2.4, z]), [-20, -8, 6].map((x, i) => [x, i % 2 ? 1.6 : 6.4])].flat()
      .map(([x, z]) => [x, z, Math.abs(x) < 3 ? (x > 0 ? Math.PI : 0) : (z < 4 ? -Math.PI / 2 : Math.PI / 2)]);
    spots.forEach(([x, z, yaw]) => {
      const g = new THREE.Group(), pole = new THREE.Mesh(new THREE.CylinderGeometry(.06, .09, 2.8, 6), poleM), arm = new THREE.Mesh(new THREE.BoxGeometry(.5, .06, .06), poleM), head = new THREE.Mesh(new THREE.BoxGeometry(.34, .16, .26), lampHeadM);
      pole.position.y = 1.4; arm.position.set(.22, 2.75, 0); head.position.set(.44, 2.68, 0); g.add(pole, arm, head);
      g.position.set(x, 0, z); g.rotation.y = yaw;
      shadowy(g); scene.add(g);
      const b = new CANNON.Body({ mass: 0, shape: new CANNON.Cylinder(.1, .1, 2.8, 6) }); b.position.set(x, 1.4, z); world.addBody(b);
    });
  }
  // a signpost by the plaza pointing at the places
  {
    const sx = 3.2, sz = 7.4, g = new THREE.Group(), woodM = mat(0x8a6a4f);
    const post = new THREE.Mesh(new THREE.BoxGeometry(.14, 2.6, .14), woodM); post.position.y = 1.3; g.add(post);
    [['作品', -14, -6, C.klein], ['跑道', 0, -24, C.track], ['球场', 20, 12, 0x3f9a5a], ['联系', 0, 18, C.ink]].forEach(([name, x, z, col], i) => {
      const arm = new THREE.Group(), board = new THREE.Mesh(new THREE.BoxGeometry(1.5, .36, .07), mat(col)), tip = new THREE.Mesh(new THREE.CylinderGeometry(.26, .26, .07, 3), mat(col));
      board.position.x = .82; tip.rotation.x = Math.PI / 2; tip.position.x = 1.6; arm.add(board, tip);
      [1, -1].forEach(sd => { const t = label(name, { size: 64, color: '#ffffff', w: 256, h: 80 }); t.scale.setScalar(.42); t.position.set(.78, 0, sd * .04); if (sd < 0) t.rotation.y = Math.PI; arm.add(t); });
      arm.position.y = 2.25 - i * .45; arm.rotation.y = Math.atan2(-(z - sz), x - sx); g.add(arm);
    });
    g.position.set(sx, 0, sz); shadowy(g); scene.add(g);
    const b = new CANNON.Body({ mass: 0, shape: new CANNON.Box(new CANNON.Vec3(.1, 1.3, .1)) }); b.position.set(sx, 1.3, sz); world.addBody(b);
  }
  // a little stand beside the pitch
  {
    const g = new THREE.Group(), cols = [C.coral, C.white, C.klein];
    cols.forEach((c, r) => { const step = new THREE.Mesh(new THREE.BoxGeometry(9, .36, .8), mat(c)); step.position.set(0, .18 + r * .36, r * .8); g.add(step);
      const fill = new THREE.Mesh(new THREE.BoxGeometry(9, .18 + r * .36, .8), mat(0xdfe9e4)); fill.position.set(0, (.18 + r * .36) / 2, r * .8); if (r) g.add(fill); });
    g.position.set(PITCH.x, 0, PITCH.z + PITCH.h / 2 + 1.4); shadowy(g); scene.add(g);
    const b = new CANNON.Body({ mass: 0, shape: new CANNON.Box(new CANNON.Vec3(4.5, .55, 1.2)) }); b.position.set(PITCH.x, .55, PITCH.z + PITCH.h / 2 + 2.2); world.addBody(b);
  }
  // grass tufts and flower patches (no physics: the car drives through them)
  {
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3(), col = new THREE.Color();
    const scatter = (geo, n, place, colors, y) => {
      const im = new THREE.InstancedMesh(geo, mat(0xffffff), n); let k = 0;
      for (let tries = 0; k < n && tries < n * 6; tries++) { const p = place(); if (!p) continue;
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * 6); const s = .7 + rnd() * .6; sc.set(s, s, s); pos.set(p[0], y * s, p[1]);
        im.setMatrixAt(k, m4.compose(pos, q, sc)); im.setColorAt(k, col.set(colors[Math.floor(rnd() * colors.length)])); k++; }
      im.count = k; im.receiveShadow = true; scene.add(im); };
    scatter(new THREE.IcosahedronGeometry(.2, 0).scale(1, .45, 1), 520, () => { const x = (rnd() * 2 - 1) * (HALF - 1), z = (rnd() * 2 - 1) * (HALF - 1); return free(x, z, .2) ? [x, z] : null; }, [0x8fd0ab, 0x74c296, 0xa6dcbe], .06);
    const patches = []; for (let i = 0; i < 400 && patches.length < 40; i++) { const x = (rnd() * 2 - 1) * (HALF - 3), z = (rnd() * 2 - 1) * (HALF - 3); if (free(x, z, 1)) patches.push([x, z]); }
    scatter(new THREE.IcosahedronGeometry(.13, 0), 640, () => { const [cx, cz] = patches[Math.floor(rnd() * patches.length)], a = rnd() * 6.3, r = rnd() * 1.6, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r; return free(x, z, .2) ? [x, z] : null; },
      [C.coral, C.white, C.gold, 0x7aa2ff, 0xff9fb0], .15);
  }
  // the beach: umbrellas and towels on the sand outside the fence
  {
    const towelCols = [C.coral, C.klein, C.gold, C.white];
    [[-30, -1], [6, -1], [36, -1], [-18, 1], [22, 1], [-1, -36], [1, 10], [-1, 30], [1, -20]].forEach(([u, sd], i) => {
      const onX = i < 5, d = (HALF + 2) * sd, x = onX ? u : d, z = onX ? d : u, g = new THREE.Group();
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
    for (let a = -EDGE; a <= EDGE; a += 14) [[a, -EDGE - 5], [a, EDGE + 5], [-EDGE - 5, a], [EDGE + 5, a]].forEach(([x, z]) => {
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
  // clouds drifting over (their shadows sweep the ground) and a hot-air balloon
  {
    const cloudM = mat(0xffffff, { emissive: 0xffffff, emissiveIntensity: .25 }), clouds = [];
    for (let i = 0; i < 8; i++) {
      const g = new THREE.Group(), n = 3 + Math.floor(rnd() * 3);
      for (let k = 0; k < n; k++) { const b = new THREE.Mesh(new THREE.IcosahedronGeometry(1 + rnd() * 1.1, 0), cloudM); b.position.set((k - n / 2) * 1.3, rnd() * .5, (rnd() - .5) * 1.4); b.scale.y = .62; g.add(b); }
      g.position.set((rnd() * 2 - 1) * 70, 15 + rnd() * 5, (rnd() * 2 - 1) * 60); g.traverse(o => { if (o.isMesh) o.castShadow = true; }); scene.add(g); clouds.push(g);
    }
    const balloon = new THREE.Group();
    const bTex = (() => { const cv = document.createElement('canvas'); cv.width = 256; cv.height = 8; const g = cv.getContext('2d');
      for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#fdfcf7' : '#ff6b6b'; g.fillRect(i * 32, 0, 32, 8); } const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t; })();
    const env = new THREE.Mesh(new THREE.SphereGeometry(2, 16, 12), new THREE.MeshStandardMaterial({ map: bTex, roughness: .7, flatShading: true })); env.scale.y = 1.15;
    const basket = new THREE.Mesh(new THREE.BoxGeometry(.8, .6, .8), mat(0x8a6a4f)); basket.position.y = -3.3;
    const ropeM = mat(C.ink); [[-.35, -.35], [.35, -.35], [-.35, .35], [.35, .35]].forEach(([x, z]) => { const r = new THREE.Mesh(new THREE.CylinderGeometry(.02, .02, 1.3, 3), ropeM); r.position.set(x, -2.4, z); balloon.add(r); });
    balloon.add(env, basket); balloon.position.set(-24, 12, -34); shadowy(balloon); scene.add(balloon);
    anims.push((dt, t) => {
      for (const c of clouds) { c.position.x += dt * .7; if (c.position.x > 75) c.position.x = -75; }
      balloon.position.y = 12 + Math.sin(t * .5) * .8; balloon.rotation.y = t * .08;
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

  /* ---------- easter eggs: a hidden record, a hat-trick, a 100 m run in reverse ---------- */
  const vinyl = new THREE.Group();
  {
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(.95, .95, .05, 40), mat(0x15171c, { flatShading: false, roughness: .35 }));
    const groove = new THREE.Mesh(new THREE.TorusGeometry(.62, .012, 4, 48), mat(0x2b2f38)); groove.rotation.x = Math.PI / 2; groove.position.y = .03;
    const groove2 = groove.clone(); groove2.scale.setScalar(.78);
    const lbl = new THREE.Mesh(new THREE.CylinderGeometry(.32, .32, .06, 32), mat(C.coral, { flatShading: false }));
    vinyl.add(disc, groove, groove2, lbl); vinyl.position.set(VINYL.x, .12, VINYL.z); vinyl.rotation.z = .12; shadowy(vinyl); scene.add(vinyl);
  }
  const EGGS = { vinyl: '藏起来的唱片', hat: '帽子戏法', back: '倒着跑完 100 米' };
  const found = new Set((() => { try { return JSON.parse(localStorage.getItem('njr-game-eggs') || '[]'); } catch (e) { return []; } })());
  const findEgg = (id, extra = '') => {
    const fresh = !found.has(id);
    if (fresh) { found.add(id); localStorage.setItem('njr-game-eggs', JSON.stringify([...found])); }
    sfx(fresh ? 'egg' : 'chime'); say(`${fresh ? '发现彩蛋：' : ''}${EGGS[id]}<small>${extra}${extra ? ' · ' : ''}彩蛋 ${found.size} / 3</small>`, 3800);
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
  const PAINTS = { base: { body: C.klein, stripe: C.red, wing: C.coral, w: 1 }, barca: { body: 0xa50044, stripe: 0x004d98, wing: 0xedbb00, w: 2.6 } };
  let paint = localStorage.getItem('njr-game-paint') || 'base';
  const applyPaint = k => { const P = PAINTS[k] || PAINTS.base, U = car.userData.paint; paint = k; localStorage.setItem('njr-game-paint', k);
    U.bodyM.color.set(P.body); U.stripeM.color.set(P.stripe); U.wingM.color.set(P.wing); U.stripe.scale.x = P.w; };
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
  let lightsOn = localStorage.getItem('njr-game-lights') === '1', lampK = lightsOn ? 1 : 0;
  const setLights = on => { sfx('click'); lightsOn = on; localStorage.setItem('njr-game-lights', on ? '1' : '0'); root.querySelector('.g-light').classList.toggle('on', on); say(on ? '开灯' : '关灯', 900); };
  root.querySelector('.g-light').classList.toggle('on', lightsOn);

  /* ---------- input ---------- */
  const keys = new Set();
  const onKey = e => {
    const k = e.key.toLowerCase(), down = e.type === 'keydown';
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
    if (down) keys.add(k); else keys.delete(k);
    if (down && k === 'm') { setMap(!mapOpen); return; }
    if (down && k === 'escape' && mapOpen) { setMap(false); return; }
    if (mapOpen) { keys.clear(); return; }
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
  let audio = null, muted = localStorage.getItem('njr-game-mute') === '1';
  const muteBtn = $('.g-mute');
  const setMute = m => { muted = m; localStorage.setItem('njr-game-mute', m ? '1' : '0'); muteBtn.textContent = m ? '声音：关' : '声音：开'; muteBtn.setAttribute('aria-pressed', !m); if (audio) audio.out.gain.setTargetAtTime(m ? 0 : .5, audio.ctx.currentTime, .05); };
  try {
    const ctx = new AudioContext(), out = ctx.createGain(), comp = ctx.createDynamicsCompressor(), lp = ctx.createBiquadFilter(), g = ctx.createGain();
    comp.threshold.value = -14; comp.ratio.value = 4;
    lp.type = 'lowpass'; lp.frequency.value = 600; g.gain.value = .06; out.gain.value = muted ? 0 : .5;
    const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(); o1.type = 'sawtooth'; o2.type = 'square'; o1.frequency.value = 48; o2.frequency.value = 24.5;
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
    const a = e.target, b = e.body, kind = a === chassis ? (b.mass === 0 ? 'hit' : null) : a.sfx;
    if (!kind) return;
    const v = Math.abs(e.contact.getImpactVelocityAlongNormal()); if (v < 1.4) return;
    const now = performance.now(); if (now - (lastHit.get(a) || 0) < 90) return; lastHit.set(a, now);
    sfx(kind, Math.min(1, (v - 1.2) / 7));
  };
  chassis.addEventListener('collide', onCollide);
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
  let activePad = null, musicIdx = 0;
  const albumKeys = hooks.albums ? Object.keys(hooks.albums) : [];
  function activate(p) {
    sfx('chime');
    if (p.id === 'music' && albumKeys.length) {
      const a = hooks.albums[albumKeys[musicIdx++ % albumKeys.length]];
      const c = new THREE.Color(a.bg), lum = c.getHSL({}).l;
      bgTarget.set(lum < .35 ? new THREE.Color(a.bg).lerp(new THREE.Color(C.mint), .55) : c);
      say(`《${a.n}》<small>再按一次换下一张</small>`);
      return;
    }
    hooks.onExit && hooks.onExit(p.id);
  }
  const bgTarget = new THREE.Color(C.mint), MINT = new THREE.Color(C.mint);
  // the 100 m run
  let run = null, best = Number(localStorage.getItem('njr-game-best')) || 0;
  const fmt = t => t.toFixed(2).replace('.', '"');
  // goal detection
  let goalCool = 0, goals = 0;

  /* ---------- resize ---------- */
  const resize = () => { const w = root.clientWidth, h = root.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = w < h ? 52 : 36; camera.updateProjectionMatrix(); if (typeof layoutMaps === 'function' && miniSize) layoutMaps(); };
  resize(); addEventListener('resize', resize);

  /* ---------- loop ---------- */
  const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), tmpV = new THREE.Vector3(), up = new CANNON.Vec3(), fwdV = new CANNON.Vec3();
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
    const kUp = keys.has('w') || keys.has('arrowup') || touch.y < -.25, kDown = keys.has('s') || keys.has('arrowdown') || touch.y > .35;
    const kL = keys.has('a') || keys.has('arrowleft'), kR = keys.has('d') || keys.has('arrowright');
    const hand = keys.has(' ') || touch.brake, boost = keys.has('shift') || touch.boost;
    chassis.quaternion.vmult(new CANNON.Vec3(0, 0, 1), fwdV);
    const speed = chassis.velocity.dot(fwdV);   // signed, forward > 0
    const absV = Math.abs(speed);
    const steerIn = touch.x ? -touch.x : (kL ? 1 : 0) - (kR ? 1 : 0);
    const maxSteer = THREE.MathUtils.lerp(.62, .22, Math.min(absV / 20, 1));
    steer += (steerIn * maxSteer - steer) * (1 - Math.exp(-dt * 10));
    vehicle.setSteeringValue(steer, 0); vehicle.setSteeringValue(steer, 1);
    const topV = boost ? 24 : 15;
    let force = 0;
    if (kUp) force = absV < topV || speed < 0 ? (boost ? 1150 : 760) : 0;
    else if (kDown) force = speed > 1 ? 0 : (speed > -9 ? -520 : 0);   // reverse is capped at a crawl-ish 9
    const braking = kDown && speed > 1;
    for (let i = 0; i < 4; i++) { vehicle.applyEngineForce(-(i >= 2 ? force : force * .35), i); /* positive force pushes towards local -z */ vehicle.setBrake(braking ? 9 : (!kUp && !kDown ? .9 : 0), i); }
    if (hand) { vehicle.setBrake(5, 2); vehicle.setBrake(5, 3); }
    vehicle.wheelInfos[2].frictionSlip = vehicle.wheelInfos[3].frictionSlip = hand ? .95 : GRIP;

    world.step(1 / 60, dt, 4);

    // sync meshes
    car.position.copy(chassis.position); car.quaternion.copy(chassis.quaternion);
    for (let i = 0; i < 4; i++) { vehicle.updateWheelTransform(i); const t = vehicle.wheelInfos[i].worldTransform; wheelMeshes[i].position.copy(t.position); wheelMeshes[i].quaternion.copy(t.quaternion); }
    for (const [m, b] of dynamic) { m.position.copy(b.position); m.quaternion.copy(b.quaternion); }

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
    if (up.y < .3 && absV < 2) { flipT += dt; if (flipT > 1.4) { flipT = 0; reset(); } } else flipT = 0;
    if (chassis.position.y < -5) reset(true);

    // pads
    let near = null;
    for (const p of pads) { const d = Math.hypot(chassis.position.x - p.x, chassis.position.z - p.z), on = d < padR;
      p.ring.material.opacity += ((on ? 1 : .55) - p.ring.material.opacity) * (1 - Math.exp(-dt * 10));
      p.disc.material.opacity += ((on ? .32 : .08) - p.disc.material.opacity) * (1 - Math.exp(-dt * 10));
      if (on) near = p; }
    if (near !== activePad) {
      activePad = near;
      prompt.classList.toggle('on', !!near);
      if (near) sfx('pad');
      if (near) prompt.innerHTML = `<b>${near.name}</b><span>${near.hint}</span><kbd>Enter</kbd>`;
    }

    // the 100 m strip
    const inLane = Math.abs(chassis.position.z - STRIP.z) < STRIP.w / 2 + .6, cx = chassis.position.x;
    if (!run && inLane && cx > STRIP.x0 && cx < STRIP.x0 + 1.5 && chassis.velocity.x > 0) { run = { t: 0, back: 0, n: 0 }; timerEl.classList.add('on'); sfx('beep'); }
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

    // goal
    goalCool -= dt;
    const bp = ball.position;
    if (goalCool <= 0 && bp.x > GOAL.x + .15 && bp.x < GOAL.x + GOAL.d && Math.abs(bp.z - GOAL.z) < GOAL.w / 2 && bp.y < GOAL.h) {
      goals++; goalCool = 3; sfx('whistle'); sfx('cheer');
      if (goals === 3) { findEgg('hat', '解锁巴萨涂装，按 P 切换'); applyPaint('barca'); paintBtn.hidden = false; confetti(new THREE.Vector3(GOAL.x, 0, GOAL.z), [0xa50044, 0x004d98, 0xedbb00]); }
      else say(`进球！<small>第 ${goals} 个${goals < 3 ? '' : ''}</small>`);
      for (let i = 0; i < 24; i++) puff(new THREE.Vector3(GOAL.x + .4, .5 + Math.random(), GOAL.z + (Math.random() - .5) * GOAL.w), 1.4);
      setTimeout(() => { ball.position.copy(BALL0); ball.velocity.setZero(); ball.angularVelocity.setZero(); }, 1600);
    }
    if (bp.y < -3 || Math.abs(bp.x) > HALF + 2 || Math.abs(bp.z) > HALF + 2) { ball.position.copy(BALL0); ball.velocity.setZero(); }

    // the hidden record spins; drive over it for a Jay album's colours
    vinyl.rotation.y += dt * 1.6; vinylCool -= dt;
    if (vinylCool <= 0 && Math.hypot(chassis.position.x - VINYL.x, chassis.position.z - VINYL.z) < 1.8) {
      vinylCool = 4;
      const k = jayKeys.length ? jayKeys[Math.floor(Math.random() * jayKeys.length)] : null, a = k && hooks.albums[k];
      if (a) { const c = new THREE.Color(a.bg); bgTarget.copy(c.getHSL({}).l < .35 ? c.lerp(new THREE.Color(C.mint), .55) : c); }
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
      const rpm = Math.min(absV / 24, 1), t = audio.ctx.currentTime;
      audio.o1.frequency.setTargetAtTime(48 + rpm * 110 + (kUp ? 12 : 0), t, .08);
      audio.o2.frequency.setTargetAtTime(24.5 + rpm * 55, t, .08);
      audio.lp.frequency.setTargetAtTime(380 + rpm * 1400 + (kUp ? 300 : 0), t, .1);
      audio.g.gain.setTargetAtTime(.035 + rpm * .05 + (kUp ? .02 : 0), t, .1);
      audio.road.g.gain.setTargetAtTime(onGround ? rpm * .07 : 0, t, .15); audio.road.f.frequency.setTargetAtTime(180 + rpm * 900, t, .15);
      const sq = onGround && sliding && absV > 3; audio.skid.g.gain.setTargetAtTime(sq ? Math.min(.16, .04 + absV * .006) : 0, t, sq ? .04 : .09);
      audio.skid.f.frequency.setTargetAtTime(1400 + absV * 25, t, .1);
    }

    // camera: fixed angle, follows with lag and leads a little in the direction of travel
    const lead = tmpV.set(chassis.velocity.x, 0, chassis.velocity.z).multiplyScalar(.28).clampLength(0, 5);
    const target = new THREE.Vector3(chassis.position.x, 0, chassis.position.z).add(lead);
    const off = new THREE.Vector3(9, 13, 11).multiplyScalar(zoom * (camera.aspect < 1 ? 1.25 : 1));
    if (firstFrame) { camLook.copy(target); camPos.copy(target).add(off); firstFrame = false; }
    camLook.lerp(target, 1 - Math.exp(-dt * 4)); camPos.lerp(tmpV.copy(target).add(off), 1 - Math.exp(-dt * 3.2));
    camera.position.copy(camPos); camera.lookAt(camLook);
    sun.position.set(camLook.x + 12, 24, camLook.z + 6); sun.target.position.copy(camLook);

    // colour drift (music pad)
    bgCol.lerp(bgTarget, 1 - Math.exp(-dt * 3));   // the ground texture is mint, so tint it by bg / mint
    groundMesh.material.color.setRGB(Math.min(1, bgCol.r / MINT.r), Math.min(1, bgCol.g / MINT.g), Math.min(1, bgCol.b / MINT.b));

    lampK += ((lightsOn ? 1 : 0) - lampK) * (1 - Math.exp(-dt * 8));
    const L = car.userData.lamps;
    L.beamM.opacity = .55 * lampK; car.userData.beams.forEach(b => { b.visible = lampK > .02; });
    L.lightM.emissiveIntensity = .12 + 1.5 * lampK; lampHeadM.emissiveIntensity = .2 + 1.4 * lampK;
    for (const f of anims) f(dt, now / 1000);
    L.tailM.emissiveIntensity += (((kDown || hand) ? 1.8 : .3) - L.tailM.emissiveIntensity) * (1 - Math.exp(-dt * 14));
    if (toastT > 0) { toastT -= dt; if (toastT <= 0) toast.classList.remove('on'); }
    drawMap(mini, miniSize, false); if (mapOpen) drawMap(bigCv, bigSize, true);
    renderer.render(scene, camera);
  };
  raf = requestAnimationFrame(loop);
  say('WASD 或方向键开车<small>空格漂移 · Shift 加速 · R 复位</small>', 3200);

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
