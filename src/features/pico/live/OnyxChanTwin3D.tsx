/**
 * OnyxChanTwin3D.tsx
 *
 * Live 3D twin of the OnyxChan robot: head yaw/pitch follow the servo angles, the whole robot tilts with the
 * IMU, and the screen shows the current expression. Plain three.js (no react-three), orbit with the mouse.
 */
import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { OnyxChanTelemetry } from './useOnyxChanLive';

const D2R = Math.PI / 180;
const REST_TILT = 12; // firmware's resting head tilt, degrees

/** Draws the robot's 320x240 screen for an expression (simplified from the firmware faces). */
function drawFace(ctx: CanvasRenderingContext2D, expr: string) {
  ctx.fillStyle = '#05070a';
  ctx.fillRect(0, 0, 320, 240);
  ctx.strokeStyle = ctx.fillStyle = '#f5f5f5';
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  const e = expr.toLowerCase();
  const eye = (x: number) => {
    ctx.beginPath();
    if (e === 'happy' || e === 'love' || e === 'shy') {
      ctx.arc(x, 112, 20, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
    } else if (e === 'sleepy' || e === 'doze') {
      ctx.moveTo(x - 20, 105);
      ctx.lineTo(x + 20, 105);
      ctx.stroke();
    } else if (e === 'dizzy') {
      ctx.moveTo(x - 16, 89);
      ctx.lineTo(x + 16, 121);
      ctx.moveTo(x + 16, 89);
      ctx.lineTo(x - 16, 121);
      ctx.stroke();
    } else {
      const r = e === 'surprised' || e === 'scared' ? 24 : 15;
      ctx.arc(x, 105, r, 0, Math.PI * 2);
      ctx.fill();
    }
  };
  eye(100);
  eye(220);
  ctx.beginPath();
  if (e === 'happy' || e === 'love') ctx.arc(160, 150, 26, Math.PI * 0.15, Math.PI * 0.85);
  else if (e === 'sad' || e === 'angry') ctx.arc(160, 185, 24, Math.PI * 1.2, Math.PI * 1.8);
  else if (e === 'surprised' || e === 'scared') ctx.arc(160, 170, 14, 0, Math.PI * 2);
  else {
    ctx.moveTo(140, 170);
    ctx.lineTo(180, 170);
  }
  ctx.stroke();
  if (e === 'love') {
    ctx.fillStyle = '#ff4d7a'; // heart drawn as a path, like the firmware overlay
    ctx.beginPath();
    ctx.arc(262, 52, 10, Math.PI, 0);
    ctx.arc(282, 52, 10, Math.PI, 0);
    ctx.lineTo(272, 78);
    ctx.closePath();
    ctx.fill();
  }
}

export const OnyxChanTwin3D: React.FC<{ telemetry: OnyxChanTelemetry | null }> = ({ telemetry }) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const tele = useRef<OnyxChanTelemetry | null>(telemetry);
  tele.current = telemetry;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    host.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
    camera.position.set(3.2, 2.4, 4.4);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 1, 0);
    controls.enablePan = false;
    controls.minDistance = 3;
    controls.maxDistance = 9;
    scene.add(new THREE.HemisphereLight(0xdde8ff, 0x202020, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(3, 5, 4);
    scene.add(sun);

    const shell = new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: 0.45, metalness: 0.2 });
    const robot = new THREE.Group(); // tilts with the IMU
    scene.add(robot);
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.75, 1.1), shell);
    body.position.y = 0.375;
    robot.add(body);
    const neck = new THREE.Group(); // pan (yaw), then tilt (pitch)
    neck.position.y = 0.8;
    robot.add(neck);
    const tilt = new THREE.Group();
    neck.add(tilt);
    const head = new THREE.Mesh(new THREE.BoxGeometry(1.45, 1.15, 1.0), shell);
    head.position.y = 0.6;
    tilt.add(head);

    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 240;
    const ctx = canvas.getContext('2d')!;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.9), new THREE.MeshBasicMaterial({ map: tex }));
    screen.position.set(0, 0.6, 0.501);
    tilt.add(screen);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(2.2, 48), new THREE.MeshStandardMaterial({ color: 0x15181d }));
    ground.rotation.x = -Math.PI / 2;
    scene.add(ground);

    let lastExpr = '';
    let base: { pitch: number; roll: number } | null = null; // IMU reading at rest, taken from the first frame
    const resize = () => {
      const w = host.clientWidth || 1, h = host.clientHeight || 1;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(host);
    resize();

    renderer.setAnimationLoop(() => {
      const t = tele.current;
      if (t) {
        // The IMU sits in the head: remove the servo tilt to estimate how the whole robot leans.
        const bodyPitch = t.pitch - (t.head_tilt_deg - REST_TILT);
        if (!base) base = { pitch: bodyPitch, roll: t.roll };
        const k = 0.2; // smoothing between 5 Hz samples
        neck.rotation.y += ((-t.head_pan_deg * D2R) - neck.rotation.y) * k;
        tilt.rotation.x += ((-(t.head_tilt_deg - REST_TILT) * D2R) - tilt.rotation.x) * k;
        robot.rotation.x += (((bodyPitch - base.pitch) * D2R) - robot.rotation.x) * k;
        robot.rotation.z += ((-(t.roll - base.roll) * D2R) - robot.rotation.z) * k;
        if (t.expression !== lastExpr) {
          lastExpr = t.expression;
          drawFace(ctx, lastExpr || 'neutral');
          tex.needsUpdate = true;
        }
      } else if (!lastExpr) {
        lastExpr = 'neutral';
        drawFace(ctx, 'neutral');
        tex.needsUpdate = true;
      }
      controls.update();
      renderer.render(scene, camera);
    });

    return () => {
      renderer.setAnimationLoop(null);
      ro.disconnect();
      controls.dispose();
      scene.traverse(o => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach(x => x.dispose());
      });
      tex.dispose();
      renderer.dispose();
      host.removeChild(renderer.domElement);
    };
  }, []);

  return <div ref={hostRef} className="w-full h-full min-h-[260px] [&>canvas]:w-full [&>canvas]:h-full" />;
};
