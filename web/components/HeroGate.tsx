"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { SCENE } from "@/lib/tokens";

/**
 * The Morblet gate: a brushed-metal gate. A stream of particles flows
 * through the grille; most pass and light up, a few are caught at the gate and fade.
 */
export default function HeroGate() {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
    if (!gl) return; // no WebGL: render nothing, the page still works

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const mobile = window.matchMedia("(max-width: 768px)").matches;

    const renderer = new THREE.WebGLRenderer({ canvas, context: gl as WebGL2RenderingContext, antialias: true, alpha: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvas.style.display = "block";
    canvas.setAttribute("aria-hidden", "true");
    el.appendChild(canvas);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
    camera.position.set(0, 0.35, 9.5);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

    // Brushed-metal roughness: fine streaks along the bars.
    const brush = document.createElement("canvas");
    brush.width = 1024;
    brush.height = 64;
    const bctx = brush.getContext("2d")!;
    bctx.fillStyle = SCENE.brushBase;
    bctx.fillRect(0, 0, brush.width, brush.height);
    for (let i = 0; i < 900; i++) {
      const y = Math.random() * brush.height;
      const v = 90 + Math.floor(Math.random() * 90);
      bctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
      bctx.fillRect(0, y, brush.width, Math.random() < 0.8 ? 1 : 2);
    }
    const roughTex = new THREE.CanvasTexture(brush);
    roughTex.wrapS = roughTex.wrapT = THREE.RepeatWrapping;
    roughTex.repeat.set(6, 1);

    const TURN = -0.62; // gate turned toward the text, face still readable
    const gate = new THREE.Group();
    scene.add(gate);

    const metal = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(SCENE.metal),
      metalness: 1,
      roughness: 0.24,
      roughnessMap: roughTex,
      clearcoat: 0.5,
      clearcoatRoughness: 0.18,
      envMapIntensity: 1.7,
    });
    const frameMetal = metal.clone();
    frameMetal.color = new THREE.Color(SCENE.frame);
    frameMetal.roughness = 0.38;

    // Frame: two posts and a lintel.
    const postGeo = new THREE.BoxGeometry(0.26, 3.5, 0.34);
    for (const x of [-1.62, 1.62]) {
      const post = new THREE.Mesh(postGeo, frameMetal);
      post.position.set(x, -0.05, 0);
      gate.add(post);
    }
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.3, 0.38), frameMetal);
    lintel.position.set(0, 1.78, 0);
    gate.add(lintel);

    // Grille: vertical bars ending in spikes, held by crossbars. The gaps are where traffic passes.
    const BARS = [-1.14, -0.57, 0, 0.57, 1.14];
    const barGeo = new THREE.CylinderGeometry(0.07, 0.07, 2.9, 24);
    const spikeGeo = new THREE.ConeGeometry(0.1, 0.34, 24);
    for (const x of BARS) {
      const bar = new THREE.Mesh(barGeo, metal);
      bar.position.set(x, 0.18, 0);
      gate.add(bar);
      const spike = new THREE.Mesh(spikeGeo, metal);
      spike.rotation.x = Math.PI;
      spike.position.set(x, -1.44, 0);
      gate.add(spike);
    }
    const crossGeo = new THREE.BoxGeometry(3.1, 0.09, 0.12);
    for (const y of [1.2, 0.4, -0.4]) {
      const cross = new THREE.Mesh(crossGeo, metal);
      cross.position.set(0, y, 0.06);
      gate.add(cross);
    }

    // Scan line sweeping down the gate.
    const bandMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(SCENE.scan), transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
    const band = new THREE.Mesh(new THREE.BoxGeometry(3.1, 0.018, 0.02), bandMat);
    band.position.z = 0.16;
    gate.add(band);

    gate.rotation.y = TURN;
    gate.rotation.x = 0.08;

    const key = new THREE.DirectionalLight(new THREE.Color(SCENE.keyLight), 2.2);
    key.position.set(3, 4, 6);
    scene.add(key);
    const rim = new THREE.PointLight(new THREE.Color(SCENE.rimLight), 18, 20, 2);
    rim.position.set(-3, 1.5, -3);
    scene.add(rim);
    scene.add(new THREE.AmbientLight(new THREE.Color(SCENE.ambient), 0.12));

    // Particle stream through the gate.
    const N = mobile ? 900 : 2200;
    const LEN = 7.5;
    const pos = new Float32Array(N * 3);
    const col = new Float32Array(N * 3);
    const alpha = new Float32Array(N);
    const size = new Float32Array(N);
    const speed = new Float32Array(N);
    const ang = new Float32Array(N);
    const rad = new Float32Array(N);
    const caught = new Uint8Array(N);
    const fade = new Float32Array(N);
    const axis = new THREE.Vector3(1, 0, 0).applyEuler(new THREE.Euler(0, TURN + Math.PI / 2, 0)).normalize();
    const side = new THREE.Vector3().crossVectors(axis, new THREE.Vector3(0, 1, 0)).normalize();
    const up = new THREE.Vector3().crossVectors(side, axis).normalize();
    const along = new Float32Array(N);

    const neutral = new THREE.Color(SCENE.particle);
    const passA = new THREE.Color(SCENE.passA);
    const passB = new THREE.Color(SCENE.passB);
    const bad = new THREE.Color(SCENE.caught);

    function spawn(i: number, anywhere: boolean) {
      along[i] = anywhere ? -LEN + Math.random() * LEN * 2 : -LEN - Math.random() * 1.5;
      ang[i] = Math.random() * Math.PI * 2;
      rad[i] = Math.sqrt(Math.random()) * 0.95;
      speed[i] = 0.9 + Math.random() * 0.9;
      size[i] = 0.6 + Math.random() * 1.6;
      caught[i] = Math.random() < 0.075 ? 1 : 0;
      fade[i] = 1;
      if (anywhere && caught[i] && along[i] > -0.05) along[i] = -LEN + Math.random() * (LEN - 0.2);
    }
    for (let i = 0; i < N; i++) spawn(i, true);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    geo.setAttribute("alpha", new THREE.BufferAttribute(alpha, 1));
    geo.setAttribute("psize", new THREE.BufferAttribute(size, 1));

    const pmat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uScale: { value: renderer.getPixelRatio() * 26 } },
      vertexShader: `
        attribute vec3 color; attribute float alpha; attribute float psize;
        varying vec3 vColor; varying float vAlpha;
        uniform float uScale;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = psize * uScale / -mv.z;
          gl_Position = projectionMatrix * mv;
          vColor = color; vAlpha = alpha;
        }`,
      fragmentShader: `
        varying vec3 vColor; varying float vAlpha;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float d = length(c);
          float a = smoothstep(0.5, 0.0, d);
          a *= a;
          gl_FragColor = vec4(vColor * 1.25, a * vAlpha);
        }`,
    });
    const points = new THREE.Points(geo, pmat);
    points.frustumCulled = false;
    scene.add(points);

    // Faint dust behind everything for depth.
    const DUST = mobile ? 250 : 600;
    const dpos = new Float32Array(DUST * 3);
    for (let i = 0; i < DUST; i++) {
      dpos[i * 3] = (Math.random() - 0.5) * 22;
      dpos[i * 3 + 1] = (Math.random() - 0.5) * 12;
      dpos[i * 3 + 2] = -4 - Math.random() * 10;
    }
    const dgeo = new THREE.BufferGeometry();
    dgeo.setAttribute("position", new THREE.BufferAttribute(dpos, 3));
    const dust = new THREE.Points(dgeo, new THREE.PointsMaterial({ color: new THREE.Color(SCENE.dust), size: 0.025, transparent: true, opacity: 0.55, depthWrite: false }));
    scene.add(dust);

    const tmp = new THREE.Vector3();
    const tmpC = new THREE.Color();
    function update(dt: number, t: number) {
      for (let i = 0; i < N; i++) {
        if (caught[i] && along[i] >= -0.12) {
          // Held at the gate: turn red and fade out.
          fade[i] -= dt * 1.4;
          if (fade[i] <= 0) spawn(i, false);
        } else {
          along[i] += speed[i] * dt;
          if (along[i] > LEN) spawn(i, false);
        }
        const x = along[i];
        const spread = 1 + 1.35 * Math.min(1, Math.pow(Math.abs(x) / LEN, 1.4) * 1.6);
        const r = rad[i] * spread;
        const a = ang[i] + x * 0.12;
        tmp.copy(axis).multiplyScalar(x).addScaledVector(side, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r);
        pos[i * 3] = tmp.x;
        pos[i * 3 + 1] = tmp.y;
        pos[i * 3 + 2] = tmp.z;

        const edge = Math.min(1, (LEN - Math.abs(x)) / 1.6);
        if (caught[i] && x >= -0.9) {
          tmpC.copy(neutral).lerp(bad, Math.min(1, (x + 0.9) / 0.8));
          alpha[i] = Math.max(0, fade[i]) * 0.95;
        } else if (x > 0) {
          tmpC.copy(neutral).lerp(i % 3 === 0 ? passB : passA, Math.min(1, x / 1.2));
          alpha[i] = 0.75 * edge;
        } else {
          tmpC.copy(neutral);
          alpha[i] = 0.45 * edge;
        }
        col[i * 3] = tmpC.r;
        col[i * 3 + 1] = tmpC.g;
        col[i * 3 + 2] = tmpC.b;
      }
      geo.attributes.position!.needsUpdate = true;
      geo.attributes.color!.needsUpdate = true;
      geo.attributes.alpha!.needsUpdate = true;
      const sweep = (t * 0.32) % 1;
      band.position.y = 1.5 - sweep * 2.95;
      bandMat.opacity = 0.7 * Math.sin(Math.PI * sweep);
      gate.rotation.z = Math.sin(t * 0.25) * 0.04;
    }

    const mouse = { x: 0, y: 0 };
    const onMove = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      mouse.x = ((e.clientX - r.left) / r.width - 0.5) * 2;
      mouse.y = ((e.clientY - r.top) / r.height - 0.5) * 2;
    };
    window.addEventListener("pointermove", onMove, { passive: true });

    const resize = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.position.z = w / h < 1 ? 11.5 : 9.5;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    let visible = true;
    const io = new IntersectionObserver(([e]) => {
      visible = !!e?.isIntersecting;
      if (visible) loop();
    });
    io.observe(el);

    const cleanup: (() => void)[] = [];
    let raf = 0;
    let last = performance.now();
    const start = last;
    let running = false;
    function frame(now: number) {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const t = (now - start) / 1000;
      const intro = Math.min(1, t / 1.4);
      const e = 1 - Math.pow(1 - intro, 3);
      gate.scale.setScalar(0.86 + 0.14 * e);
      gate.rotation.y = TURN - (1 - e) * 0.6;
      pmat.opacity = e;
      update(dt, t);
      camera.position.x += (mouse.x * 0.45 - camera.position.x) * 0.04;
      camera.position.y += (0.35 - mouse.y * 0.3 - camera.position.y) * 0.04;
      camera.lookAt(0, 0, 0);
      renderer.render(scene, camera);
      if (visible && !document.hidden) raf = requestAnimationFrame(frame);
      else running = false;
    }
    function loop() {
      if (running || reduced) return;
      running = true;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
    const onVis = () => {
      if (!document.hidden) loop();
    };
    document.addEventListener("visibilitychange", onVis);

    const still = () => {
      gate.scale.setScalar(1);
      gate.rotation.y = TURN;
      pmat.opacity = 1;
      update(0, 0);
      camera.lookAt(0, 0, 0);
      renderer.render(scene, camera);
    };
    if (reduced) {
      still();
      ro.disconnect();
      // Re-draw the still frame when the size changes, since nothing animates.
      const ro2 = new ResizeObserver(() => {
        resize();
        still();
      });
      ro2.observe(el);
      cleanup.push(() => ro2.disconnect());
    } else {
      loop();
    }
    if (process.env.NODE_ENV !== "production") {
      // Dev-only hook for checking the scene in a background tab, where rAF doesn't run.
      (window as unknown as { __hfFrame?: () => void }).__hfFrame = () => frame(performance.now() + 2000);
    }

    return () => {
      cleanup.forEach((f) => f());
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("visibilitychange", onVis);
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose?.();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
        else mat?.dispose?.();
      });
      roughTex.dispose();
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
      canvas.remove();
    };
  }, []);

  return <div ref={host} className="absolute inset-0" />;
}
