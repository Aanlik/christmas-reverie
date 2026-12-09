export const TREE_PARTICLE_VERT = /* glsl */ `
  attribute vec3 aNebulaPos;
  attribute vec3 aScatterPos;
  attribute float aSize;
  attribute float aSeed;
  attribute float aBirth;
  attribute float aColorIdx;

  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uGrow;
  uniform float uMorph;
  uniform float uScatter;
  uniform float uGlobe;
  uniform float uAudio;
  uniform float uReducedMotion;
  uniform float uDim;
  uniform vec3 uColor0;
  uniform vec3 uColor1;
  uniform vec3 uColor2;
  uniform vec3 uColor3;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vTwinkle;

  vec3 pickColor(float idx) {
    if (idx < 0.25) return mix(uColor0, uColor1, idx * 4.0);
    if (idx < 0.55) return mix(uColor1, uColor2, (idx - 0.25) / 0.30);
    if (idx < 0.85) return mix(uColor2, uColor3, (idx - 0.55) / 0.30);
    return mix(uColor3, uColor0, (idx - 0.85) / 0.15);
  }

  void main() {
    float motion = 1.0 - uReducedMotion;

    // Staggered intro birth along spiral height
    float reveal = smoothstep(aBirth - 0.06, aBirth + 0.03, uGrow);
    float birthFlash = sin(clamp((uGrow - (aBirth - 0.06)) / 0.09, 0.0, 1.0) * 3.14159);

    // Staggered tree <-> nebula morph preserving spatial trajectory
    float localMorph = clamp((uMorph - aSeed * 0.24) / 0.76, 0.0, 1.0);
    float easedMorph = localMorph * localMorph * (3.0 - 2.0 * localMorph);

    vec3 treeP = position;
    // Spiral swirl arc during intro reveal
    if (reveal < 0.999) {
      float swirlAngle = (1.0 - reveal) * 2.6;
      float cs = cos(swirlAngle);
      float sn = sin(swirlAngle);
      treeP.xz = mat2(cs, -sn, sn, cs) * treeP.xz * mix(0.28, 1.0, reveal);
      treeP.y -= (1.0 - reveal) * 1.4;
    }

    vec3 nebP = aNebulaPos;
    float orbit = uTime * 0.08 * motion * easedMorph;
    float co = cos(orbit);
    float so = sin(orbit);
    nebP.xz = mat2(co, -so, so, co) * nebP.xz;

    float localScatter = clamp((uScatter - aSeed * 0.28) / 0.72, 0.0, 1.0);
    float easedScatter = localScatter * localScatter * (3.0 - 2.0 * localScatter);
    vec3 scatP = aScatterPos;
    float scatDrift = uTime * 0.045 * motion * easedScatter;
    scatP.xz = mat2(cos(scatDrift), -sin(scatDrift), sin(scatDrift), cos(scatDrift)) * scatP.xz;

    vec3 finalPos = mix(treeP, nebP, easedMorph);
    finalPos = mix(finalPos, scatP, easedScatter);

    // Subtle organic breathing
    float breath = sin(uTime * 1.4 + aSeed * 19.0) * 0.04 * motion;
    finalPos += normalize(finalPos + vec3(0.0001)) * breath * (1.0 + uAudio * 1.8);

    vec4 mvPos = modelViewMatrix * vec4(finalPos, 1.0);
    gl_Position = projectionMatrix * mvPos;

    float twinkle = 0.68 + 0.32 * sin(uTime * (2.2 + aSeed * 3.1) + aSeed * 43.0);
    twinkle = mix(1.0, twinkle, motion);
    vTwinkle = twinkle;

    // HDR highlights for bright silver/gold/crystal tiers without saturating tree core to solid white
    vec3 baseCol = pickColor(aColorIdx);
    float sparkleBoost = smoothstep(0.88, 0.995, sin(uTime * 3.6 + aSeed * 91.0) * 0.5 + 0.5);
    float hdrGain = 0.72 + sparkleBoost * 0.55 * motion + birthFlash * 0.75 + uAudio * 0.22;
    vColor = baseCol * hdrGain * uDim;
    vAlpha = reveal * (0.42 + 0.28 * twinkle) * uDim;

    float viewDepthFactor = mix(15.0 / max(-mvPos.z, 2.5), 18.0 / max(-mvPos.z, 1.2), max(uMorph, uScatter));
    float perspectiveSize = aSize * uPixelRatio * viewDepthFactor;
    float maxPt = mix(16.0, 26.0, max(uMorph, uScatter));
    gl_PointSize = clamp(perspectiveSize * (0.85 + 0.22 * twinkle), 1.0, maxPt);
  }
`;

