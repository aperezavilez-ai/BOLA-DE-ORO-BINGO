/* =====================================================================
   TOMBOLA 3D — jaula de bingo clasica en WebGL (Three.js), segun la
   referencia de Luis: jaula de alambre metalica, bolas brillantes de
   5 colores con disco blanco (letra y numero), manivela y copita.
   Sin dependencias fragiles: Three.js entra por import() dinamico con
   dos CDN de respaldo y el mapa de ambiente se genera en casa (sin
   addons). NO tiene logica de sorteo: dibuja el MISMO estado del 2D
   (tombola.balls, marked, exiting, exitAnim) — la cadena honesta de
   salida es la misma. Si algo falla, queda registrado en
   window.__tombola3DError y la pagina sigue con el canvas 2D.
   ===================================================================== */
(function () {
  const CDNS = [
    'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js',
    'https://unpkg.com/three@0.160.0/build/three.module.js'
  ];

  async function loadThree() {
    let lastErr = null;
    for (const url of CDNS) {
      try { return await import(/* @vite-ignore */ url); }
      catch (e) { lastErr = e; }
    }
    throw lastErr || new Error('sin CDN');
  }

  const LETTER_OF = (n) => (n <= 15 ? 'B' : n <= 30 ? 'I' : n <= 45 ? 'N' : n <= 60 ? 'G' : 'O');
  const BODY_COLORS = { B: 0x2563eb, I: 0xdc2626, N: 0xf1f4f7, G: 0x16a34a, O: 0x7c3aed };

  function faceTexture(THREE, n) {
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

  function studioEnv(THREE, renderer) {
    // Mini estudio de luz propio para los reflejos (sin addons)
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0a0c12);
    const mk = (w, h, color, intensity, pos, lookAt) => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity) })
      );
      m.position.set(...pos);
      m.lookAt(...lookAt);
      scene.add(m);
    };
    mk(6, 3, 0xffffff, 9, [0, 4, 1], [0, 0, 0]);        // softbox superior
    mk(4, 2.4, 0xffe3b0, 5, [-4, 1.2, 2], [0, 0, 0]);    // luz calida izquierda
    mk(4, 2.4, 0xbcd2ff, 5, [4, 0.8, 2], [0, 0, 0]);     // luz fria derecha
    mk(8, 2, 0x2e7d4f, 2.2, [0, -3.4, 1.5], [0, 0, 0]);  // rebote del fieltro
    const pmrem = new THREE.PMREMGenerator(renderer);
    const tex = pmrem.fromScene(scene, 0.06).texture;
    pmrem.dispose();
    return tex;
  }

  function attach(THREE, canvas2d, tombola, hooks) {
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch (e) { return false; }
    if (!renderer) return false;

    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1) * 1.5);
    renderer.setSize(300, 300);
    renderer.domElement.style.position = 'absolute';
    renderer.domElement.style.left = '0';
    renderer.domElement.style.top = '0';
    renderer.domElement.style.zIndex = '4';
    renderer.domElement.style.pointerEvents = 'none';
    canvas2d.parentNode.insertBefore(renderer.domElement, canvas2d.nextSibling);
    let fitted = false;
    let railStartX = 0, railEndX = 0, railGroup = null;
    function buildRail(hw) {
      if (railGroup) scene.remove(railGroup);
      railGroup = new THREE.Group();
      const x0 = machine.position.x + R + 0.10;
      const x1 = hw - 0.28;
      railStartX = x0; railEndX = x1;
      const len = Math.max(0.4, x1 - x0);
      const tube = new THREE.Mesh(
        new THREE.CylinderGeometry(0.145, 0.145, len, 28, 1, true),
        new THREE.MeshPhysicalMaterial({ color: 0xd6e6f5, transparent: true, opacity: 0.26, roughness: 0.05, metalness: 0, clearcoat: 1, envMapIntensity: 1.5, depthWrite: false, side: THREE.DoubleSide })
      );
      tube.rotation.z = Math.PI / 2;
      tube.position.set(x0 + len / 2, 0, 0);
      railGroup.add(tube);
      // Raya de luz sobre el tubo: asi se lee como cristal, no como capsula
      const streak = new THREE.Mesh(
        new THREE.CylinderGeometry(0.018, 0.018, len * 0.96, 8),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.38 })
      );
      streak.rotation.z = Math.PI / 2;
      streak.position.set(x0 + len / 2, 0.105, 0.055);
      railGroup.add(streak);
      for (const cx of [x0 + 0.03, x1 - 0.03]) {
        const collar = new THREE.Mesh(new THREE.TorusGeometry(0.148, 0.024, 14, 36), gold);
        collar.rotation.y = Math.PI / 2;
        collar.position.set(cx, 0, 0);
        railGroup.add(collar);
      }
      scene.add(railGroup);
    }
    function fit() {
      const w2 = canvas2d.clientWidth;
      const chEl = hooks.channelEl;
      const wCh = chEl ? chEl.clientWidth : 0;
      if (!w2) return false;
      const W = w2 + wCh + 26;
      const H = canvas2d.clientHeight || w2;
      renderer.setSize(W, H);
      renderer.domElement.style.width = W + 'px';
      renderer.domElement.style.height = H + 'px';
      camera.aspect = W / H;
      camera.updateProjectionMatrix();
      const hw = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.z * camera.aspect;
      machine.position.x = -hw + 1.45;
      buildRail(hw);
      if (chEl) chEl.classList.add('track-3d');
      canvas2d.style.visibility = 'hidden'; // invisible pero CONSERVA su caja: la camara no se colapsa ni la escena se derrama
      return true;
    }

    const scene = new THREE.Scene();
    scene.environment = studioEnv(THREE, renderer);

    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
    camera.position.set(0, 0.10, 4.35);
    camera.lookAt(0, -0.12, 0);

    scene.add(new THREE.AmbientLight(0xffffff, 0.35));
    const key = new THREE.DirectionalLight(0xfff2d8, 1.5);
    key.position.set(-2.2, 3, 3.5);
    scene.add(key);
    const rim = new THREE.PointLight(0x9db8ff, 12, 20);
    rim.position.set(2.6, 0.8, -1.6);
    scene.add(rim);

    const steel = new THREE.MeshPhysicalMaterial({ color: 0xc9ced6, metalness: 1, roughness: 0.30, envMapIntensity: 1.25 });
    const steelDark = new THREE.MeshPhysicalMaterial({ color: 0x59616e, metalness: 1, roughness: 0.42, envMapIntensity: 1.0 });
    const gold = new THREE.MeshPhysicalMaterial({ color: 0xc9a227, metalness: 1, roughness: 0.30, envMapIntensity: 1.3 });
    const wood = new THREE.MeshStandardMaterial({ color: 0x7a4a21, roughness: 0.6, metalness: 0 });

    const machine = new THREE.Group();
    scene.add(machine);

    /* ---- LA JAULA: aros horizontales + costillas verticales ---- */
    const cage = new THREE.Group();
    machine.add(cage);
    const R = 1.02;
    for (const y of [-0.78, -0.55, -0.30, 0, 0.30, 0.55, 0.78]) {
      const r = Math.sqrt(Math.max(0.05, 1 - (y * y) / (R * R))) * R;
      const ringGeo = new THREE.TorusGeometry(r, 0.011, 10, 64);
      const ringMesh = new THREE.Mesh(ringGeo, steel);
      ringMesh.rotation.x = Math.PI / 2;
      ringMesh.position.y = y;
      cage.add(ringMesh);
    }
    for (let k = 0; k < 10; k++) {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(R, 0.0095, 8, 64), steel);
      rib.rotation.y = (k * Math.PI) / 10;
      cage.add(rib);
    }
    // Aros polares (arriba y abajo) mas gruesos
    for (const y of [-0.97, 0.97]) {
      const cap = new THREE.Mesh(new THREE.TorusGeometry(0.30, 0.02, 10, 32), steelDark);
      cap.rotation.x = Math.PI / 2;
      cap.position.y = y;
      cage.add(cap);
    }
    // Eje lateral y bocas del eje
    for (const sx of [-1, 1]) {
      const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.16, 20), steelDark);
      axle.rotation.z = Math.PI / 2;
      axle.position.set(sx * (R + 0.06), 0, 0);
      machine.add(axle);
    }

    /* ---- Marco, base y manivela (como la foto) ---- */
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.30, 14), steelDark);
      post.position.set(sx * (R + 0.16), -0.62, 0);
      machine.add(post);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.045, 0.62), steelDark);
      foot.position.set(sx * (R + 0.16), -1.28, 0);
      machine.add(foot);
    }
    const tray = new THREE.Mesh(new THREE.BoxGeometry(2.75, 0.05, 0.95), steelDark);
    tray.position.set(0, -1.30, 0);
    machine.add(tray);
    // Manivela del lado derecho
    const crank = new THREE.Group();
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.42, 0.05), steelDark);
    arm.position.y = -0.16;
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.30, 16), wood);
    grip.rotation.z = Math.PI / 2;
    grip.position.set(0.17, -0.36, 0);
    crank.add(arm, grip);
    crank.position.set(R + 0.22, 0.10, 0);
    crank.rotation.z = -0.5;
    machine.add(crank);
    // Copita de la bola cantada, al frente de la base (como la foto)
    const cup = new THREE.Group();
    const cupWall = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.12, 0.11, 24, 1, true), gold);
    const cupBase = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.02, 24), gold);
    cupBase.position.y = -0.05;
    cup.add(cupWall, cupBase);
    cup.position.set(0, -1.22, 0.52);
    machine.add(cup);

    /* ---- Puerto de salida (lado derecho, hacia el canal) ---- */
    const port = new THREE.Group();
    const portRing = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.028, 16, 36), gold);
    portRing.rotation.y = Math.PI / 2;
    const portBody = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.105, 0.07, 32), steelDark);
    portBody.rotation.z = Math.PI / 2;
    const portHole = new THREE.Mesh(new THREE.CircleGeometry(0.082, 32), new THREE.MeshBasicMaterial({ color: 0x07090d }));
    portHole.position.x = 0.037;
    portHole.rotation.y = Math.PI / 2;
    port.add(portRing, portBody, portHole);
    port.position.set(R + 0.03, 0, 0);
    machine.add(port);

    /* ---- Bolas brillantes con su disco de letra y numero ---- */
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
        map: faceTexture(THREE, n), roughness: 0.35, metalness: 0, envMapIntensity: 0.7
      }));
      disc.position.z = 0.965;
      grp.add(body, disc);
      scene.add(grp);
      ballGroups.set(n, grp);
      return grp;
    }

    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(1.28, 0.07, 12, 40),
      new THREE.MeshBasicMaterial({ color: 0xf3df94 })
    );
    halo.visible = false;
    scene.add(halo);

    const BALL_R3 = 13.5 / 148;
    let raf = null;
    let travelAnim = null;
    function playTravel(n, ms, onDone) {
      const grp = ballGroup(n);
      travelAnim = { grp, n, t0: performance.now(), ms: Math.max(300, ms || 1300), onDone, dockedAt: null };
      return true;
    }
    function frame() {
      raf = requestAnimationFrame(frame);
      if (!fitted) fitted = fit();
      const { CX, CY, R: LR } = tombola;
      // La jaula gira despacio, como la mueve la manivela
      cage.rotation.y += 0.0016 * (tombola.agitation || 1);
      let haloTarget = null;
      for (const b of tombola.balls) {
        const grp = ballGroup(b.n);
        if (hooks.isDrawn(b.n) || b.n === tombola.exitedBall) { grp.visible = false; continue; }
        grp.visible = true;
        let sc = BALL_R3;
        if (tombola.exitAnim && tombola.exitAnim.n === b.n) {
          sc *= Math.max(0.12, 1 - (performance.now() - tombola.exitAnim.t0) / 230);
        }
        grp.scale.setScalar(sc);
        const nx = (b.x - CX) / LR;
        const ny = -(b.y - CY) / LR;
        const depth = Math.sin(b.n * 12.9898) * 0.38 * Math.max(0, 1 - nx * nx - ny * ny);
        grp.position.set(machine.position.x + nx, ny, depth + Math.sin(performance.now() / 900 + b.n) * 0.02); // las bolas viven en el espacio de la maquina
        grp.rotation.z = -b.rot;
        if (b.n === tombola.marked || b.n === tombola.exiting) haloTarget = grp;
      }
      if (travelAnim) {
        const ta = travelAnim;
        const k = Math.min(1, (performance.now() - ta.t0) / ta.ms);
        const ease = 1 - Math.pow(1 - k, 2);
        const x = railStartX + (railEndX - railStartX) * ease;
        ta.grp.visible = true;
        ta.grp.scale.setScalar(BALL_R3 * 1.02);
        ta.grp.position.set(x, Math.abs(Math.sin(k * Math.PI * 3)) * 0.022 * (1 - k), 0);
        ta.grp.rotation.z = -(x - railStartX) / BALL_R3;
        if (k >= 1) {
          if (!ta.dockedAt) ta.dockedAt = performance.now();
          else if (performance.now() - ta.dockedAt > 260) {
            ta.grp.visible = false;
            travelAnim = null;
            if (ta.onDone) ta.onDone();
          }
        }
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
    return { canvas: renderer.domElement, playTravel, stop() { if (raf) cancelAnimationFrame(raf); } };
  }

  let activeHandle = null;
  loadThree()
    .then((THREE) => {
      window.Tombola3D = {
        attach: (c, t, h) => { activeHandle = attach(THREE, c, t, h); return activeHandle; },
        playTravel: (n, ms, cb) => (activeHandle && activeHandle.playTravel ? activeHandle.playTravel(n, ms, cb) : false)
      };
      window.dispatchEvent(new Event('tombola3d-ready'));
    })
    .catch((err) => {
      window.__tombola3DError = 'CDN: ' + (err && err.message ? err.message : err);
      window.dispatchEvent(new Event('tombola3d-failed'));
    });
})();
