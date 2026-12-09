import * as THREE from 'three';

export interface TreeGeometryData {
  geometry: THREE.BufferGeometry;
}

function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export const TREE_BASE_Y = -5.45;
export const TREE_HEIGHT = 11.4;
export const TREE_BASE_RADIUS = 4.35;

export function buildTreeNebulaGeometry(
  mainCount: number,
  veilCount: number
): THREE.BufferGeometry {
  const total = mainCount + veilCount;
  const positions = new Float32Array(total * 3);
  const nebulaPositions = new Float32Array(total * 3);
  const scatterPositions = new Float32Array(total * 3);
  const sizes = new Float32Array(total);
  const seeds = new Float32Array(total);
  const births = new Float32Array(total);
  const colorIdxs = new Float32Array(total);

  const rand = seededRandom(20261225);

  for (let i = 0; i < total; i++) {
    const isVeil = i >= mainCount;
    const hNorm = Math.pow(rand(), 0.78); // slightly denser toward lower/mid boughs
    const y = TREE_BASE_Y + hNorm * TREE_HEIGHT;

    // Tiered conical silhouette with spiral pine branch modulation
    const tierWave = 1.0 + 0.12 * Math.sin(hNorm * Math.PI * 12.0);
    const maxR = TREE_BASE_RADIUS * (1.0 - hNorm * 0.95) * tierWave;

    const spiralArms = 5.0;
    const spiralAngle = hNorm * Math.PI * 2.0 * spiralArms + rand() * Math.PI * 2.0;

    let r: number;
    if (isVeil) {
      // Sparse crystalline veil around the tree exterior
      r = maxR * (0.94 + rand() * 0.36);
    } else {
      // Branch shell + inner core density
      const shellBias = rand() < 0.7 ? 0.72 + rand() * 0.3 : rand() * 0.75;
      r = maxR * shellBias;
    }

    const tx = Math.cos(spiralAngle) * r;
    const tz = Math.sin(spiralAngle) * r;
    const ty = y + (rand() - 0.5) * 0.22;

    positions[i * 3] = tx;
    positions[i * 3 + 1] = ty;
    positions[i * 3 + 2] = tz;

    // Nebula target: 3D cosmic spiral torus / shell surrounding the orbital photo gallery
    const nebAngle = rand() * Math.PI * 2.0;
    const nebArm = Math.floor(rand() * 3) * ((Math.PI * 2) / 3);
    const nebR = 4.6 + Math.pow(rand(), 0.65) * 8.4;
    const armTwist = nebR * 0.42 + nebArm + (rand() - 0.5) * 1.1;
    const nebY = (rand() - 0.5) * (5.2 - nebR * 0.18) + Math.sin(nebAngle * 2.0) * 0.9;

    nebulaPositions[i * 3] = Math.cos(armTwist) * nebR;
    nebulaPositions[i * 3 + 1] = nebY + 1.0;
    nebulaPositions[i * 3 + 2] = Math.sin(armTwist) * nebR;

    // Scattered cosmic nebula cloud: wide 3D starfield dispersion with drifting filaments
    const scTheta = rand() * Math.PI * 2.0;
    const scPhi = Math.acos(2.0 * rand() - 1.0);
    const scRadius = 8.5 + Math.pow(rand(), 0.55) * 16.5;
    const filamentY = Math.sin(scTheta * 2.0 + scRadius * 0.25) * 2.2;
    scatterPositions[i * 3] = scRadius * Math.sin(scPhi) * Math.cos(scTheta);
    scatterPositions[i * 3 + 1] = scRadius * Math.cos(scPhi) * 0.62 + filamentY + 1.0;
    scatterPositions[i * 3 + 2] = scRadius * Math.sin(scPhi) * Math.sin(scTheta);

    sizes[i] = isVeil ? 1.5 + rand() * 2.6 : 1.9 + rand() * 3.5;
    seeds[i] = rand();
    // Birth timing along intro sequence (0.18 -> 0.86)
    births[i] = 0.18 + hNorm * 0.68 + (rand() - 0.5) * 0.04;
    colorIdxs[i] = rand();
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aNebulaPos', new THREE.BufferAttribute(nebulaPositions, 3));
  geometry.setAttribute('aScatterPos', new THREE.BufferAttribute(scatterPositions, 3));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
  geometry.setAttribute('aBirth', new THREE.BufferAttribute(births, 1));
  geometry.setAttribute('aColorIdx', new THREE.BufferAttribute(colorIdxs, 1));
  geometry.computeBoundingSphere();
  return geometry;
}

export function buildGalaxyBaseGeometry(count: number): THREE.BufferGeometry {
  const positions = new Float32Array(count * 3);
  const radii = new Float32Array(count);
  const angles = new Float32Array(count);
  const sizes = new Float32Array(count);
  const seeds = new Float32Array(count);
  const rand = seededRandom(8842101);

  for (let i = 0; i < count; i++) {
    const r = 0.35 + Math.pow(rand(), 0.68) * 8.6;
    const arm = (i % 4) * (Math.PI * 0.5);
    const angle = arm + r * 0.58 + (rand() - 0.5) * 0.9;

    positions[i * 3] = Math.cos(angle) * r;
    positions[i * 3 + 1] = -5.35;
    positions[i * 3 + 2] = Math.sin(angle) * r;

    radii[i] = r;
    angles[i] = angle;
    sizes[i] = 1.4 + rand() * 2.8;
    seeds[i] = rand();
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aRadius', new THREE.BufferAttribute(radii, 1));
  geometry.setAttribute('aAngle', new THREE.BufferAttribute(angles, 1));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
  return geometry;
}

export function buildBackgroundStarsGeometry(count: number): THREE.BufferGeometry {
  const positions = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const rand = seededRandom(339104);

  for (let i = 0; i < count; i++) {
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(2 * rand() - 1);
    const r = 42 + rand() * 55;
    positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = r * Math.cos(phi);
    positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    sizes[i] = 0.8 + rand() * 2.2;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  return geometry;
}
