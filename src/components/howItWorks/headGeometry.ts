import * as THREE from 'three';

export interface HeadRig {
  group: THREE.Group;
  skinMaterial: THREE.MeshPhysicalMaterial;
  skinUniforms: {
    uCutawayAmount: { value: number };
    uPulseStrength: { value: number };
    uOpacity: { value: number };
    uLightLevel: { value: number };
  };
  arteryMaterial: THREE.ShaderMaterial;
  veinMaterial: THREE.ShaderMaterial;
  vesselGroup: THREE.Group;
  roiGroup: THREE.Group;
  roiPatches: THREE.Mesh[];
  landmarkDots: THREE.Group;
  leftEye: THREE.Group;
  rightEye: THREE.Group;
  jawHint: THREE.Mesh;
  surfacePoint: (x: number, y: number, offset?: number) => THREE.Vector3;
  dispose: () => void;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function gauss2(dx: number, dy: number, sx: number, sy: number): number {
  return Math.exp(-(dx * dx) / (2 * sx * sx) - (dy * dy) / (2 * sy * sy));
}

function gauss1(d: number, s: number): number {
  return Math.exp(-(d * d) / (2 * s * s));
}

/**
 * Evaluate the base cranial-facial cross-section radii (rx, rzFront, rzBack)
 * at height y ∈ [-0.94, +0.94].
 */
function headProfileAtY(y: number): { rx: number; rzFront: number; rzBack: number } {
  // Smooth head envelope for y in [-0.52, +0.94]
  const hNorm = clamp((y + 0.52) / 1.46, 0, 1);
  // Elliptical dome profile
  const dome = Math.sqrt(Math.max(0.0001, 1 - Math.pow(hNorm * 2 - 1, 2)));

  // Anatomical width profile: wider at parietal cranium, narrower at jaw/chin
  const parietalBoost = 0.08 * gauss1(y - 0.38, 0.28);
  const templeInset = -0.025 * gauss1(y - 0.22, 0.11);
  const zygomaBoost = 0.045 * gauss1(y - 0.01, 0.14);
  const jawTaper = smoothstep(-0.08, -0.52, y);
  const headRx = (0.50 * dome + parietalBoost + templeInset + zygomaBoost) * (1 - 0.28 * jawTaper);

  // Anterior depth: fuller forehead & cheeks, tapers cleanly toward chin
  const foreheadCurve = 0.04 * gauss1(y - 0.42, 0.22);
  const chinShape = 0.055 * gauss1(y + 0.40, 0.12);
  const headRzFront = Math.max(0.02, 0.58 * Math.pow(dome, 0.85) + foreheadCurve + chinShape);

  // Posterior depth: occipital bulge higher up, tucks cleanly into neck below
  const occiput = 0.14 * gauss1(y - 0.26, 0.32);
  const backTuck = smoothstep(0.02, -0.50, y);
  const headRzBack = Math.max(0.02, (0.58 * dome + occiput) * (1 - 0.45 * backTuck));

  // Neck + clavicular base below y = -0.38
  const neckBlend = smoothstep(-0.34, -0.56, y);
  const shoulderFlare = Math.pow(smoothstep(-0.62, -0.94, y), 1.65);
  const neckRx = 0.235 + 0.02 * gauss1(y + 0.58, 0.14) + 0.42 * shoulderFlare;
  const neckRzFront = 0.225 + 0.10 * shoulderFlare;
  const neckRzBack = 0.245 + 0.16 * shoulderFlare;

  return {
    rx: THREE.MathUtils.lerp(headRx, neckRx, neckBlend),
    rzFront: THREE.MathUtils.lerp(headRzFront, neckRzFront, neckBlend),
    rzBack: THREE.MathUtils.lerp(headRzBack, neckRzBack, neckBlend),
  };
}

/**
 * Evaluate continuous facial anatomical displacements along the front surface.
 * Uses symmetric bilateral Gaussians for believable smooth contours.
 */
function facialDisplacement(x: number, y: number, frontMask: number): number {
  if (frontMask <= 0.001) return 0;

  const ax = Math.abs(x);
  let d = 0;

  // Frontal bone / forehead smoothness & subtle eminences
  d += 0.026 * gauss2(ax - 0.16, y - 0.40, 0.16, 0.13);

  // Supraorbital brow ridges & slight glabella dip
  d += 0.036 * gauss2(ax - 0.20, y - 0.245, 0.14, 0.042);
  d -= 0.010 * gauss2(x, y - 0.235, 0.045, 0.038);

  // Orbital sockets (realistic concave recesses for embedded eyes)
  d -= 0.072 * gauss2(ax - 0.205, y - 0.135, 0.095, 0.068);
  // Subtle upper & lower eyelid contours
  d += 0.026 * gauss2(ax - 0.202, y - 0.174, 0.078, 0.022);
  d += 0.020 * gauss2(ax - 0.202, y - 0.095, 0.076, 0.020);

  // Nose bridge, dorsum, tip, alae (nostril wings), and recessed nostrils
  const nasionDip = -0.022 * gauss2(x, y - 0.155, 0.048, 0.036);
  const bridge = 0.065 * gauss2(x, y - 0.06, 0.042, 0.085);
  const dorsum = 0.118 * gauss2(x, y + 0.015, 0.045, 0.075);
  const tip = 0.105 * gauss2(x, y + 0.068, 0.056, 0.044);
  const alae = 0.062 * gauss2(ax - 0.076, y + 0.082, 0.042, 0.032);
  const nostrilCut = -0.036 * gauss2(ax - 0.048, y + 0.106, 0.022, 0.014);
  d += nasionDip + bridge + dorsum + tip + alae + nostrilCut;

  // Zygomatic cheekbones (malar prominence sweeping toward ears)
  d += 0.052 * gauss2(ax - 0.28, y - 0.01, 0.13, 0.085);
  // Gentle under-cheek taper for natural mid-face planes
  d -= 0.024 * gauss2(ax - 0.31, y + 0.19, 0.11, 0.095);
  // Soft nasolabial fold
  d -= 0.011 * gauss2(ax - (0.115 + (0.04 - y) * 0.26), y + 0.18, 0.026, 0.085);

  // Philtrum & upper/lower lips (Cupid's bow contour)
  d -= 0.008 * gauss2(x, y + 0.155, 0.020, 0.032);
  const upperLip = 0.048 * gauss2(x, y + 0.215, 0.105, 0.026);
  const cupid = -0.010 * gauss2(x, y + 0.200, 0.022, 0.015);
  const oralFissure = -0.026 * gauss2(x, y + 0.244, 0.112, 0.012);
  const lowerLip = 0.044 * gauss2(x, y + 0.278, 0.095, 0.028);
  const mentolabial = -0.020 * gauss2(x, y + 0.330, 0.090, 0.026);
  d += upperLip + cupid + oralFissure + lowerLip + mentolabial;

  // Chin prominence (mental protuberance)
  d += 0.052 * gauss2(x, y + 0.405, 0.095, 0.068);

  // Subtle jaw angle (gonion)
  d += 0.024 * gauss2(ax - 0.315, y + 0.32, 0.085, 0.075);

  // Neck sternocleidomastoid subtle ridges
  if (y < -0.45) {
    const neckY = y + 0.68;
    d += 0.015 * gauss2(ax - (0.14 - neckY * 0.18), neckY, 0.042, 0.16);
    // Adam's apple / larynx mild contour
    d += 0.012 * gauss2(x, y + 0.62, 0.038, 0.045);
  }

  return d * frontMask;
}

/**
 * Evaluate exact 3D head surface position given lateral x and vertical y
 * on the anterior face hemisphere, plus optional normal offset.
 */
function sampleFrontFacePoint(x: number, y: number, offset = 0): THREE.Vector3 {
  const { rx, rzFront } = headProfileAtY(y);
  const nx = clamp(x / Math.max(0.05, rx), -0.96, 0.96);
  const baseZ = Math.sqrt(Math.max(0.001, 1 - nx * nx)) * rzFront;
  const frontMask = smoothstep(-0.08, 0.35, baseZ / Math.max(0.05, rzFront));
  const disp = facialDisplacement(x, y, frontMask);
  const rLen = Math.hypot(nx, 0.05, Math.sqrt(Math.max(0.001, 1 - nx * nx)));
  return new THREE.Vector3(
    x + (nx / rLen) * offset,
    y,
    baseZ + disp + (Math.sqrt(Math.max(0.001, 1 - nx * nx)) / rLen) * offset
  );
}

/**
 * Generate procedural high-resolution PBR skin textures (albedo, bump, roughness).
 */
function createSkinTextures(): {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
} {
  const w = 1024;
  const h = 1024;

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = w;
  albedoCanvas.height = h;
  const actx = albedoCanvas.getContext('2d')!;

  // Base warm-neutral skin tone matching ChromaSight's (190, 150, 130) baseline
  actx.fillStyle = '#CBA089';
  actx.fillRect(0, 0, w, h);

  // Subtle vertical anatomical warmth gradient (slightly warmer forehead/midface, softer jaw/neck)
  const vGrad = actx.createLinearGradient(0, 0, 0, h);
  vGrad.addColorStop(0.0, 'rgba(182, 136, 114, 0.35)');
  vGrad.addColorStop(0.32, 'rgba(210, 166, 142, 0.28)');
  vGrad.addColorStop(0.55, 'rgba(202, 156, 132, 0.12)');
  vGrad.addColorStop(0.75, 'rgba(176, 136, 118, 0.22)');
  vGrad.addColorStop(1.0, 'rgba(164, 128, 112, 0.34)');
  actx.fillStyle = vGrad;
  actx.fillRect(0, 0, w, h);

  // Front face corresponds to u ≈ 0.50 (theta = 0 faces +Z)
  const paintBlush = (u: number, v: number, rx: number, ry: number, color: string) => {
    actx.save();
    actx.translate(u * w, v * h);
    actx.scale(1, ry / rx);
    const g = actx.createRadialGradient(0, 0, 2, 0, 0, rx * w);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    actx.fillStyle = g;
    actx.beginPath();
    actx.arc(0, 0, rx * w, 0, Math.PI * 2);
    actx.fill();
    actx.restore();
  };

  // Rosy cheek warmth
  paintBlush(0.425, 0.49, 0.055, 0.05, 'rgba(206, 112, 102, 0.26)');
  paintBlush(0.575, 0.49, 0.055, 0.05, 'rgba(206, 112, 102, 0.26)');
  // Warm nose tip
  paintBlush(0.5, 0.535, 0.025, 0.022, 'rgba(198, 108, 96, 0.22)');
  // Forehead faint sheen tone
  paintBlush(0.5, 0.30, 0.08, 0.055, 'rgba(224, 184, 160, 0.22)');
  // Soft cool under-eye shadows
  paintBlush(0.445, 0.445, 0.032, 0.015, 'rgba(124, 106, 128, 0.16)');
  paintBlush(0.555, 0.445, 0.032, 0.015, 'rgba(124, 106, 128, 0.16)');
  // Soft natural lip pigment (around y = -0.245 -> v ≈ 0.63)
  paintBlush(0.5, 0.625, 0.036, 0.016, 'rgba(176, 86, 88, 0.55)');
  paintBlush(0.5, 0.642, 0.031, 0.014, 'rgba(182, 92, 94, 0.48)');
  // Subtle facial contour shade below jaw
  paintBlush(0.5, 0.755, 0.14, 0.055, 'rgba(116, 84, 72, 0.24)');

  // Fine organic skin grain & freckles
  let seed = 918273;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 6500; i++) {
    const px = rand() * w;
    const py = rand() * h;
    const r = 0.6 + rand() * 1.4;
    const alpha = 0.018 + rand() * 0.03;
    actx.fillStyle = rand() > 0.45 ? `rgba(142, 98, 82, ${alpha})` : `rgba(232, 198, 178, ${alpha})`;
    actx.fillRect(px, py, r, r);
  }

