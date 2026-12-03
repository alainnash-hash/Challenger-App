"use client";

import { useEffect, useRef } from "react";

// Sunlit pool water for the season card and the intro: a tiled floor seen at a
// slight angle through moving ripples, with one side in shade so text stays
// readable. Touching it sends rings across the surface. It leans with the phone
// (motion sensors) and with the card's own tilt. Plain WebGL, no library.
// Without WebGL, or with reduced motion, the card's CSS background shows instead
// or a single still frame is drawn.

const VERTEX = "attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }";

const FRAGMENT = `
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform vec2 uTilt;
uniform float uOpen;
uniform float uScale;
uniform vec3 uTaps[6];

// Where a point on screen meets the pool floor. The pool is seen from a slight
// angle, so the far (top) edge shows more floor; uScale keeps tiles the same
// size on screen whatever the canvas height.
vec2 plane(vec2 uv) {
  vec2 s = uv - 0.5;
  float depth = 1.0 / (1.0 - (0.62 + uTilt.y * 0.12) * s.y);
  return vec2((s.x + uTilt.x * 0.05 * s.y) * uRes.x / uRes.y, s.y) * depth * uScale;
}

vec2 hash2(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453);
}
float hash1(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 9173.31); }

// Distance to the nearest border between drifting cells: thin bright lines,
// like sunlight focused by ripples.
float veins(vec2 p, float t) {
  vec2 g = floor(p);
  vec2 f = fract(p);
  float d1 = 8.0;
  float d2 = 8.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 o = vec2(float(x), float(y));
      vec2 r = o + 0.5 + 0.42 * sin(t + 6.2831 * hash2(g + o)) - f;
      float d = dot(r, r);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
    }
  }
  return sqrt(d2) - sqrt(d1);
}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = plane(uv);
  float t = uTime;

  // Touches: a ring spreads from each one, fades, and bends the floor as it passes.
  vec2 push = vec2(0.0);
  float crest = 0.0;
  for (int i = 0; i < 6; i++) {
    float age = t - uTaps[i].z;
    if (uTaps[i].z > 0.0 && age < 3.5) {
      vec2 away = p - plane(uTaps[i].xy);
      float dist = length(away);
      float x = dist - age * 1.5;
      float wave = sin(x * 26.0) * exp(-x * x * 14.0) * exp(-age * 1.1) / (1.0 + dist * 0.8);
      push += away / (dist + 0.001) * wave;
      crest += wave;
    }
  }

  // A slow swell that bends whatever is seen through the surface.
  vec2 swell = vec2(
    sin(p.y * 5.0 + t * 0.9) + sin((p.x + p.y) * 3.1 - t * 0.6),
    cos(p.x * 4.3 - t * 0.8) + sin((p.x - p.y) * 2.7 + t * 0.7));
  vec2 bend = swell * 0.011 + uTilt * 0.06 + push * 0.04;

  // Pool floor: small mosaic tiles in mixed turquoise with pale grout.
  vec2 tp = (p + bend) * 14.0;
  vec2 tf = fract(tp);
  float mixTile = hash1(floor(tp));
  vec3 tile = mix(vec3(0.13, 0.62, 0.86), vec3(0.42, 0.83, 0.95), mixTile * mixTile);
  float inTile = smoothstep(0.0, 0.09, min(min(tf.x, tf.y), min(1.0 - tf.x, 1.0 - tf.y)));
  tile = mix(vec3(0.60, 0.89, 0.97), tile, inTile);

  // Light: two vein layers drifting against each other, shifted by the tilt.
  // The lines are curled first so they flow like water rather than cracked glass.
  vec2 cp = (p + bend * 2.5) * 2.6 + uTilt * 0.7;
  cp += 0.38 * vec2(sin(cp.y * 1.7 + t * 0.6) + sin(cp.y * 3.3 - t * 0.4), cos(cp.x * 1.5 - t * 0.5) + cos(cp.x * 2.9 + t * 0.7));
  float v = min(veins(cp, t * 0.7), veins(cp * 1.37 + 7.0, t * 0.9 + 2.0));
  float light = pow(1.0 - smoothstep(0.0, 0.34, v), 4.0) + 0.35 * pow(1.0 - smoothstep(0.0, 0.75, v), 2.0);

  // Shade over the text side, with a soft edge that wobbles with the water.
  float edge = 0.66 + 0.03 * sin(p.y * 6.0 + t * 0.5) + uTilt.x * 0.06;
  float sun = smoothstep(edge - 0.16, edge + 0.10, uv.x + (uv.y - 0.5) * 0.22);
  // The pool edge also shades the strip along the bottom, under the progress row.
  sun *= smoothstep(0.20, 0.44, uv.y + 0.02 * sin(p.x * 5.0 + t * 0.6));
  // An open pool has no text to protect: sunlit throughout, a little deeper toward the edges.
  sun = mix(sun, 1.0 - 0.35 * smoothstep(0.25, 0.85, distance(uv, vec2(0.5))), uOpen);

  vec3 col = tile * mix(vec3(0.16, 0.38, 0.70), vec3(1.0), sun);
  col += light * mix(0.06, mix(0.42, 0.30, uOpen), sun) * vec3(0.85, 0.97, 1.0);
  // Ring crests catch the light, troughs dim; the far end of the pool is a little deeper in tone.
  col += max(crest, 0.0) * mix(0.25, 0.8, sun) * vec3(0.9, 0.98, 1.0);
  col *= 1.0 - 0.22 * max(-crest, 0.0);
  col *= 1.0 - 0.14 * smoothstep(0.35, 1.0, uv.y);
  gl_FragColor = vec4(col, 1.0);
}`;

