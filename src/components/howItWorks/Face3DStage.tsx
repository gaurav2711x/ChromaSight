import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { MAX_BAND_HZ, MIN_BAND_HZ } from '../../dsp/fft';
import { createHeadRig, type HeadRig } from './headGeometry';
import type { SharedPipelineState } from './sharedPipeline';
import { HOW_IT_WORKS_STEPS } from './stepMeta';

interface Face3DStageProps {
  step: number;
  pipelineRef: React.MutableRefObject<SharedPipelineState>;
  playing: boolean;
  reducedMotion: boolean;
  onWebGLUnavailable: () => void;
}

function buildWebcamUnit(): THREE.Group {
  const g = new THREE.Group();

  // Sleek anodized webcam body
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.24, 0.22),
    new THREE.MeshStandardMaterial({ color: '#1A2336', roughness: 0.4, metalness: 0.5 })
  );
  body.castShadow = true;
  g.add(body);

  // Lens housing
  const bezel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.085, 0.095, 0.09, 32),
    new THREE.MeshStandardMaterial({ color: '#2F3B54', roughness: 0.3, metalness: 0.7 })
  );
  bezel.rotation.x = Math.PI / 2;
  bezel.position.z = -0.12;
  g.add(bezel);

  // Optical glass lens element
  const glass = new THREE.Mesh(
    new THREE.CircleGeometry(0.062, 32),
    new THREE.MeshPhysicalMaterial({
      color: '#192952',
      roughness: 0.08,
      metalness: 0.2,
      clearcoat: 1.0,
    })
  );
  glass.rotation.y = Math.PI;
  glass.position.z = -0.166;
  g.add(glass);

  // Subtle indigo status LED
  const led = new THREE.Mesh(
    new THREE.SphereGeometry(0.015, 12, 12),
    new THREE.MeshBasicMaterial({ color: '#0B7F62' })
  );
  led.position.set(0.14, 0.06, -0.112);
  g.add(led);

  // Subtle soft field-of-view frustum cone toward face
  const coneGeom = new THREE.ConeGeometry(0.72, 1.55, 24, 1, true);
  const coneMat = new THREE.MeshBasicMaterial({
    color: '#3B3FD8',
    transparent: true,
    opacity: 0.075,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const cone = new THREE.Mesh(coneGeom, coneMat);
  cone.rotation.x = Math.PI / 2;
  cone.position.z = -0.92;
  g.add(cone);

  g.position.set(0, 0.14, 2.08);
  return g;
}

function buildFrameStreamCards(): THREE.Group {
  const g = new THREE.Group();
  const frameGeom = new THREE.PlaneGeometry(0.32, 0.24);
  for (let i = 0; i < 6; i++) {
    const c = document.createElement('canvas');
    c.width = 160;
    c.height = 120;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, 160, 120);
    ctx.strokeStyle = '#3B3FD8';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, 154, 114);
    ctx.fillStyle = '#D5A992';
    ctx.beginPath();
    ctx.ellipse(80, 56, 26, 33, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#14203A';
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`Frame #${i + 1}`, 80, 106);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const card = new THREE.Mesh(
      frameGeom,
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.85, side: THREE.DoubleSide })
    );
    card.userData.phase = i / 6;
    g.add(card);
  }
  return g;
}