  // Bump / micro-pore map
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = 512;
  bumpCanvas.height = 512;
  const bctx = bumpCanvas.getContext('2d')!;
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 16000; i++) {
    const px = rand() * 512;
    const py = rand() * 512;
    const shade = 100 + Math.floor(rand() * 58);
    bctx.fillStyle = `rgb(${shade},${shade},${shade})`;
    bctx.fillRect(px, py, 1.3, 1.3);
  }

  // Roughness map (lower roughness = slight natural skin sheen on forehead & nose T-zone)
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = 512;
  roughCanvas.height = 512;
  const rctx = roughCanvas.getContext('2d')!;
  rctx.fillStyle = 'rgb(154, 154, 154)'; // ~0.60 matte baseline
  rctx.fillRect(0, 0, 512, 512);
  const paintGloss = (u: number, v: number, rad: number, val: number) => {
    const g = rctx.createRadialGradient(u * 512, v * 512, 2, u * 512, v * 512, rad * 512);
    g.addColorStop(0, `rgba(${val},${val},${val},0.65)`);
    g.addColorStop(1, 'rgba(154,154,154,0)');
    rctx.fillStyle = g;
    rctx.fillRect(0, 0, 512, 512);
  };
  paintGloss(0.5, 0.31, 0.08, 96); // Forehead T-zone
  paintGloss(0.5, 0.49, 0.032, 90); // Nose bridge
  paintGloss(0.43, 0.49, 0.045, 118); // Left malar sheen
  paintGloss(0.57, 0.49, 0.045, 118); // Right malar sheen
  paintGloss(0.5, 0.635, 0.04, 82); // Lips slight sheen

  const albedo = new THREE.CanvasTexture(albedoCanvas);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;

  const bump = new THREE.CanvasTexture(bumpCanvas);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;

  const roughness = new THREE.CanvasTexture(roughCanvas);
  roughness.wrapS = THREE.RepeatWrapping;

  return { albedo, bump, roughness };
}

