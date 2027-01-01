import type { FaceBox, FacePatch, LiveFaceMetrics } from './cameraState';

export interface NormalizedLandmark {
  x: number;
  y: number;
  z?: number;
}

/**
 * Pick the largest face bounding box area when MediaPipe detects multiple faces.
 */
export function selectLargestFace(faces: NormalizedLandmark[][]): {
  index: number;
  box: FaceBox;
  landmarks: NormalizedLandmark[];
  faceCount: number;
  usingLargest: boolean;
} | null {
  if (!faces || faces.length === 0) return null;

  let bestIndex = -1;
  let bestArea = -1;
  let bestBox: FaceBox | null = null;

  for (let i = 0; i < faces.length; i++) {
    const lm = faces[i];
    if (!lm || lm.length === 0) continue;

    let minX = 1;
    let maxX = 0;
    let minY = 1;
    let maxY = 0;
    for (let j = 0; j < lm.length; j++) {
      const p = lm[j];
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }

    const w = Math.max(0, Math.min(1, maxX) - Math.max(0, minX));
    const h = Math.max(0, Math.min(1, maxY) - Math.max(0, minY));
    const area = w * h;
    if (area > bestArea) {
      bestArea = area;
      bestIndex = i;
      bestBox = {
        x: Math.max(0, minX),
        y: Math.max(0, minY),
        width: w,
        height: h,
      };
    }
  }

  if (bestIndex < 0 || !bestBox) return null;

  return {
    index: bestIndex,
    box: bestBox,
    landmarks: faces[bestIndex],
    faceCount: faces.length,
    usingLargest: faces.length > 1,
  };
}

function avgPoint(lm: NormalizedLandmark[], indices: number[]): { x: number; y: number } {
  let sx = 0;
  let sy = 0;
  let count = 0;
  for (const idx of indices) {
    const p = lm[idx];
    if (!p) continue;
    sx += p.x;
    sy += p.y;
    count++;
  }
  return count > 0 ? { x: sx / count, y: sy / count } : { x: 0.5, y: 0.5 };
}

/**
 * Compute forehead and left/right cheek skin patches anchored to MediaPipe face landmarks.
 * Falls back cleanly to proportional box regions if landmark count is unexpected.
 */
export function computeFacePatches(box: FaceBox, landmarks: NormalizedLandmark[]): FacePatch[] {
  const hasFullMesh = landmarks.length >= 400;

  if (hasFullMesh) {
    // Key MediaPipe FaceMesh indices:
    // Forehead center: 10, 151, 9, 67, 297
    // Left cheek (viewer space depends on mirroring): 117, 118, 123, 50, 205
    // Right cheek: 346, 347, 352, 280, 425
    const foreheadCenter = avgPoint(landmarks, [10, 151, 9, 67, 297]);
    const leftCheekCenter = avgPoint(landmarks, [117, 118, 123, 50, 205]);
    const rightCheekCenter = avgPoint(landmarks, [346, 347, 352, 280, 425]);

    const fw = box.width * 0.42;
    const fh = box.height * 0.14;
    const cw = box.width * 0.19;
    const ch = box.height * 0.14;

    return [
      {
        label: 'forehead',
        x: Math.max(0, Math.min(1 - fw, foreheadCenter.x - fw / 2)),
        y: Math.max(0, Math.min(1 - fh, foreheadCenter.y - fh / 2)),
        width: fw,
        height: fh,
      },
      {
        label: 'left-cheek',
        x: Math.max(0, Math.min(1 - cw, leftCheekCenter.x - cw / 2)),
        y: Math.max(0, Math.min(1 - ch, leftCheekCenter.y - ch / 2)),
        width: cw,
        height: ch,
      },
      {
        label: 'right-cheek',
        x: Math.max(0, Math.min(1 - cw, rightCheekCenter.x - cw / 2)),
        y: Math.max(0, Math.min(1 - ch, rightCheekCenter.y - ch / 2)),
        width: cw,
        height: ch,
      },
    ];
  }

  // Fallback proportional patches inside bounding box
  return [
    {
      label: 'forehead',
      x: box.x + box.width * 0.27,
      y: box.y + box.height * 0.14,
      width: box.width * 0.46,
      height: box.height * 0.15,
    },
    {
      label: 'left-cheek',
      x: box.x + box.width * 0.15,
      y: box.y + box.height * 0.52,
      width: box.width * 0.2,
      height: box.height * 0.15,
    },
    {
      label: 'right-cheek',
      x: box.x + box.width * 0.65,
      y: box.y + box.height * 0.52,
      width: box.width * 0.2,
      height: box.height * 0.15,
    },
  ];
}

export function describePosition(box: FaceBox, mirrored = true): {
  positionLabel: LiveFaceMetrics['positionLabel'];
  isCentred: boolean;
} {
  const rawCx = box.x + box.width / 2;
  const cx = mirrored ? 1 - rawCx : rawCx;
  const cy = box.y + box.height / 2;

  if (cx < 0.36) return { positionLabel: 'Move right', isCentred: false };
  if (cx > 0.64) return { positionLabel: 'Move left', isCentred: false };
  if (cy < 0.32) return { positionLabel: 'Move down', isCentred: false };
  if (cy > 0.68) return { positionLabel: 'Move up', isCentred: false };
  return { positionLabel: 'Centred', isCentred: true };
}

export function describeDistance(box: FaceBox): LiveFaceMetrics['distanceLabel'] {
  if (box.height < 0.26) return 'Move closer';
  if (box.height > 0.72) return 'Move farther';
  return 'Good distance';
}

export function describeLighting(brightness: number | null): LiveFaceMetrics['lightingLabel'] {
  if (brightness === null) return '—';
  if (brightness < 75) return 'Low light';
  if (brightness > 220) return 'Very bright';
  return 'Good light';
}

export function describeMovement(movementScore: number): LiveFaceMetrics['movementLabel'] {
  if (movementScore < 0.014) return 'Still';
  if (movementScore < 0.04) return 'Slight movement';
  return 'High movement';
}

export function emptyFaceMetrics(): LiveFaceMetrics {
  return {
    detected: false,
    faceCount: 0,
    usingLargest: false,
    box: null,
    patches: [],
    positionLabel: '—',
    isCentred: false,
    distanceLabel: '—',
    lightingLabel: '—',
    meanBrightness: null,
    movementLabel: '—',
    movementScore: 0,
    foreheadRgb: null,
    cheekRgb: null,
  };
}
