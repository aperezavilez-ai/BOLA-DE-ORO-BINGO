/* =====================================================================
   TOMBOLA 3D — escena WebGL (Three.js) de la esfera: cristal de verdad,
   bolas con brillo real y luz de estudio. NO tiene logica de sorteo:
   dibuja el MISMO estado que usa el canvas 2D (tombola.balls, marked,
   exiting, exitAnim), asi la cadena honesta de salida es la misma.
   Si WebGL o el CDN fallan, attach() devuelve false y queda el 2D.
   ===================================================================== */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const LETTER_OF = (n) => (n <= 15 ? 'B' : n <= 30 ? 'I' : n <= 45 ? 'N' : n <= 60 ? 'G' : 'O');
const BODY_COLORS = { B: 0x2563eb, I: 0xdc2626, N: 0xf1f4f7, G: 0x16a34a, O: 0x7c3aed };

function faceTexture(n) {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const x = c.getContext('2d');
  x.beginPath(); x.arc(64, 64, 60, 0, Math.PI * 2);
  const g = x.createRadialGradient(46, 42, 8, 64, 64, 62);
  g.addColorStop(0, '#ffffff'); g.addColorStop(0.75, '#eef0f3'); g.addColorStop(1, '#c3cad3');
  x.fillStyle = g; x.fill();
  x.lineWidth = 3; x.strokeStyle = 'rgba(0,0,0,0.20)'; x.stroke();
  x.fillStyle = '#5b6470';
  x.font = '800 26px Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(LETTER_OF(n), 64, 34);
  x.fillStyle = '#111827';
  x.font = '800 52px Arial, sans-serif';
  x.fillText(String(n), 64, 76);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  return t;
}