/**
 * Procedural realistic eyeball texture (sclera, limbal ring, radial iris fibers, pupil).
 */
function createIrisTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  // Soft ivory sclera
  ctx.fillStyle = '#F2EFEA';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle scleral corner warmth
  const edge = ctx.createRadialGradient(256, 256, 90, 256, 256, 256);
  edge.addColorStop(0, 'rgba(255,255,255,0)');
  edge.addColorStop(1, 'rgba(218,186,178,0.45)');
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, 512, 512);

  // Iris centered on UV front
  const cx = 256;
  const cy = 256;
  const irisR = 88;

  // Limbal ring
  ctx.fillStyle = '#252B36';
  ctx.beginPath();
  ctx.arc(cx, cy, irisR + 4, 0, Math.PI * 2);
  ctx.fill();

  // Warm hazel-brown iris gradient
  const ig = ctx.createRadialGradient(cx, cy, 24, cx, cy, irisR);
  ig.addColorStop(0, '#4B3624');
  ig.addColorStop(0.45, '#5D4832');
  ig.addColorStop(0.85, '#3E3328');
  ig.addColorStop(1, '#252B36');
  ctx.fillStyle = ig;
  ctx.beginPath();
  ctx.arc(cx, cy, irisR, 0, Math.PI * 2);
  ctx.fill();

  // Radial iris fibers
  ctx.save();
  ctx.translate(cx, cy);
  for (let i = 0; i < 96; i++) {
    const a = (i / 96) * Math.PI * 2;
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(138,108,74,0.32)' : 'rgba(42,30,22,0.30)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 32, Math.sin(a) * 32);
    ctx.lineTo(Math.cos(a) * (irisR - 4), Math.sin(a) * (irisR - 4));
    ctx.stroke();
  }
  ctx.restore();

  // Pupil
  ctx.fillStyle = '#0B0D12';
  ctx.beginPath();
  ctx.arc(cx, cy, 34, 0, Math.PI * 2);
  ctx.fill();

  // Subtle studio catchlight
  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  ctx.beginPath();
  ctx.arc(cx - 22, cy - 22, 10, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Build the sculpted human head BufferGeometry (smooth high-resolution parametric mesh).
 */
function buildSculptedHeadGeometry(): THREE.BufferGeometry {
  const segU = 96;
  const segV = 92;
  const yMin = -0.94;
  const yMax = 0.94;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    // Slight cosine clustering near crown & jaw for crisp detail
    const y = THREE.MathUtils.lerp(yMax, yMin, v);
    const { rx, rzFront, rzBack } = headProfileAtY(y);

    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      // u = 0.5 -> theta = 0 (+Z face front)
      const theta = (u - 0.5) * Math.PI * 2;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      const rz = cosT >= 0 ? rzFront : rzBack;
      const x = sinT * rx;
      let z = cosT * rz;

      // Apply smooth anatomical facial features on anterior side
      const frontMask = smoothstep(-0.06, 0.36, cosT);
      const disp = facialDisplacement(x, y, frontMask);

      // Push outward gently along radial XZ vector
      const radialLen = Math.hypot(sinT, cosT) || 1;
      const px = x + (sinT / radialLen) * disp * 0.25;
      z += (cosT / radialLen) * disp;

      positions.push(px, y, z);
      uvs.push(u, 1 - v);
    }
  }

  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * (segU + 1) + iu;
      const b = a + 1;
      const c = (iv + 1) * (segU + 1) + iu;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Create a smooth conformed patch mesh directly hugged to the sculpted face surface.
 */