function buildEvenTimingGroup(): {
  group: THREE.Group;
  rawDots: THREE.Mesh[];
  gridDots: THREE.Mesh[];
} {
  const group = new THREE.Group();
  group.position.set(-1.12, 0.16, 0.15);
  group.rotation.y = 0.24;

  // Crisp studio plane backing
  const plate = new THREE.Mesh(
    new THREE.PlaneGeometry(1.45, 0.82),
    new THREE.MeshBasicMaterial({ color: '#FFFFFF', transparent: true, opacity: 0.88, side: THREE.DoubleSide })
  );
  group.add(plate);

  // Two axis rails
  const railGeom = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-0.62, 0.18, 0.01),
    new THREE.Vector3(0.62, 0.18, 0.01),
  ]);
  group.add(new THREE.Line(railGeom, new THREE.LineBasicMaterial({ color: '#9AA5B8' })));

  const gridRailGeom = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-0.62, -0.18, 0.01),
    new THREE.Vector3(0.62, -0.18, 0.01),
  ]);
  group.add(new THREE.Line(gridRailGeom, new THREE.LineBasicMaterial({ color: '#0B7F62' })));

  const dotGeom = new THREE.SphereGeometry(0.036, 16, 14);
  const rawMat = new THREE.MeshStandardMaterial({ color: '#9A5300', roughness: 0.4 });
  const gridMat = new THREE.MeshStandardMaterial({ color: '#0B7F62', roughness: 0.35 });

  const rawDots: THREE.Mesh[] = [];
  const gridDots: THREE.Mesh[] = [];
  const count = 9;
  for (let i = 0; i < count; i++) {
    const rd = new THREE.Mesh(dotGeom, rawMat);
    const gd = new THREE.Mesh(dotGeom, gridMat);
    const ex = THREE.MathUtils.lerp(-0.56, 0.56, i / (count - 1));
    rd.position.set(ex, 0.18, 0.03);
    gd.position.set(ex, -0.18, 0.03);
    group.add(rd, gd);
    rawDots.push(rd);
    gridDots.push(gd);

    // Subtle vertical tick for even 30 Hz grid
    const tickGeom = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(ex, -0.26, 0.01),
      new THREE.Vector3(ex, 0.26, 0.01),
    ]);
    group.add(
      new THREE.Line(
        tickGeom,
        new THREE.LineBasicMaterial({ color: '#D5DBE8', transparent: true, opacity: 0.7 })
      )
    );
  }

  return { group, rawDots, gridDots };
}

function buildLightRaysGroup(headRig: HeadRig): THREE.Group {
  const g = new THREE.Group();
  const origin = new THREE.Vector3(1.15, 0.65, 1.55);
  const targets = [
    headRig.surfacePoint(0.24, -0.05, 0.016),
    headRig.surfacePoint(0.08, 0.40, 0.016),
  ];

  for (const t of targets) {
    // Incident light beam (soft white-green)
    const inGeom = new THREE.BufferGeometry().setFromPoints([origin, t]);
    g.add(
      new THREE.Line(
        inGeom,
        new THREE.LineBasicMaterial({ color: '#0B7F62', transparent: true, opacity: 0.55 })
      )
    );

    // Reflected pulse-modulated ray toward virtual camera
    const camPos = new THREE.Vector3(0.05, 0.16, 1.78);
    const outGeom = new THREE.BufferGeometry().setFromPoints([t, camPos]);
    g.add(
      new THREE.Line(
        outGeom,
        new THREE.LineBasicMaterial({ color: '#E5486A', transparent: true, opacity: 0.65 })
      )
    );
  }

  return g;
}

function createLineRibbon(color: string, pointsCount = 80): {
  line: THREE.Line;
  positions: Float32Array;
} {
  const positions = new Float32Array(pointsCount * 3);
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const line = new THREE.Line(geom, new THREE.LineBasicMaterial({ color }));
  return { line, positions };
}

