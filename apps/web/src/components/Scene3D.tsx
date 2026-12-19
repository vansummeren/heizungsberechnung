import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Floor } from '@hb/shared';
import { modelBounds, pipeRadius, type HouseModel, type RoomTone } from '../lib/model3d';

// FR-01d: draws the model of lib/model3d.ts. Renders on demand (after a change or a
// camera move), not in a loop, so an open 3D view does not drain a phone battery.

/** Theme colours from the CSS variables, so light and dark mode match the rest of the app. */
function palette() {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return {
    ink: v('--ink', '#1c1917'),
    muted: v('--ink-muted', '#57534e'),
    hairline: v('--hairline', '#e7e5e4'),
    tone: {
      too_cold: v('--cold', '#1d4ed8'),
      perfect: v('--perfect', '#15803d'),
      too_warm: v('--warm', '#c2410c'),
      undersized: '#7c3aed',
      none: v('--ink-muted', '#57534e'),
    } satisfies Record<RoomTone, string>,
    supply: { low: v('--supply-low', '#0f766e'), medium: v('--gate', '#a16207'), high: v('--supply-high', '#b91c1c') },
  };
}

export const UNDERSIZED_COLOUR = '#7c3aed';

interface Props {
  model: HouseModel;
  /** Plan images by floor id, shown on the floor when wanted. */
  plans: Map<string, { floor: Floor; url: string }> | null;
  /** Changes when the camera should frame the house again. */
  resetKey: number;
  onPick: (roomId: string | null) => void;
  onError: () => void;
}

export function Scene3D({ model, plans, resetKey, onPick, onError }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const ctx = useRef<{
    renderer: THREE.WebGLRenderer;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    scene: THREE.Scene;
    render: () => void;
  } | null>(null);
  const [framed, setFramed] = useState(-1);

  // Renderer, camera and controls live as long as the component.
  useEffect(() => {
    const el = host.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      onError();
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.domElement.setAttribute('data-testid', 'scene-canvas');
    renderer.domElement.style.touchAction = 'none';
    el.appendChild(renderer.domElement);
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 1000);
    const controls = new OrbitControls(camera, renderer.domElement);
    const scene = new THREE.Scene();
    const render = () => renderer.render(scene, camera);
    controls.addEventListener('change', render);

    const resize = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      renderer.setSize(w, h);
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
      render();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);

    // A tap (not a drag) picks the room under it.
    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => (down = { x: e.clientX, y: e.clientY });
    const onUp = (e: PointerEvent) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
      const r = renderer.domElement.getBoundingClientRect();
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
      const hit = ray.intersectObjects(scene.children, true).find((h) => h.object.userData.roomId);
      onPick(hit ? (hit.object.userData.roomId as string) : null);
    };
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);

    ctx.current = { renderer, camera, controls, scene, render };
    resize();
    return () => {
      ro.disconnect();
      controls.dispose();
      disposeScene(scene);
      renderer.dispose();
      renderer.domElement.remove();
      ctx.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The scene is rebuilt whenever the model changes; it is small.
  useEffect(() => {
    const c = ctx.current;
    if (!c) return;
    disposeScene(c.scene);
    c.scene.clear();
    const colours = palette();
    c.scene.add(new THREE.AmbientLight(0xffffff, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(10, 25, 15);
    c.scene.add(sun);

    const loader = new THREE.TextureLoader();
    for (const f of model.floors) {
      const plan = plans?.get(f.id);
      if (plan && f.plan) {
        const texture = loader.load(plan.url, () => c.render());
        texture.colorSpace = THREE.SRGBColorSpace;
        const mesh = new THREE.Mesh(
          new THREE.PlaneGeometry(f.plan.widthM, f.plan.heightM),
          new THREE.MeshBasicMaterial({ map: texture, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }),
        );
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(f.plan.widthM / 2, f.y + 0.005, f.plan.heightM / 2);
        c.scene.add(mesh);
      } else {
        const b = f.bounds;
        const w = b.maxX - b.minX + 2;
        const d = b.maxZ - b.minZ + 2;
        const slab = new THREE.Mesh(
          new THREE.BoxGeometry(w, 0.05, d),
          new THREE.MeshStandardMaterial({ color: colours.hairline, transparent: true, opacity: 0.6 }),
        );
        slab.position.set((b.minX + b.maxX) / 2, f.y - 0.025, (b.minZ + b.maxZ) / 2);
        c.scene.add(slab);
      }
    }

    for (const r of model.rooms) {
      const f = model.floors.find((x) => x.id === r.floorId)!;
      const colour = new THREE.Color(colours.tone[r.tone]);
      let geometry: THREE.BufferGeometry;
      if (r.shape.kind === 'outline') {
        // Shape in the x/z plane: extrude along +z, then turn it upright.
        const shape = new THREE.Shape(r.shape.points.map(([x, z]) => new THREE.Vector2(x, -z)));
        geometry = new THREE.ExtrudeGeometry(shape, { depth: r.height * 0.95, bevelEnabled: false });
        geometry.rotateX(-Math.PI / 2);
        geometry.translate(0, f.y, 0);
      } else {
        geometry = new THREE.BoxGeometry(r.shape.width, r.height * 0.95, r.shape.depth);
        geometry.translate(r.shape.center[0], f.y + (r.height * 0.95) / 2, r.shape.center[1]);
      }
      const mesh = new THREE.Mesh(
        geometry,
        new THREE.MeshStandardMaterial({ color: colour, transparent: true, opacity: r.tone === 'none' ? 0.12 : 0.35, depthWrite: false }),
      );
      mesh.userData.roomId = r.id;
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry), new THREE.LineBasicMaterial({ color: colour }));
      c.scene.add(mesh, edges);
    }

    for (const n of model.nodes) {
      const size: [number, number, number] = n.kind === 'generator' ? [0.8, 1.6, 0.7] : [0.8, 0.6, 0.2];
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(...size),
        new THREE.MeshStandardMaterial({ color: n.kind === 'generator' ? colours.ink : colours.supply.medium }),
      );
      mesh.position.set(...n.position);
      c.scene.add(mesh);
    }

    for (const p of model.pipes) {
      const curve = new THREE.CurvePath<THREE.Vector3>();
      for (let i = 1; i < p.points.length; i++) {
        curve.add(new THREE.LineCurve3(new THREE.Vector3(...p.points[i - 1]!), new THREE.Vector3(...p.points[i]!)));
      }
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(curve, Math.max(8, p.points.length * 8), pipeRadius(p.diameterMm), 8, false),
        new THREE.MeshStandardMaterial({ color: colours.supply[p.level] }),
      );
      c.scene.add(tube);
    }
    c.render();
  }, [model, plans]);

  // Frame the house: on first draw and when asked.
  useEffect(() => {
    const c = ctx.current;
    if (!c || framed === resetKey) return;
    const { min, max } = modelBounds(model);
    const center = new THREE.Vector3((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
    const size = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2], 4);
    const dist = size * 1.2;
    c.camera.position.set(center.x + dist * 0.7, center.y + dist * 0.8, center.z + dist * 1.1);
    c.controls.target.copy(center);
    c.controls.update();
    c.render();
    setFramed(resetKey);
  }, [model, resetKey, framed]);

  return <div ref={host} className="h-[65vh] min-h-80 w-full overflow-hidden rounded-lg border border-hairline bg-surface" />;
}

function disposeScene(scene: THREE.Scene) {
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    mesh.geometry?.dispose();
    const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
    for (const m of mats) {
      (m as THREE.MeshBasicMaterial).map?.dispose();
      m.dispose();
    }
  });
}