function buildConformedPatch(
  xMin: number,
  xMax: number,
  yMin: number,
  yMax: number,
  segsX = 16,
  segsY = 10,
  offset = 0.011
): { mesh: THREE.Mesh; border: THREE.LineLoop } {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iy = 0; iy <= segsY; iy++) {
    const ty = iy / segsY;
    const y = THREE.MathUtils.lerp(yMin, yMax, ty);
    for (let ix = 0; ix <= segsX; ix++) {
      const tx = ix / segsX;
      const x = THREE.MathUtils.lerp(xMin, xMax, tx);
      const p = sampleFrontFacePoint(x, y, offset);
      positions.push(p.x, p.y, p.z);
      uvs.push(tx, ty);
    }
  }

  for (let iy = 0; iy < segsY; iy++) {
    for (let ix = 0; ix < segsX; ix++) {
      const a = iy * (segsX + 1) + ix;
      const b = a + 1;
      const c = (iy + 1) * (segsX + 1) + ix;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();

  // Crisp instrumentation grid canvas texture
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgba(229, 72, 106, 0.24)';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.lineWidth = 1.5;
  for (let gx = 32; gx < 256; gx += 32) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, 128);
    ctx.stroke();
  }
  for (let gy = 32; gy < 128; gy += 32) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(256, gy);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;

  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geom, mat);

  // Border loop hugging the surface
  const loopPts: THREE.Vector3[] = [];
  for (let ix = 0; ix <= segsX; ix++) {
    loopPts.push(sampleFrontFacePoint(THREE.MathUtils.lerp(xMin, xMax, ix / segsX), yMin, offset + 0.002));
  }
  for (let iy = 1; iy <= segsY; iy++) {
    loopPts.push(sampleFrontFacePoint(xMax, THREE.MathUtils.lerp(yMin, yMax, iy / segsY), offset + 0.002));
  }
  for (let ix = segsX - 1; ix >= 0; ix--) {
    loopPts.push(sampleFrontFacePoint(THREE.MathUtils.lerp(xMin, xMax, ix / segsX), yMax, offset + 0.002));
  }
  for (let iy = segsY - 1; iy >= 0; iy--) {
    loopPts.push(sampleFrontFacePoint(xMin, THREE.MathUtils.lerp(yMin, yMax, iy / segsY), offset + 0.002));
  }
  const borderGeom = new THREE.BufferGeometry().setFromPoints(loopPts);
  const borderMat = new THREE.LineBasicMaterial({ color: '#E5486A', transparent: true, opacity: 0.95 });
  const border = new THREE.LineLoop(borderGeom, borderMat);

  return { mesh, border };
}

/**
 * Custom GLSL shader driving fluid arterial pulse wave propagation along vessels
 * synchronized continuously to the cardiac cycle (systolic peak + dicrotic notch).
 */
