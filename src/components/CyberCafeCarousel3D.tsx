import React, { useEffect, useRef } from 'react';
import gsap from 'gsap';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { buildCarouselGameModel } from '../systems/carouselModels';
import { getSurfaceTextureSource, onTexturesUpdated } from '../systems/textures';
import type { GameId, GameMeta } from '../types/classics';

export interface CyberCafeCarousel3DProps {
  games: readonly GameMeta[];
  activeIndex: number;
  onSelectIndex: (index: number) => void;
  onPokeCenterModel?: (gameId: GameId) => void;
}

const ITEM_SPACING = 2.75;

function shortestWrappedDelta(fromPos: number, toIndex: number, len: number): number {
  if (len <= 1) return 0;
  const fromMod = ((fromPos % len) + len) % len;
  let d = ((toIndex - fromMod) % len + len) % len;
  if (d > len / 2) d -= len;
  return d;
}

declare global {
  interface Window {
    __PANTHEON_CAROUSEL_STATS__?: {
      drawCalls: number;
      triangles: number;
      fps: number;
      activeGameId: string;
      scrollPos: number;
      pokeCount: number;
    };
  }
}

export const CyberCafeCarousel3D: React.FC<CyberCafeCarousel3DProps> = ({
  games,
  activeIndex,
  onSelectIndex,
  onPokeCenterModel,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const gamesRef = useRef(games);
  const activeIndexRef = useRef(activeIndex);
  const onSelectRef = useRef(onSelectIndex);
  const onPokeRef = useRef(onPokeCenterModel);
  const scrollStateRef = useRef<{ pos: number }>({ pos: activeIndex });
  const holoPulseRef = useRef<{ value: number }>({ value: 0 });
  const pokeCountRef = useRef<number>(0);

  gamesRef.current = games;
  activeIndexRef.current = activeIndex;
  onSelectRef.current = onSelectIndex;
  onPokeRef.current = onPokeCenterModel;

  // Refs to Three.js scene structures updated when games or activeIndex change
  const sceneStateRef = useRef<{
    rowGroup: THREE.Group;
    items: Array<{
      id: GameId;
      holder: THREE.Group;
      spinner: THREE.Group;
      shadow: THREE.Mesh;
      floatState: { lift: number; scale: number };
      pokeState: { hopY: number; spinOffset: number; scaleX: number; scaleY: number; tiltZ: number };
    }>;
    holoAccentMat: THREE.MeshBasicMaterial;
  } | null>(null);

  // Build Three.js renderer + static Cyberpunk Cafe table once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || window.innerWidth || 1280;
    const height = container.clientHeight || window.innerHeight || 720;

    const scene = new THREE.Scene();

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 60);
    const applyCameraFraming = (w: number, h: number) => {
      const aspect = w / Math.max(1, h);
      camera.aspect = aspect;
      if (aspect < 0.85) {
        // Portrait phone framing: pull back & slightly higher so centered model + neighbors fit cleanly
        camera.fov = 44;
        camera.position.set(0, 2.25, 8.2);
        camera.lookAt(0, 0.25, 0);
      } else {
        // Desktop / landscape framing
        camera.fov = 36;
        camera.position.set(0, 1.98, 6.25);
        camera.lookAt(0, 0.36, 0);
      }
      camera.updateProjectionMatrix();
    };
    applyCameraFraming(width, height);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // RoomEnvironment IBL for rich PBR sheen without heavy lighting cost
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;

    // 3-Point Cyberpunk Neon Cafe Lighting
    const hemi = new THREE.HemisphereLight('#6ce7ff', '#250e36', 0.65);
    scene.add(hemi);

    const keyCyan = new THREE.DirectionalLight('#5ef2ff', 1.45);
    keyCyan.position.set(-4.5, 6.2, 5.0);
    scene.add(keyCyan);

    const rimPink = new THREE.DirectionalLight('#ff3ca6', 1.25);
    rimPink.position.set(4.8, 3.8, -3.5);
    scene.add(rimPink);

    const cafePendant = new THREE.PointLight('#ffd28c', 2.4, 15, 1.6);
    cafePendant.position.set(0, 4.2, 1.4);
    scene.add(cafePendant);

    // === 3D Cyberpunk Cafe Countertop ===
    const tableGroup = new THREE.Group();
    const createTableTexture = () => {
      const src = getSurfaceTextureSource('cafeTable');
      if (!src) return null;
      const t = new THREE.Texture(src);
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(9, 2);
      t.colorSpace = THREE.SRGBColorSpace;
      t.needsUpdate = true;
      return t;
    };

    let tableTex = createTableTexture();
    const tableMat = new THREE.MeshStandardMaterial({
      color: '#d8cfe8',
      map: tableTex,
      roughness: 0.26,
      metalness: 0.18,
    });

    const tableTop = new THREE.Mesh(new THREE.BoxGeometry(36, 0.24, 3.3), tableMat);
    tableTop.position.set(0, -0.13, -0.35);
    tableGroup.add(tableTop);

    // Sleek dark metallic front fascia apron
    const frontApron = new THREE.Mesh(
      new THREE.BoxGeometry(36, 0.42, 0.14),
      new THREE.MeshStandardMaterial({ color: '#090d1c', roughness: 0.35, metalness: 0.8 }),
    );
    frontApron.position.set(0, -0.36, 1.26);
    tableGroup.add(frontApron);

    // Front Cyan Neon Under-Lip Light Tube (sits cleanly ABOVE bottom-center neon title!)
    const frontNeon = new THREE.Mesh(
      new THREE.BoxGeometry(36, 0.038, 0.05),
      new THREE.MeshBasicMaterial({ color: '#00f5ff' }),
    );
    frontNeon.position.set(0, -0.02, 1.32);
    tableGroup.add(frontNeon);

    // Rear Magenta Accent Light Strip
    const backNeon = new THREE.Mesh(
      new THREE.BoxGeometry(36, 0.042, 0.05),
      new THREE.MeshBasicMaterial({ color: '#ff2a9d' }),
    );
    backNeon.position.set(0, 0.008, -1.98);
    tableGroup.add(backNeon);

    // Subtle glowing grid line across the cafe bar depth
    const trimLine = new THREE.Mesh(
      new THREE.BoxGeometry(36, 0.008, 0.016),
      new THREE.MeshBasicMaterial({ color: '#00f5ff', transparent: true, opacity: 0.32 }),
    );
    trimLine.position.set(0, 0.002, 0.86);
    tableGroup.add(trimLine);

    scene.add(tableGroup);

    const unsubTex = onTexturesUpdated(() => {
      const next = createTableTexture();
      if (next) {
        tableTex?.dispose();
        tableTex = next;
        tableMat.map = next;
        tableMat.needsUpdate = true;
      }
    });

    // === Center Active Holographic Pedestal Ring & Rising Micro-Particles ===
    const holoGroup = new THREE.Group();
    holoGroup.position.set(0, 0.015, 0);

    const holoOuterMat = new THREE.MeshBasicMaterial({
      color: '#00f5ff',
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
    });
    const holoOuter = new THREE.Mesh(new THREE.RingGeometry(0.86, 0.96, 48), holoOuterMat);
    holoOuter.rotation.x = -Math.PI / 2;

    const holoInnerMat = new THREE.MeshBasicMaterial({
      color: '#ff2a9d',
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
    });
    const holoInner = new THREE.Mesh(new THREE.RingGeometry(0.56, 0.61, 40), holoInnerMat);
    holoInner.rotation.x = -Math.PI / 2;
    holoInner.position.y = 0.004;

    const holoGlowDisc = new THREE.Mesh(
      new THREE.CircleGeometry(0.92, 36),
      new THREE.MeshBasicMaterial({
        color: '#00f5ff',
        transparent: true,
        opacity: 0.14,
        depthWrite: false,
      }),
    );
    holoGlowDisc.rotation.x = -Math.PI / 2;
    holoGlowDisc.position.y = 0.002;

    holoGroup.add(holoOuter, holoInner, holoGlowDisc);

    // Rising Neon Hologram Particles (single Points draw call!)
    const particleCount = 30;
    const pPositions = new Float32Array(particleCount * 3);
    const pSpeeds = new Float32Array(particleCount);
    for (let i = 0; i < particleCount; i++) {
      const angle = (i / particleCount) * Math.PI * 2 + Math.random() * 0.4;
      const rad = 0.32 + Math.random() * 0.66;
      pPositions[i * 3] = Math.cos(angle) * rad;
      pPositions[i * 3 + 1] = Math.random() * 1.6;
      pPositions[i * 3 + 2] = Math.sin(angle) * rad;
      pSpeeds[i] = 0.35 + Math.random() * 0.55;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
    const pMat = new THREE.PointsMaterial({
      color: '#6cf7ff',
      size: 0.055,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const holoParticles = new THREE.Points(pGeo, pMat);
    holoGroup.add(holoParticles);
    scene.add(holoGroup);

    // === Row Group Holding the Visible Game Models ===
    const rowGroup = new THREE.Group();
    scene.add(rowGroup);

    sceneStateRef.current = {
      rowGroup,
      items: [],
      holoAccentMat: holoInnerMat,
    };

    // === Raycasting & Mouse/Wheel/Touch Controls ===
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let wheelCooldown = 0;
    let touchStartX = 0;
    let touchStartY = 0;
    let touchActive = false;
    let lastSwipeAt = 0;

    const pickItemIndex = (clientX: number, clientY: number): number => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);

      const st = sceneStateRef.current;
      if (!st) return -1;
      const targets: THREE.Object3D[] = [];
      for (const it of st.items) {
        if (it.holder.visible) targets.push(it.holder);
      }
      const hits = raycaster.intersectObjects(targets, true);
      if (hits.length === 0) return -1;
      let obj: THREE.Object3D | null = hits[0].object;
      while (obj) {
        if (typeof obj.userData?.carouselIndex === 'number') {
          return obj.userData.carouselIndex as number;
        }
        obj = obj.parent;
      }
      return -1;
    };

    const handlePointerMove = (e: PointerEvent) => {
      const idx = pickItemIndex(e.clientX, e.clientY);
      renderer.domElement.style.cursor = idx >= 0 ? 'pointer' : 'default';
    };

    const triggerCutePoke = (idx: number) => {
      const st = sceneStateRef.current;
      const item = st?.items[idx];
      if (!item) return;

      pokeCountRef.current += 1;
      gsap.killTweensOf(item.pokeState);
      item.pokeState.spinOffset = 0;

      const tl = gsap.timeline();
      // Cute squash wind-up
      tl.to(item.pokeState, {
        scaleX: 1.18,
        scaleY: 0.82,
        hopY: -0.05,
        duration: 0.08,
        ease: 'power2.in',
      })
        // Joyful hop + 360° celebratory twirl + playful tilt
        .to(item.pokeState, {
          scaleX: 0.9,
          scaleY: 1.16,
          hopY: 0.42,
          spinOffset: Math.PI * 2,
          tiltZ: 0.16,
          duration: 0.28,
          ease: 'power2.out',
        })
        // Mid-air cute counter-wobble
        .to(item.pokeState, {
          tiltZ: -0.11,
          duration: 0.12,
          ease: 'sine.inOut',
        })
        // Soft elastic landing
        .to(item.pokeState, {
          scaleX: 1,
          scaleY: 1,
          hopY: 0,
          tiltZ: 0,
          duration: 0.36,
          ease: 'elastic.out(1.1, 0.45)',
          onComplete: () => {
            item.pokeState.spinOffset = 0;
          },
        });

      // Holographic pedestal sparkle pulse
      gsap.killTweensOf(holoPulseRef.current);
      holoPulseRef.current.value = 1;
      gsap.to(holoPulseRef.current, {
        value: 0,
        duration: 0.65,
        ease: 'power2.out',
      });

      const g = gamesRef.current[idx];
      if (g) onPokeRef.current?.(g.id);
    };

    const handleClick = (e: MouseEvent) => {
      // Ignore synthetic click fired immediately after a horizontal touch swipe
      if (performance.now() - lastSwipeAt < 350) return;
      const idx = pickItemIndex(e.clientX, e.clientY);
      if (idx < 0) return;
      if (idx === activeIndexRef.current) {
        // Play cute bounce + twirl animation instead of launching the game
        triggerCutePoke(idx);
      } else {
        onSelectRef.current(idx);
      }
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        touchActive = false;
        return;
      }
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
      touchActive = true;
    };

    const handleTouchEnd = (e: TouchEvent) => {
      if (!touchActive || e.changedTouches.length === 0) return;
      touchActive = false;
      const dx = e.changedTouches[0].clientX - touchStartX;
      const dy = e.changedTouches[0].clientY - touchStartY;
      if (Math.abs(dx) > 36 && Math.abs(dx) > Math.abs(dy)) {
        lastSwipeAt = performance.now();
        const len = gamesRef.current.length;
        if (len <= 1) return;
        const dir = dx < 0 ? 1 : -1;
        const next = (activeIndexRef.current + dir + len) % len;
        onSelectRef.current(next);
      }
    };

    const handleWheel = (e: WheelEvent) => {
      const now = performance.now();
      if (now - wheelCooldown < 160) return;
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (Math.abs(delta) < 12) return;
      wheelCooldown = now;
      const len = gamesRef.current.length;
      if (len <= 1) return;
      const dir = delta > 0 ? 1 : -1;
      const next = (activeIndexRef.current + dir + len) % len;
      onSelectRef.current(next);
    };

    renderer.domElement.addEventListener('pointermove', handlePointerMove);
    renderer.domElement.addEventListener('click', handleClick);
    renderer.domElement.addEventListener('touchstart', handleTouchStart, { passive: true });
    renderer.domElement.addEventListener('touchend', handleTouchEnd, { passive: true });
    renderer.domElement.addEventListener('wheel', handleWheel, { passive: true });

    const resizeObserver = new ResizeObserver(() => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      applyCameraFraming(w, h);
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    // === 60 FPS Render Loop ===
    let rafId = 0;
    let lastTime = performance.now();
    let fpsFrames = 0;
    let fpsTimer = lastTime;
    let measuredFps = 60;

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      fpsFrames += 1;
      if (now - fpsTimer >= 500) {
        measuredFps = Math.round((fpsFrames * 1000) / (now - fpsTimer));
        fpsFrames = 0;
        fpsTimer = now;
      }

      const t = now * 0.001;
      const st = sceneStateRef.current;

      // Animate holographic platform pulse & rising sparkles
      const pulse = holoPulseRef.current.value;
      holoOuter.rotation.z = t * (0.45 + pulse * 1.6);
      holoInner.rotation.z = -t * (0.72 + pulse * 2.1);
      holoOuterMat.opacity = Math.min(1, 0.65 + Math.sin(t * 3.0) * 0.16 + pulse * 0.35);
      const holoScale = 1 + pulse * 0.16;
      holoOuter.scale.setScalar(holoScale);
      holoInner.scale.setScalar(1 + pulse * 0.22);

      const posAttr = pGeo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < particleCount; i++) {
        let py = posAttr.getY(i) + pSpeeds[i] * (1 + pulse * 2.2) * dt;
        if (py > 1.75) py = 0.04;
        posAttr.setY(i, py);
      }
      posAttr.needsUpdate = true;

      if (st) {
        const curIdx = activeIndexRef.current;
        const len = st.items.length;
        const scrollPos = scrollStateRef.current.pos;
        for (let i = 0; i < len; i++) {
          const item = st.items[i];
          // Seamless infinite circular wrap around scrollPos
          const rel = len > 1 ? shortestWrappedDelta(scrollPos, i, len) : 0;
          item.holder.position.x = rel * ITEM_SPACING;
          item.holder.visible = Math.abs(rel) <= 4.2;
          if (!item.holder.visible) continue;

          const ps = item.pokeState;
          if (i === curIdx) {
            // Selected model floats gracefully above the cafe countertop & spins smoothly
            item.spinner.position.y = item.floatState.lift + Math.sin(t * 2.4) * 0.075 + ps.hopY;
            item.spinner.rotation.y += dt * 0.68;
            item.spinner.rotation.z = ps.tiltZ;
            const baseScale = item.floatState.scale;
            item.spinner.scale.set(
              baseScale * ps.scaleX,
              baseScale * ps.scaleY,
              baseScale * ps.scaleX,
            );
            // Apply celebratory spin boost on inner model group if present
            if (item.spinner.children[0]) {
              item.spinner.children[0].rotation.y = ps.spinOffset;
            }
            item.shadow.scale.setScalar(Math.max(0.45, 0.85 - Math.sin(t * 2.4) * 0.06 - ps.hopY * 0.55));
            (item.shadow.material as THREE.MeshBasicMaterial).opacity = Math.max(0.14, 0.28 - ps.hopY * 0.22);
          } else {
            // Unselected models rest peacefully on the cafe countertop
            item.spinner.position.y = item.floatState.lift;
            item.spinner.rotation.y += (Math.sin(t * 0.6 + i) * 0.08 - 0.22 - item.spinner.rotation.y) * Math.min(1, dt * 4);
            item.spinner.rotation.z = 0;
            item.spinner.scale.setScalar(item.floatState.scale);
            if (item.spinner.children[0]) {
              item.spinner.children[0].rotation.y = 0;
            }
            item.shadow.scale.setScalar(1.0);
            (item.shadow.material as THREE.MeshBasicMaterial).opacity = 0.48;
          }
        }
      }

      renderer.render(scene, camera);

      const activeGame = gamesRef.current[activeIndexRef.current];
      window.__PANTHEON_CAROUSEL_STATS__ = {
        drawCalls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        fps: measuredFps,
        activeGameId: activeGame?.id ?? '',
        scrollPos: scrollStateRef.current.pos,
        pokeCount: pokeCountRef.current,
      };
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      unsubTex();
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointermove', handlePointerMove);
      renderer.domElement.removeEventListener('click', handleClick);
      renderer.domElement.removeEventListener('touchstart', handleTouchStart);
      renderer.domElement.removeEventListener('touchend', handleTouchEnd);
      renderer.domElement.removeEventListener('wheel', handleWheel);
      gsap.killTweensOf(scrollStateRef.current);
      gsap.killTweensOf(holoPulseRef.current);
      tableTex?.dispose();
      envRT.dispose();
      pmrem.dispose();
      renderer.dispose();
      sceneStateRef.current = null;
    };
  }, []);

  // Rebuild visible horizontal row whenever the filtered games list changes
  useEffect(() => {
    const st = sceneStateRef.current;
    if (!st) return;

    while (st.rowGroup.children.length > 0) {
      st.rowGroup.remove(st.rowGroup.children[0]);
    }
    st.items = [];

    const shadowGeo = new THREE.CircleGeometry(0.76, 24);
    games.forEach((game, idx) => {
      const holder = new THREE.Group();
      holder.position.set(idx * ITEM_SPACING, 0, 0);
      holder.userData.carouselIndex = idx;

      // Invisible hit cylinder for super comfortable clicking/hovering
      const hitMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.95, 0.95, 1.55, 10),
        new THREE.MeshBasicMaterial({ visible: false }),
      );
      hitMesh.position.y = 0.78;
      hitMesh.userData.carouselIndex = idx;
      holder.add(hitMesh);

      // Soft dark contact shadow on tabletop
      const shadow = new THREE.Mesh(
        shadowGeo,
        new THREE.MeshBasicMaterial({
          color: '#03050c',
          transparent: true,
          opacity: 0.45,
          depthWrite: false,
        }),
      );
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.y = 0.008;
      holder.add(shadow);

      const { group: model } = buildCarouselGameModel(game.id);
      const spinner = new THREE.Group();
      spinner.add(model);
      spinner.rotation.y = -0.22;
      holder.add(spinner);

      const isCur = idx === activeIndex;
      const floatState = {
        lift: isCur ? 0.56 : 0,
        scale: isCur ? 1.18 : 0.88,
      };
      const pokeState = {
        hopY: 0,
        spinOffset: 0,
        scaleX: 1,
        scaleY: 1,
        tiltZ: 0,
      };
      spinner.position.y = floatState.lift;
      spinner.scale.setScalar(floatState.scale);

      st.rowGroup.add(holder);
      st.items.push({ id: game.id, holder, spinner, shadow, floatState, pokeState });
    });

    gsap.killTweensOf(scrollStateRef.current);
    scrollStateRef.current.pos = activeIndex;
    st.rowGroup.position.x = 0;
  }, [games]);

  // Smooth GSAP infinite-loop shortest-path slide + float animation when activeIndex changes
  useEffect(() => {
    const st = sceneStateRef.current;
    if (!st) return;

    const len = games.length;
    if (len > 0) {
      const delta = shortestWrappedDelta(scrollStateRef.current.pos, activeIndex, len);
      const targetPos = scrollStateRef.current.pos + delta;
      gsap.to(scrollStateRef.current, {
        pos: targetPos,
        duration: 0.55,
        ease: 'power3.out',
        overwrite: 'auto',
      });
    }

    const curGame = games[activeIndex];
    if (curGame) {
      st.holoAccentMat.color.set(curGame.accentColor || '#ff2a9d');
    }

    st.items.forEach((item, idx) => {
      const isCur = idx === activeIndex;
      gsap.to(item.floatState, {
        lift: isCur ? 0.56 : 0,
        scale: isCur ? 1.18 : 0.88,
        duration: 0.45,
        ease: isCur ? 'back.out(1.4)' : 'power2.out',
        overwrite: 'auto',
      });
    });
  }, [activeIndex, games]);

  return <div ref={mountRef} className="pc-carousel-3d-canvas" aria-label="3D Cyber Cafe Game Carousel" />;
};