export default function Face3DStage({
  step,
  pipelineRef,
  playing,
  reducedMotion,
  onWebGLUnavailable,
}: Face3DStageProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const stepRef = useRef(step);
  const playingRef = useRef(playing);
  const reducedRef = useRef(reducedMotion);
  const userDraggingRef = useRef(false);

  stepRef.current = step;
  playingRef.current = playing;
  reducedRef.current = reducedMotion;

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    // WebGL availability check
    let renderer: THREE.WebGLRenderer;
    try {
      const testCanvas = document.createElement('canvas');
      const gl = testCanvas.getContext('webgl2') || testCanvas.getContext('webgl');
      if (!gl) {
        onWebGLUnavailable();
        return;
      }
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      onWebGLUnavailable();
      return;
    }

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      onWebGLUnavailable();
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor('#F2F4FA', 1);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;

    const initialW = Math.max(260, container.clientWidth);
    const initialH = Math.max(300, container.clientHeight);
    renderer.setSize(initialW, initialH);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#F2F4FA');
    scene.fog = new THREE.Fog('#F2F4FA', 6.5, 13.0);

    const camera = new THREE.PerspectiveCamera(34, initialW / initialH, 0.1, 40);
    const initPreset = HOW_IT_WORKS_STEPS[stepRef.current - 1].cameraPreset;
    camera.position.set(
      Math.sin(initPreset.azimuth) * initPreset.distance,
      initPreset.targetY + Math.cos(initPreset.polar) * initPreset.distance,
      Math.cos(initPreset.azimuth) * initPreset.distance
    );

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.065;
    controls.enablePan = false;
    controls.minDistance = 1.8;
    controls.maxDistance = 6.2;
    controls.minPolarAngle = 0.72;
    controls.maxPolarAngle = 2.0;
    controls.target.set(initPreset.targetX ?? 0, initPreset.targetY, 0);
    controls.addEventListener('start', () => {
      userDraggingRef.current = true;
    });
    controls.addEventListener('end', () => {
      // Allow user to admire rotated view without fighting back immediately
    });

    // Soft clinical studio lighting rig
    const hemi = new THREE.HemisphereLight('#FFFFFF', '#CFD8E8', 0.92);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#FFF7EE', 1.65);
    keyLight.position.set(2.4, 2.8, 3.2);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.radius = 4;
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 12;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight('#DCE6FA', 0.65);
    fillLight.position.set(-2.6, 1.0, 2.0);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight('#FFFFFF', 0.75);
    rimLight.position.set(-0.6, 2.2, -3.0);
    scene.add(rimLight);

    // Subtle studio floor shadow catcher
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(4.2, 64),
      new THREE.ShadowMaterial({ opacity: 0.14 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.99;
    floor.receiveShadow = true;
    scene.add(floor);

    // Sculpted 3D human head + branching pulsing vessels + conformed ROI patches
    const headRig: HeadRig = createHeadRig();
    scene.add(headRig.group);

    // Step 1: Virtual webcam + streaming timestamped frame cards
    const webcamGroup = buildWebcamUnit();
    const frameCards = buildFrameStreamCards();
    scene.add(webcamGroup, frameCards);

    // Step 3: Even-timing 3D grid plate
    const evenTiming = buildEvenTimingGroup();
    scene.add(evenTiming.group);

    // Step 4: Incident/reflected light rays + floating 3D RGB -> POS ribbons
    const lightRays = buildLightRaysGroup(headRig);
    scene.add(lightRays);

    const posRibbonGroup = new THREE.Group();
    posRibbonGroup.position.set(1.06, 0.08, 0.15);
    posRibbonGroup.rotation.y = -0.25;
    const ribR = createLineRibbon('#B5192F', 70);
    const ribG = createLineRibbon('#0B7F62', 70);
    const ribB = createLineRibbon('#3B3FD8', 70);
    const ribPos = createLineRibbon('#E5486A', 70);
    posRibbonGroup.add(ribR.line, ribG.line, ribB.line, ribPos.line);
    scene.add(posRibbonGroup);

    // Step 5: 3D FFT spectrum arc + peak beacon
    const fftGroup = new THREE.Group();
    fftGroup.position.set(1.06, -0.05, 0.12);
    fftGroup.rotation.y = -0.28;
    const fftPlate = new THREE.Mesh(
      new THREE.PlaneGeometry(1.42, 0.86),
      new THREE.MeshBasicMaterial({ color: '#FFFFFF', transparent: true, opacity: 0.9, side: THREE.DoubleSide })
    );
    fftGroup.add(fftPlate);
    const fftCurve = createLineRibbon('#3B3FD8', 96);
    fftGroup.add(fftCurve.line);
    const peakBeacon = new THREE.Mesh(
      new THREE.SphereGeometry(0.038, 16, 14),
      new THREE.MeshBasicMaterial({ color: '#E5486A' })
    );
    fftGroup.add(peakBeacon);
    scene.add(fftGroup);

    // Step 6: Quality gate orbital ring around the head
    const gateRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.92, 0.022, 16, 72),
      new THREE.MeshBasicMaterial({ color: '#0B7F62', transparent: true, opacity: 0.85 })
    );
    gateRing.rotation.x = Math.PI / 2;
    gateRing.position.y = -0.22;
    scene.add(gateRing);

    // Step 7: Subtle cardiac halo ring behind head
    const resultHalo = new THREE.Mesh(
      new THREE.RingGeometry(0.76, 0.80, 64),
      new THREE.MeshBasicMaterial({ color: '#E5486A', transparent: true, opacity: 0.55, side: THREE.DoubleSide })
    );
    resultHalo.position.set(0, 0.12, -0.45);
    scene.add(resultHalo);

    // Reset manual orbit drag when step changes so smooth camera transitions engage
    let lastStepSeen = stepRef.current;
    const desiredCamPos = new THREE.Vector3();
    const desiredTarget = new THREE.Vector3();

    const setDesiredFromStep = (s: number) => {
      const p = HOW_IT_WORKS_STEPS[s - 1].cameraPreset;
      desiredTarget.set(p.targetX ?? 0, p.targetY, 0);
      desiredCamPos.set(
        desiredTarget.x + Math.sin(p.azimuth) * p.distance,
        desiredTarget.y + Math.cos(p.polar) * p.distance,
        desiredTarget.z + Math.cos(p.azimuth) * p.distance
      );
    };
    setDesiredFromStep(stepRef.current);

    const resizeObserver = new ResizeObserver(() => {
      if (!container) return;
      const w = Math.max(200, container.clientWidth);
      const h = Math.max(260, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    let rafId = 0;
    let clockTime = 0;
    let prevNow = performance.now();

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, (now - prevNow) / 1000);
      prevNow = now;
      if (playingRef.current && !reducedRef.current) {
        clockTime += dt;
      }

      const activeStep = stepRef.current;
      const state = pipelineRef.current;

      if (activeStep !== lastStepSeen) {
        lastStepSeen = activeStep;
        userDraggingRef.current = false;
        setDesiredFromStep(activeStep);
      }

      // Smooth eased camera transitions between steps (respects user orbit dragging)
      if (!userDraggingRef.current) {
        const lerpAlpha = reducedRef.current ? 1.0 : 1 - Math.exp(-dt * 4.5);
        camera.position.lerp(desiredCamPos, lerpAlpha);
        controls.target.lerp(desiredTarget, lerpAlpha);
      }
      controls.update();

      // Dynamic studio lighting & face behavior driven by Demo controls (D)
      const isDim = state.scenario === 'dim-room';
      const isMoving = state.scenario === 'moving';
      const isTalking = state.scenario === 'talking';
      const isNoFace = state.scenario === 'no-face';

      const targetKey = isDim ? 0.34 : 1.65;
      keyLight.intensity = THREE.MathUtils.lerp(keyLight.intensity, targetKey, 0.12);
      hemi.intensity = THREE.MathUtils.lerp(hemi.intensity, isDim ? 0.28 : 0.92, 0.12);
      renderer.toneMappingExposure = THREE.MathUtils.lerp(
        renderer.toneMappingExposure,
        isDim ? 0.72 : 1.04,
        0.12
      );

      headRig.skinUniforms.uOpacity.value = THREE.MathUtils.lerp(
        headRig.skinUniforms.uOpacity.value,
        isNoFace ? 0.12 : 1.0,
        0.1
      );

      // Subtle living head motion + scenario response
      if (!reducedRef.current && playingRef.current) {
        if (isMoving) {
          headRig.group.position.x = Math.sin(clockTime * 3.8) * 0.14;
          headRig.group.position.y = Math.cos(clockTime * 4.6) * 0.04;
          headRig.group.rotation.y = Math.sin(clockTime * 2.9) * 0.18;
        } else if (isTalking) {
          headRig.group.position.x = Math.sin(clockTime * 1.4) * 0.025;
          headRig.group.position.y = Math.cos(clockTime * 2.1) * 0.01;
          headRig.group.rotation.y = Math.sin(clockTime * 1.2) * 0.05;
        } else {
          headRig.group.position.x = THREE.MathUtils.lerp(headRig.group.position.x, 0, 0.08);
          headRig.group.position.y = THREE.MathUtils.lerp(
            headRig.group.position.y,
            Math.sin(clockTime * 0.9) * 0.01,
            0.08
          );
          headRig.group.rotation.y = THREE.MathUtils.lerp(
            headRig.group.rotation.y,
            Math.sin(clockTime * 0.45) * 0.04,
            0.08
          );
        }
      }

      // Subtle talking mouth articulation indicator
      const jawMat = headRig.jawHint.material as THREE.MeshBasicMaterial;
      if (isTalking && playingRef.current && !reducedRef.current) {
        jawMat.opacity = 0.25 + Math.abs(Math.sin(clockTime * 8.5)) * 0.45;
        headRig.jawHint.scale.set(1, 0.35 + Math.abs(Math.sin(clockTime * 8.5)) * 0.65, 1);
      } else {
        jawMat.opacity = 0;
      }

      // Fluid cardiac pulse propagation synchronized directly to truePulseBpm / pipeline phase
      const pulsePhase = reducedRef.current ? 0.6 : state.pulsePhaseRad;
      const systolic = Math.pow(Math.max(0, Math.sin(pulsePhase)), 2.8);
      const dicrotic = 0.35 * Math.pow(Math.max(0, Math.sin(pulsePhase - 1.15)), 4.0);
      const pulseWave = Math.min(1, systolic + dicrotic);

      headRig.arteryMaterial.uniforms.uPulsePhase.value = pulsePhase;
      headRig.veinMaterial.uniforms.uPulsePhase.value = pulsePhase * 0.6;
      headRig.arteryMaterial.uniforms.uTime.value = clockTime;

      // Show translucent cutaway smoothly during Step 4 (and subtle vessel hint in Step 7)
      const targetCutaway = activeStep === 4 ? 0.92 : activeStep === 7 ? 0.34 : 0.0;
      headRig.skinUniforms.uCutawayAmount.value = THREE.MathUtils.lerp(
        headRig.skinUniforms.uCutawayAmount.value,
        targetCutaway,
        0.1
      );
      headRig.vesselGroup.visible = headRig.skinUniforms.uCutawayAmount.value > 0.04;
      headRig.skinUniforms.uPulseStrength.value =
        activeStep === 4 || activeStep === 7 ? pulseWave * 1.15 : 0;

      // Toggle per-step 3D instrumentation cleanly
      webcamGroup.visible = activeStep === 1;
      frameCards.visible = activeStep === 1;
      if (activeStep === 1) {
        const fpsScale = state.scenario === 'low-fps' ? 0.25 : 0.72;
        for (const child of frameCards.children) {
          const phase = ((child.userData.phase as number) + clockTime * fpsScale) % 1;
          child.position.set(
            Math.sin(phase * Math.PI) * 0.06,
            0.14 + Math.cos(phase * Math.PI * 2) * 0.02,
            THREE.MathUtils.lerp(0.68, 1.92, phase)
          );
          const mat = (child as THREE.Mesh).material as THREE.MeshBasicMaterial;
          mat.opacity = Math.sin(phase * Math.PI) * 0.88;
        }
      }

      // Step 2: highlight exact conformed forehead & cheek patches + landmark dots
      headRig.roiGroup.visible = activeStep === 2 || activeStep === 4;
      headRig.landmarkDots.visible = activeStep === 2;
      for (const patch of headRig.roiPatches) {
        const mat = patch.material as THREE.MeshBasicMaterial;
        mat.opacity = activeStep === 2 ? 0.92 : 0.36;
      }

      // Step 3: uneven raw dots sliding smoothly onto the even 30 Hz grid
      evenTiming.group.visible = activeStep === 3;
      if (activeStep === 3) {
        const intervals = state.rawIntervalsMs.slice(-8);
        const totalMs = Math.max(100, intervals.reduce((a, b) => a + b, 0));
        let acc = 0;
        const n = evenTiming.rawDots.length;
        for (let i = 0; i < n; i++) {
          const ex = THREE.MathUtils.lerp(-0.56, 0.56, i / (n - 1));
          const frac = i === 0 ? 0 : Math.min(1, acc / totalMs);
          if (i < intervals.length) acc += intervals[i];
          const jitterX = THREE.MathUtils.lerp(-0.56, 0.56, frac);
          evenTiming.rawDots[i].position.x = intervals.length >= n - 1 ? jitterX : ex + Math.sin(i * 2.1) * 0.04;
          evenTiming.gridDots[i].position.x = ex;
          evenTiming.gridDots[i].position.y = -0.18 + (reducedRef.current ? 0 : Math.sin(clockTime * 3 + i * 0.6) * 0.008);
        }
      }

      // Step 4: incident/reflected light rays + RGB turning into POS ribbon
      lightRays.visible = activeStep === 4;
      posRibbonGroup.visible = activeStep === 4;
      if (activeStep === 4) {
        const len = 70;
        const updateRibbon = (arr: Float32Array, data: number[], yBase: number, amp: number) => {
          const src = data.slice(-len);
          if (src.length < 2) return;
          let min = Infinity;
          let max = -Infinity;
          for (const v of src) {
            if (v < min) min = v;
            if (v > max) max = v;
          }
          const span = Math.max(0.0001, max - min);
          for (let i = 0; i < len; i++) {
            const idx = Math.min(src.length - 1, Math.floor((i / (len - 1)) * src.length));
            arr[i * 3] = THREE.MathUtils.lerp(-0.55, 0.55, i / (len - 1));
            arr[i * 3 + 1] = yBase + ((src[idx] - min) / span - 0.5) * amp;
            arr[i * 3 + 2] = 0;
          }
        };
        updateRibbon(ribR.positions, state.resampledR, 0.36, 0.12);
        updateRibbon(ribG.positions, state.resampledG, 0.16, 0.14);
        updateRibbon(ribB.positions, state.resampledB, -0.04, 0.12);
        updateRibbon(ribPos.positions, state.posWave, -0.32, 0.24);
        ribR.line.geometry.attributes.position.needsUpdate = true;
        ribG.line.geometry.attributes.position.needsUpdate = true;
        ribB.line.geometry.attributes.position.needsUpdate = true;
        ribPos.line.geometry.attributes.position.needsUpdate = true;
      }

      // Step 5: 3D FFT spectrum ribbon
      fftGroup.visible = activeStep === 5;
      if (activeStep === 5 && state.spectrum.length > 4) {
        const bandBins = state.spectrum.filter(
          (b) => b.freqHz >= MIN_BAND_HZ * 0.85 && b.freqHz <= MAX_BAND_HZ * 1.05
        );
        const count = 96;
        for (let i = 0; i < count; i++) {
          const b = bandBins[Math.min(bandBins.length - 1, Math.floor((i / (count - 1)) * bandBins.length))];
          fftCurve.positions[i * 3] = THREE.MathUtils.lerp(-0.62, 0.62, i / (count - 1));
          fftCurve.positions[i * 3 + 1] = -0.30 + Math.min(1, b?.normalizedPower ?? 0) * 0.56;
          fftCurve.positions[i * 3 + 2] = 0.02;
        }
        fftCurve.line.geometry.attributes.position.needsUpdate = true;
        if (state.peakFreqHz !== null) {
          const pFrac = (state.peakFreqHz - MIN_BAND_HZ * 0.85) / (MAX_BAND_HZ * 1.05 - MIN_BAND_HZ * 0.85);
          peakBeacon.position.set(THREE.MathUtils.lerp(-0.62, 0.62, THREE.MathUtils.clamp(pFrac, 0, 1)), 0.26, 0.04);
          peakBeacon.visible = true;
        } else {
          peakBeacon.visible = false;
        }
      }

      // Step 6: Quality gate orbital ring
      gateRing.visible = activeStep === 6;
      if (activeStep === 6) {
        const mat = gateRing.material as THREE.MeshBasicMaterial;
        mat.color.set(state.gatePassed ? '#0B7F62' : '#9A5300');
      }

      // Step 7: Cardiac halo behind portrait
      resultHalo.visible = activeStep === 7;
      if (activeStep === 7) {
        const hMat = resultHalo.material as THREE.MeshBasicMaterial;
        if (state.gatePassed) {
          hMat.color.set('#E5486A');
          const sc = 1 + pulseWave * 0.07;
          resultHalo.scale.set(sc, sc, 1);
          hMat.opacity = 0.28 + pulseWave * 0.35;
        } else {
          hMat.color.set('#9A5300');
          resultHalo.scale.set(1, 1, 1);
          hMat.opacity = 0.35;
        }
      }

      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      controls.dispose();
      headRig.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [pipelineRef, onWebGLUnavailable]);

  return (
    <div
      ref={hostRef}
      className="h-full w-full cursor-grab active:cursor-grabbing"
      aria-label="Interactive 3D human face simulation. Drag to rotate, scroll to zoom."
    />
  );
}