function createBloodVesselMaterial(isArtery: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPulsePhase: { value: 0 },
      uOpacity: { value: 0.95 },
      uBaseColor: { value: new THREE.Color(isArtery ? '#9E1428' : '#2C3F6E') },
      uPeakColor: { value: new THREE.Color(isArtery ? '#FF3A5C' : '#4E6FB8') },
      uFlowSpeed: { value: isArtery ? 1.0 : 0.45 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uPulsePhase;
      uniform float uOpacity;
      uniform vec3 uBaseColor;
      uniform vec3 uPeakColor;
      uniform float uFlowSpeed;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;

      void main() {
        // Propagating cardiac wave from neck origin (uv.x = 0) to capillary tips (uv.x = 1)
        float phase = uPulsePhase - vUv.x * 5.2 * uFlowSpeed;
        float systolic = pow(max(0.0, sin(phase)), 3.2);
        float dicrotic = 0.38 * pow(max(0.0, sin(phase - 1.15)), 5.0);
        float wave = clamp(systolic + dicrotic, 0.0, 1.0);

        // Soft glossy cylindrical shading
        vec3 n = normalize(vNormal);
        vec3 v = normalize(vViewPos);
        vec3 l = normalize(vec3(0.4, 0.7, 1.0));
        float diff = 0.42 + 0.58 * max(0.0, dot(n, l));
        float rim = pow(1.0 - max(0.0, dot(n, v)), 2.5);
        float spec = pow(max(0.0, dot(reflect(-l, n), v)), 22.0);

        vec3 col = mix(uBaseColor, uPeakColor, 0.25 + 0.75 * wave);
        col *= diff;
        col += uPeakColor * (wave * 0.45 + rim * 0.22);
        col += vec3(1.0, 0.92, 0.92) * spec * 0.35;

        gl_FragColor = vec4(col, uOpacity);
      }
    `,
    transparent: true,
    depthWrite: true,
  });
}

/**
 * Build organically branching facial arteries & companion veins anchored just inside
 * the anatomical left (+X) hemiface, forehead arcade, and cheek capillary beds.
 */
function buildFacialVessels(
  arteryMat: THREE.ShaderMaterial,
  veinMat: THREE.ShaderMaterial
): THREE.Group {
  const group = new THREE.Group();

  const addVessel = (
    coords: Array<[number, number, number]>,
    radiusStart: number,
    mat: THREE.ShaderMaterial,
    tubularSegs = 28,
    radialSegs = 8
  ) => {
    const pts = coords.map(([x, y, off]) => sampleFrontFacePoint(x, y, off));
    const curve = new THREE.CatmullRomCurve3(pts);
    const geom = new THREE.TubeGeometry(curve, tubularSegs, radiusStart, radialSegs, false);

    // Gently taper tube radius from trunk to distal capillary tips
    const pos = geom.attributes.position;
    const norm = geom.attributes.normal;
    const ringStride = radialSegs + 1;
    for (let i = 0; i <= tubularSegs; i++) {
      const t = i / tubularSegs;
      const center = curve.getPointAt(t);
      const scale = THREE.MathUtils.lerp(1.0, 0.34, t);
      for (let j = 0; j <= radialSegs; j++) {
        const idx = i * ringStride + j;
        const vx = pos.getX(idx) - center.x;
        const vy = pos.getY(idx) - center.y;
        const vz = pos.getZ(idx) - center.z;
        pos.setXYZ(idx, center.x + vx * scale, center.y + vy * scale, center.z + vz * scale);
        void norm;
      }
    }
    geom.computeVertexNormals();
    const mesh = new THREE.Mesh(geom, mat);
    group.add(mesh);
  };

  // --- Major arterial branches on anatomical left (+X, visible in cutaway) ---
  // Facial artery ascending from carotid in neck across jaw -> mouth -> nasolabial -> angular artery
  addVessel(
    [
      [0.14, -0.86, -0.012],
      [0.17, -0.62, -0.010],
      [0.24, -0.44, -0.010],
      [0.23, -0.29, -0.010],
      [0.17, -0.18, -0.009],
      [0.115, -0.04, -0.009],
      [0.095, 0.11, -0.009],
      [0.115, 0.27, -0.009],
    ],
    0.0135,
    arteryMat
  );

  // Superficial temporal artery ascending near ear -> temple -> forehead
  addVessel(
    [
      [0.19, -0.82, -0.014],
      [0.29, -0.52, -0.014],
      [0.42, -0.18, -0.013],
      [0.45, 0.08, -0.011],
      [0.40, 0.30, -0.010],
      [0.24, 0.44, -0.009],
      [0.07, 0.49, -0.009],
    ],
    0.012,
    arteryMat
  );

  // Forehead supraorbital & supratrochlear twigs across the forehead ROI patch
  addVessel(
    [
      [0.115, 0.27, -0.009],
      [0.11, 0.38, -0.008],
      [0.08, 0.49, -0.008],
      [0.03, 0.57, -0.008],
    ],
    0.0075,
    arteryMat,
    18
  );
  addVessel(
    [
      [0.115, 0.27, -0.009],
      [0.18, 0.36, -0.008],
      [0.22, 0.47, -0.008],
      [0.20, 0.56, -0.008],
    ],
    0.0068,
    arteryMat,
    18
  );
  addVessel(
    [
      [0.24, 0.44, -0.009],
      [0.16, 0.50, -0.008],
      [0.06, 0.53, -0.008],
    ],
    0.0055,
    arteryMat,
    14
  );

  // Transverse facial & cheek capillary fan feeding the exact cheek ROI patch
  addVessel(
    [
      [0.42, -0.02, -0.010],
      [0.33, 0.01, -0.009],
      [0.24, 0.00, -0.008],
      [0.15, -0.03, -0.008],
    ],
    0.0082,
    arteryMat,
    18
  );
  addVessel(
    [
      [0.33, 0.01, -0.009],
      [0.29, -0.08, -0.008],
      [0.24, -0.16, -0.008],
    ],
    0.0058,
    arteryMat,
    14
  );
  addVessel(
    [
      [0.23, -0.22, -0.009],
      [0.29, -0.14, -0.008],
      [0.35, -0.07, -0.008],
    ],
    0.006,
    arteryMat,
    14
  );
  addVessel(
    [
      [0.17, -0.18, -0.009],
      [0.22, -0.08, -0.008],
      [0.26, 0.03, -0.008],
    ],
    0.0052,
    arteryMat,
    14
  );

  // Upper & lower labial twigs
  addVessel(
    [
      [0.19, -0.23, -0.009],
      [0.10, -0.21, -0.008],
      [0.02, -0.215, -0.008],
    ],
    0.006,
    arteryMat,
    12
  );
  addVessel(
    [
      [0.23, -0.29, -0.010],
      [0.12, -0.29, -0.008],
      [0.02, -0.28, -0.008],
    ],
    0.0055,
    arteryMat,
    12
  );

  // Fine branching capillaries across cheek and forehead (anatomical realism)
  const twigs: Array<Array<[number, number, number]>> = [
    [[0.22, 0.00, -0.007], [0.20, 0.05, -0.007], [0.16, 0.07, -0.007]],
    [[0.28, -0.06, -0.007], [0.33, -0.10, -0.007], [0.36, -0.15, -0.007]],
    [[0.18, 0.36, -0.007], [0.13, 0.42, -0.007], [0.10, 0.47, -0.007]],
    [[0.28, 0.39, -0.007], [0.31, 0.45, -0.007], [0.27, 0.51, -0.007]],
    [[0.26, -0.03, -0.007], [0.21, -0.02, -0.007], [0.17, -0.06, -0.007]],
    [[0.34, 0.02, -0.007], [0.36, 0.09, -0.007], [0.33, 0.14, -0.007]],
  ];
  for (const t of twigs) {
    addVessel(t, 0.0036, arteryMat, 12, 6);
  }

  // Companion venous return vessels (deep muted blue-indigo beside major trunks)
  addVessel(
    [
      [0.115, -0.86, -0.015],
      [0.145, -0.62, -0.013],
      [0.21, -0.43, -0.013],
      [0.26, -0.25, -0.012],
      [0.20, -0.10, -0.011],
      [0.14, 0.08, -0.011],
      [0.14, 0.28, -0.011],
    ],
    0.011,
    veinMat
  );
  addVessel(
    [
      [0.44, -0.14, -0.014],
      [0.42, 0.12, -0.012],
      [0.37, 0.32, -0.011],
      [0.21, 0.46, -0.010],
    ],
    0.0095,
    veinMat
  );

  // Subtle mirror arterial feeder on anatomical right (-X) visible when rotating
  addVessel(
    [
      [-0.14, -0.86, -0.015],
      [-0.18, -0.58, -0.014],
      [-0.24, -0.34, -0.013],
      [-0.18, -0.14, -0.012],
      [-0.12, 0.08, -0.012],
      [-0.11, 0.30, -0.012],
    ],
    0.010,
    arteryMat
  );

  return group;
}

/**
 * Construct a single sculpted external ear (pinna).
 */
function buildEar(side: 1 | -1, mat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const outer = new THREE.Mesh(
    new THREE.TorusGeometry(0.11, 0.036, 12, 24, Math.PI * 1.45),
    mat
  );
  outer.scale.set(0.75, 1.25, 0.62);
  outer.rotation.z = side === 1 ? -Math.PI * 0.28 : Math.PI * 0.85;
  outer.rotation.y = side === 1 ? Math.PI * 0.38 : -Math.PI * 0.38;
  g.add(outer);

  const lobe = new THREE.Mesh(new THREE.SphereGeometry(0.055, 14, 12), mat);
  lobe.scale.set(0.55, 0.88, 0.55);
  lobe.position.set(0, -0.11, -0.01);
  g.add(lobe);

  g.position.set(side * 0.50, 0.04, -0.04);
  return g;
}

/**
 * Build the complete anatomical 3D head rig with PBR skin, translucent cutaway shader,
 * branching pulsing blood vessels, realistic eyes, hair cap, brows, ears, and ROI patches.
 */
export function createHeadRig(): HeadRig {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const textures = createSkinTextures();
  disposables.push(textures.albedo, textures.bump, textures.roughness);

  const skinUniforms = {
    uCutawayAmount: { value: 0 },
    uPulseStrength: { value: 0 },
    uOpacity: { value: 1 },
    uLightLevel: { value: 1 },
  };

  // Physically based skin material enhanced with smooth hemifacial cutaway & subtle pulse tint
  const skinMaterial = new THREE.MeshPhysicalMaterial({
    map: textures.albedo,
    bumpMap: textures.bump,
    bumpScale: 0.0045,
    roughnessMap: textures.roughness,
    roughness: 0.88,
    metalness: 0.0,
    sheen: 0.28,
    sheenRoughness: 0.72,
    sheenColor: new THREE.Color('#FFD9C8'),
    clearcoat: 0.08,
    clearcoatRoughness: 0.55,
    transparent: true,
    opacity: 1.0,
    side: THREE.FrontSide,
  });

  skinMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uCutawayAmount = skinUniforms.uCutawayAmount;
    shader.uniforms.uPulseStrength = skinUniforms.uPulseStrength;
    shader.uniforms.uOpacity = skinUniforms.uOpacity;
    shader.uniforms.uLightLevel = skinUniforms.uLightLevel;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec3 vHeadLocalPos;
        `
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        vHeadLocalPos = position;
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform float uCutawayAmount;
        uniform float uPulseStrength;
        uniform float uOpacity;
        uniform float uLightLevel;
        varying vec3 vHeadLocalPos;
        `
      )
      .replace(
        '#include <dithering_fragment>',
        /* glsl */ `
        // Subtle green-light absorption pulse modulation (exaggerated when active)
        vec3 pulseTint = vec3(1.0 + uPulseStrength * 0.055, 1.0 - uPulseStrength * 0.085, 1.0 - uPulseStrength * 0.035);
        gl_FragColor.rgb *= pulseTint;

        // Smooth curved hemifacial translucent cutaway window on anatomical left (+X)
        float cx = vHeadLocalPos.x - 0.24;
        float cy = (vHeadLocalPos.y - 0.08) * 0.80;
        float cz = smoothstep(-0.08, 0.14, vHeadLocalPos.z);
        float dist = length(vec2(cx, cy)) / 0.34;
        float windowMask = (1.0 - smoothstep(0.66, 1.0, dist)) * cz;
        float rimMask = smoothstep(0.62, 0.80, dist) * (1.0 - smoothstep(0.84, 1.02, dist)) * cz;

        // Soft luminous edge ring along the cutaway reveal
        gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.90, 0.28, 0.42), rimMask * uCutawayAmount * 0.42);

        float alpha = uOpacity * (1.0 - windowMask * uCutawayAmount * 0.82);
        gl_FragColor.a = alpha;
        #include <dithering_fragment>
        `
      );
  };
  disposables.push(skinMaterial);

  const headGeom = buildSculptedHeadGeometry();
  disposables.push(headGeom);
  const headMesh = new THREE.Mesh(headGeom, skinMaterial);
  headMesh.castShadow = true;
  headMesh.receiveShadow = true;
  group.add(headMesh);

  // Subtle ears matching skin tone
  group.add(buildEar(-1, skinMaterial));
  group.add(buildEar(1, skinMaterial));

  // Branching vascular tree inside the face
  const arteryMaterial = createBloodVesselMaterial(true);
  const veinMaterial = createBloodVesselMaterial(false);
  disposables.push(arteryMaterial, veinMaterial);
  const vesselGroup = buildFacialVessels(arteryMaterial, veinMaterial);
  group.add(vesselGroup);

  // Realistic embedded eyeballs
  const irisTex = createIrisTexture();
  disposables.push(irisTex);
  const eyeGeom = new THREE.SphereGeometry(0.068, 28, 24);
  disposables.push(eyeGeom);
  const eyeMat = new THREE.MeshPhysicalMaterial({
    map: irisTex,
    roughness: 0.08,
    metalness: 0.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
  });
  disposables.push(eyeMat);

  const makeEye = (side: -1 | 1) => {
    const eg = new THREE.Group();
    const ball = new THREE.Mesh(eyeGeom, eyeMat);
    // Rotate sphere so UV center faces +Z directly
    ball.rotation.y = -Math.PI / 2;
    eg.add(ball);
    eg.position.set(side * 0.198, 0.135, 0.435);
    return eg;
  };
  const leftEye = makeEye(-1);
  const rightEye = makeEye(1);
  group.add(leftEye, rightEye);

  // Sculpted natural hair cap hugging cranial vault (keeps forehead ROI unobstructed)
  const hairGeom = new THREE.SphereGeometry(0.575, 48, 36, 0, Math.PI * 2, 0, Math.PI * 0.57);
  disposables.push(hairGeom);
  const hairMat = new THREE.MeshStandardMaterial({
    color: '#2B2626',
    roughness: 0.88,
    metalness: 0.02,
  });
  disposables.push(hairMat);
  const hairMesh = new THREE.Mesh(hairGeom, hairMat);
  hairMesh.scale.set(0.99, 1.08, 1.15);
  hairMesh.position.set(0, 0.31, -0.065);
  hairMesh.rotation.x = -0.26;
  hairMesh.castShadow = true;
  group.add(hairMesh);

  // Subtle eyebrows above supraorbital ridges
  const browMat = new THREE.MeshStandardMaterial({ color: '#332A27', roughness: 0.9 });
  disposables.push(browMat);
  for (const side of [-1, 1] as const) {
    const curve = new THREE.CatmullRomCurve3([
      sampleFrontFacePoint(side * 0.08, 0.242, 0.008),
      sampleFrontFacePoint(side * 0.19, 0.262, 0.008),
      sampleFrontFacePoint(side * 0.30, 0.242, 0.008),
    ]);
    const bg = new THREE.TubeGeometry(curve, 12, 0.014, 6, false);
    disposables.push(bg);
    const bm = new THREE.Mesh(bg, browMat);
    bm.scale.set(1, 0.65, 0.65);
    group.add(bm);
  }

  // Subtle jaw / mouth articulation hint for the "talking" scenario
  const jawGeom = new THREE.CapsuleGeometry(0.055, 0.09, 6, 12);
  disposables.push(jawGeom);
  const jawMat = new THREE.MeshBasicMaterial({ color: '#5A3133', transparent: true, opacity: 0.0 });
  disposables.push(jawMat);
  const jawHint = new THREE.Mesh(jawGeom, jawMat);
  jawHint.rotation.z = Math.PI / 2;
  jawHint.position.copy(sampleFrontFacePoint(0, -0.244, -0.002));
  group.add(jawHint);

  // Exact conformed ROI skin tracking patches (forehead + left & right cheeks)
  const roiGroup = new THREE.Group();
  const foreheadPatch = buildConformedPatch(-0.22, 0.22, 0.32, 0.49, 18, 8, 0.012);
  const leftCheekPatch = buildConformedPatch(-0.36, -0.15, -0.14, 0.02, 10, 8, 0.012);
  const rightCheekPatch = buildConformedPatch(0.15, 0.36, -0.14, 0.02, 10, 8, 0.012);

  roiGroup.add(
    foreheadPatch.mesh,
    foreheadPatch.border,
    leftCheekPatch.mesh,
    leftCheekPatch.border,
    rightCheekPatch.mesh,
    rightCheekPatch.border
  );
  const roiPatches = [foreheadPatch.mesh, leftCheekPatch.mesh, rightCheekPatch.mesh];
  disposables.push(
    foreheadPatch.mesh.geometry,
    foreheadPatch.border.geometry,
    leftCheekPatch.mesh.geometry,
    leftCheekPatch.border.geometry,
    rightCheekPatch.mesh.geometry,
    rightCheekPatch.border.geometry
  );
  group.add(roiGroup);

  // Subtle landmark anchor dots representing the code's exact MediaPipe FaceMesh indices
  const landmarkDots = new THREE.Group();
  const dotGeom = new THREE.SphereGeometry(0.011, 10, 10);
  const dotMat = new THREE.MeshBasicMaterial({ color: '#3B3FD8' });
  disposables.push(dotGeom, dotMat);
  const landmarkCoords: Array<[number, number]> = [
    // Forehead anchors [10, 151, 9, 67, 297]
    [0, 0.49], [0, 0.41], [0, 0.33], [-0.15, 0.44], [0.15, 0.44],
    // Left cheek anchors [117, 118, 123, 50, 205]
    [-0.31, -0.02], [-0.24, -0.01], [-0.35, -0.07], [-0.26, -0.08], [-0.19, -0.11],
    // Right cheek anchors [346, 347, 352, 280, 425]
    [0.31, -0.02], [0.24, -0.01], [0.35, -0.07], [0.26, -0.08], [0.19, -0.11],
  ];
  for (const [lx, ly] of landmarkCoords) {
    const dot = new THREE.Mesh(dotGeom, dotMat);
    dot.position.copy(sampleFrontFacePoint(lx, ly, 0.018));
    landmarkDots.add(dot);
  }
  group.add(landmarkDots);

  // Grounded studio neck pedestal disk
  const baseGeom = new THREE.CylinderGeometry(0.66, 0.72, 0.05, 48);
  const baseMat = new THREE.MeshStandardMaterial({
    color: '#E7EBF3',
    roughness: 0.75,
    metalness: 0.05,
  });
  disposables.push(baseGeom, baseMat);
  const baseDisk = new THREE.Mesh(baseGeom, baseMat);
  baseDisk.position.y = -0.96;
  baseDisk.receiveShadow = true;
  group.add(baseDisk);

  return {
    group,
    skinMaterial,
    skinUniforms,
    arteryMaterial,
    veinMaterial,
    vesselGroup,
    roiGroup,
    roiPatches,
    landmarkDots,
    leftEye,
    rightEye,
    jawHint,
    surfacePoint: sampleFrontFacePoint,
    dispose: () => {
      for (const d of disposables) {
        d.dispose();
      }
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.LineLoop) {
          obj.geometry?.dispose?.();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material?.dispose?.();
        }
      });
    },
  };
}