type MotionEvents = typeof DeviceOrientationEvent & { requestPermission?: () => Promise<"granted" | "denied"> };
const clamp = (value: number) => Math.min(Math.max(value, -1), 1);

export function PoolWater({ open = false }: { open?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const card = canvas?.parentElement;
    if (!canvas || !card || typeof WebGLRenderingContext === "undefined") return;
    const gl = canvas.getContext("webgl", { alpha: false, antialias: false, powerPreference: "low-power" });
    if (!gl) return;

    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const shader = gl.createShader(type);
      if (!shader) return;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.bindAttribLocation(program, 0, "p");
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const uRes = gl.getUniformLocation(program, "uRes");
    const uTime = gl.getUniformLocation(program, "uTime");
    const uTilt = gl.getUniformLocation(program, "uTilt");
    gl.uniform1f(gl.getUniformLocation(program, "uOpen"), open ? 1 : 0);
    const uScale = gl.getUniformLocation(program, "uScale");
    const uTaps = gl.getUniformLocation(program, "uTaps");
    canvas.dataset.live = "";

    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let tiltX = 0;
    let tiltY = 0;
    let phoneX = 0;
    let phoneY = 0;
    let rest: [number, number] | null = null;
    let frame = 0;
    let visible = true;

    // The last six touches: where (0 to 1 across the canvas, y up) and when.
    const taps = new Float32Array(18);
    let nextTap = 0;
    let lastTap = 0;
    const onTouch = (event: PointerEvent) => {
      // Dragging a pressed finger or mouse draws a trail of rings.
      if (event.type === "pointermove" && (event.buttons === 0 || performance.now() - lastTap < 90)) return;
      const box = canvas.getBoundingClientRect();
      lastTap = performance.now();
      taps.set([(event.clientX - box.left) / box.width, 1 - (event.clientY - box.top) / box.height, lastTap / 1000], nextTap * 3);
      nextTap = (nextTap + 1) % 6;
      canvas.dataset.ripples = String(Number(canvas.dataset.ripples ?? 0) + 1);
    };
    if (!still) {
      card.addEventListener("pointerdown", onTouch);
      card.addEventListener("pointermove", onTouch);
    }

    // Phone tilt, measured from how the phone was held when motion first arrived.
    const onMotion = (event: DeviceOrientationEvent) => {
      if (event.beta === null || event.gamma === null) return;
      rest ??= [event.gamma, event.beta];
      phoneX = clamp((event.gamma - rest[0]) / 25);
      phoneY = clamp((rest[1] - event.beta) / 25);
    };
    // iOS only shares motion after a tap and its own permission prompt.
    const askForMotion = () => {
      (DeviceOrientationEvent as MotionEvents).requestPermission?.()
        .then((answer) => { if (answer === "granted") window.addEventListener("deviceorientation", onMotion); })
        .catch(() => undefined);
    };
    const motion = typeof DeviceOrientationEvent === "undefined" ? null : DeviceOrientationEvent as MotionEvents;
    if (motion && !still) {
      // The intro lasts seconds, so it never asks for motion access.
      if (typeof motion.requestPermission === "function") { if (!open) card.addEventListener("pointerup", askForMotion, { once: true }); }
      else window.addEventListener("deviceorientation", onMotion);
    }

    const draw = (now: number) => {
      // Full-screen water is drawn a little coarser to stay smooth on phones.
      const scale = Math.min(window.devicePixelRatio || 1, open ? 1.5 : 2);
      const width = Math.round(canvas.clientWidth * scale);
      const height = Math.round(canvas.clientHeight * scale);
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
        gl.viewport(0, 0, width, height);
      }
      // The card's own lean (see TiltCard) adds to the phone's.
      const leanX = parseFloat(card.style.getPropertyValue("--tilt-y")) / 9 || 0;
      const leanY = parseFloat(card.style.getPropertyValue("--tilt-x")) / 9 || 0;
      tiltX += (clamp(phoneX + leanX) - tiltX) * 0.08;
      tiltY += (clamp(phoneY + leanY) - tiltY) * 0.08;
      gl.uniform2f(uRes, width, height);
      gl.uniform1f(uScale, Math.max(canvas.clientHeight / 236, 1));
      gl.uniform1f(uTime, still ? 0 : now / 1000);
      gl.uniform2f(uTilt, tiltX, tiltY);
      gl.uniform3fv(uTaps, taps);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (!still && visible) frame = requestAnimationFrame(draw);
    };

    // Stop drawing while the card is scrolled out of view.
    const watcher = new IntersectionObserver(([entry]) => {
      visible = entry?.isIntersecting ?? true;
      cancelAnimationFrame(frame);
      if (visible) frame = requestAnimationFrame(draw);
    });
    watcher.observe(canvas);

    return () => {
      cancelAnimationFrame(frame);
      watcher.disconnect();
      window.removeEventListener("deviceorientation", onMotion);
      card.removeEventListener("pointerup", askForMotion);
      card.removeEventListener("pointerdown", onTouch);
      card.removeEventListener("pointermove", onTouch);
    };
  }, [open]);

  return <canvas ref={ref} className="pool-water" aria-hidden="true" />;
}