export const TREE_PARTICLE_FRAG = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vTwinkle;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;

    // Soft core + subtle diamond cross flare
    float core = exp(-d * d * 18.0);
    float crossFlare = exp(-abs(uv.x) * 14.0) * exp(-abs(uv.y) * 5.0)
                     + exp(-abs(uv.y) * 14.0) * exp(-abs(uv.x) * 5.0);
    float shape = clamp(core + crossFlare * 0.32 * vTwinkle, 0.0, 1.0);

    gl_FragColor = vec4(vColor, vAlpha * shape);
  }
`;

export const GALAXY_BASE_VERT = /* glsl */ `
  attribute float aRadius;
  attribute float aAngle;
  attribute float aSize;
  attribute float aSeed;

  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uGrow;
  uniform float uMorph;
  uniform float uScatter;
  uniform float uGlobe;
  uniform float uAudio;
  uniform float uReducedMotion;
  uniform vec3 uCrestColor;
  uniform vec3 uMidColor;
  uniform vec3 uDeepColor;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    float motion = 1.0 - uReducedMotion;
    float baseReveal = smoothstep(0.0, 0.26, uGrow);
    float angle = aAngle + uTime * (0.055 + 0.06 / (1.0 + aRadius * 0.4)) * motion;

    // Gentle ripples driven by time + real AnalyserNode audio energy
    float wave = sin(aRadius * 1.45 - uTime * 1.8 * motion + aAngle * 2.0)
               * (0.14 + uAudio * 0.65) * motion;
    float r = aRadius * mix(0.2, 1.0, baseReveal) * mix(1.0, 1.28, uMorph) * mix(1.0, 1.75, uScatter) * mix(1.0, 0.52, uGlobe);

    vec3 pos = vec3(
      cos(angle) * r,
      -5.35 + wave + (aSeed - 0.5) * (0.18 + uScatter * 5.5),
      sin(angle) * r
    );

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPos;

    float radialT = clamp(aRadius / 9.2, 0.0, 1.0);
    vec3 col = mix(uCrestColor, uMidColor, smoothstep(0.05, 0.58, radialT));
    col = mix(col, uDeepColor, smoothstep(0.55, 1.0, radialT));

    float crestGlow = smoothstep(0.0, 0.35, 1.0 - radialT) * (0.3 + uAudio * 0.5);
    vColor = col * (1.0 + crestGlow);

    float edgeFade = 1.0 - smoothstep(0.72, 1.0, radialT);
    vAlpha = baseReveal * edgeFade * (0.45 + 0.45 * sin(uTime * 1.7 + aSeed * 31.0) * 0.5 + 0.35);

    gl_PointSize = clamp(aSize * uPixelRatio * (16.0 / max(-mvPos.z, 2.5)), 1.0, 14.0);
  }
`;

export const GALAXY_BASE_FRAG = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;
    float alpha = exp(-d * d * 14.0) * vAlpha;
    gl_FragColor = vec4(vColor, alpha);
  }
`;

export const BACKGROUND_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.9999, 1.0);
  }
`;

export const BACKGROUND_FRAG = /* glsl */ `
  uniform vec3 uBgDeep;
  uniform vec3 uBgMid;
  uniform vec3 uAuroraTop;
  uniform vec3 uAuroraBottom;
  uniform float uTime;
  uniform float uReducedMotion;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  void main() {
    float motion = 1.0 - uReducedMotion;
    vec3 base = mix(uBgDeep, uBgMid, smoothstep(0.0, 0.85, vUv.y));

    // Low-contrast aurora / deep-space nebula band behind the tree
    float t = uTime * 0.05 * motion;
    float n1 = noise(vec2(vUv.x * 3.2 + t, vUv.y * 2.4 - t * 0.6));
    float n2 = noise(vec2(vUv.x * 6.0 - t * 0.8, vUv.y * 4.5 + t * 0.4));
    float ribbon = smoothstep(0.32, 0.82, n1 * 0.65 + n2 * 0.35);
    float horizonMask = smoothstep(0.08, 0.55, vUv.y) * (1.0 - smoothstep(0.68, 1.0, vUv.y));
    vec3 auroraCol = mix(uAuroraBottom, uAuroraTop, vUv.y);
    vec3 col = mix(base, base + auroraCol * 0.28, ribbon * horizonMask);

    // Gentle radial vignette so edges stay calm
    float dist = length(vUv - vec2(0.5, 0.52));
    col *= 1.0 - smoothstep(0.38, 0.92, dist) * 0.26;
    gl_FragColor = vec4(col, 1.0);
  }
`;