function attach(canvas2d, tombola, hooks) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  } catch (e) { return false; }
  if (!renderer) return false;

  const size = canvas2d.clientWidth || 300;
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1) * 1.5);
  renderer.setSize(size, size);
  renderer.domElement.className = canvas2d.className;
  renderer.domElement.style.width = size + 'px';
  renderer.domElement.style.height = size + 'px';
  canvas2d.parentNode.insertBefore(renderer.domElement, canvas2d.nextSibling);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
  camera.position.set(0, 0.18, 3.55);
  camera.lookAt(0, 0, 0);

  scene.add(new THREE.AmbientLight(0xffffff, 0.35));
  const key = new THREE.DirectionalLight(0xfff2d8, 1.6);
  key.position.set(-2.2, 3, 3.5);
  scene.add(key);
  const rim = new THREE.PointLight(0x9db8ff, 12, 20);
  rim.position.set(2.6, 0.8, -1.6);
  scene.add(rim);

  const gold = new THREE.MeshPhysicalMaterial({ color: 0xc9a227, metalness: 1, roughness: 0.28, envMapIntensity: 1.3 });
  const darkMetal = new THREE.MeshPhysicalMaterial({ color: 0x3a4150, metalness: 1, roughness: 0.35, envMapIntensity: 1.1 });

  // Esfera de cristal
  const glass = new THREE.Mesh(
    new THREE.SphereGeometry(1.03, 48, 32),
    new THREE.MeshPhysicalMaterial({
      color: 0xdfeaf5, metalness: 0, roughness: 0.05,
      transparent: true, opacity: 0.13, clearcoat: 1, clearcoatRoughness: 0.06,
      envMapIntensity: 1.6, depthWrite: false, side: THREE.DoubleSide
    })
  );
  scene.add(glass);

  // Aro dorado de la esfera
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.045, 0.035, 20, 72), gold);
  scene.add(ring);

  // Rejilla del soplador (fondo interior) + ventilador
  const grill = new THREE.Mesh(
    new THREE.CircleGeometry(0.34, 32),
    new THREE.MeshStandardMaterial({ color: 0x22262e, roughness: 0.7, metalness: 0.4 })
  );
  grill.position.set(0, -0.70, 0);
  grill.rotation.x = -Math.PI / 2.4;
  scene.add(grill);
  const fan = new THREE.Group();
  const bladeMat = new THREE.MeshStandardMaterial({ color: 0x8f96a3, roughness: 0.4, metalness: 0.8 });
  for (let k = 0; k < 3; k++) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.10, 0.015), bladeMat);
    blade.position.x = 0.16;
    const holder = new THREE.Group();
    holder.rotation.z = (k * Math.PI * 2) / 3;
    holder.add(blade);
    fan.add(holder);
  }
  fan.position.set(0, -0.70, 0.01);
  fan.rotation.x = -Math.PI / 2.4;
  scene.add(fan);

  // Puerto de salida metalico con boca oscura (lado derecho)
  const port = new THREE.Group();
  const portRing = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.028, 16, 36), gold);
  const portBody = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.105, 0.07, 32), darkMetal);
  portBody.rotation.z = Math.PI / 2;
  const portHole = new THREE.Mesh(
    new THREE.CircleGeometry(0.082, 32),
    new THREE.MeshBasicMaterial({ color: 0x07090d })
  );
  portHole.position.x = 0.037;
  portHole.rotation.y = Math.PI / 2;
  port.add(portRing, portBody, portHole);
  port.position.set(1.06, 0, 0);
  port.rotation.y = 0;
  portRing.rotation.y = Math.PI / 2;
  scene.add(port);

  // Bolas: cuerpo esferico brillante + disco con el numero mirando al publico
  const ballGeo = new THREE.SphereGeometry(1, 26, 20);
  const discGeo = new THREE.CircleGeometry(0.64, 28);
  const ballGroups = new Map();
  function ballGroup(n) {
    if (ballGroups.has(n)) return ballGroups.get(n);
    const grp = new THREE.Group();
    const body = new THREE.Mesh(ballGeo, new THREE.MeshPhysicalMaterial({
      color: BODY_COLORS[LETTER_OF(n)], roughness: 0.16, metalness: 0,
      clearcoat: 0.7, clearcoatRoughness: 0.12, envMapIntensity: 1.15
    }));
    const disc = new THREE.Mesh(discGeo, new THREE.MeshStandardMaterial({
      map: faceTexture(n), roughness: 0.35, metalness: 0, envMapIntensity: 0.7
    }));
    disc.position.z = 0.965;
    grp.add(body, disc);
    scene.add(grp);
    ballGroups.set(n, grp);
    return grp;
  }

  // Anillo dorado para la bola marcada / saliente
  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(1.28, 0.07, 12, 40),
    new THREE.MeshBasicMaterial({ color: 0xf3df94 })
  );
  halo.visible = false;
  scene.add(halo);

  const BALL_R3 = 13.5 / 148; // radio logico -> radio en la esfera unidad
  let raf = null;
  function frame() {
    raf = requestAnimationFrame(frame);
    const { CX, CY, R } = tombola;
    fan.rotation.z = -tombola.fanAngle;
    let haloTarget = null;
    for (const b of tombola.balls) {
      const grp = ballGroup(b.n);
      if (hooks.isDrawn(b.n) || b.n === tombola.exitedBall) { grp.visible = false; continue; }
      grp.visible = true;
      let s = BALL_R3;
      if (tombola.exitAnim && tombola.exitAnim.n === b.n) {
        s *= Math.max(0.12, 1 - (performance.now() - tombola.exitAnim.t0) / 230);
      }
      grp.scale.setScalar(s);
      const nx = (b.x - CX) / R;
      const ny = -(b.y - CY) / R;
      const depth = Math.sin(b.n * 12.9898) * 0.38 * Math.max(0, 1 - nx * nx - ny * ny);
      grp.position.set(nx, ny, depth + Math.sin(performance.now() / 900 + b.n) * 0.02);
      grp.rotation.z = -b.rot;
      if (b.n === tombola.marked || b.n === tombola.exiting) haloTarget = grp;
    }
    if (haloTarget) {
      halo.visible = true;
      halo.position.copy(haloTarget.position);
      const p = 1 + Math.sin(performance.now() / 160) * 0.10;
      halo.scale.setScalar(BALL_R3 * p);
    } else {
      halo.visible = false;
    }
    renderer.render(scene, camera);
  }
  frame();

  return {
    canvas: renderer.domElement,
    stop() { if (raf) cancelAnimationFrame(raf); }
  };
}

window.Tombola3D = { attach };
window.dispatchEvent(new Event('tombola3d-ready'));
