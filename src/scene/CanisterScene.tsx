import { useCallback, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import MatrixLiquid from './MatrixLiquid';
import { buildHalf } from './brokenGlass';
import { makeTileCanvas } from '../qr/tiles';
import { HOLD_BREAK_SECONDS } from '../state';

const SPILL_COUNT = 64;
const CRACK_Y = -0.15;

interface CanisterSceneProps {
  onBreak: () => void;
}

export default function CanisterScene({ onBreak }: CanisterSceneProps) {
  const spinGroup = useRef<THREE.Group>(null);
  const shakeGroup = useRef<THREE.Group>(null);
  const intactGroup = useRef<THREE.Group>(null);
  const halvesTop = useRef<THREE.Group>(null);
  const halvesBottom = useRef<THREE.Group>(null);
  const glowLight = useRef<THREE.PointLight>(null);
  const flashLight = useRef<THREE.PointLight>(null);

  const held = useRef(false);
  const holdTime = useRef(0);
  const pressure = useRef(0);
  const omega = useRef(new THREE.Vector3());
  const lastPointer = useRef<{ x: number; y: number } | null>(null);
  const broken = useRef(false);
  const breakT = useRef(0);
  const onBreakRef = useRef(onBreak);
  onBreakRef.current = onBreak;

  const spillMesh = useMemo(() => {
    const texture = new THREE.CanvasTexture(makeTileCanvas(96));
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    const material = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    const mesh = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(0.5, 0.5),
      material,
      SPILL_COUNT,
    );
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    return mesh;
  }, []);

  const spill = useMemo(() => {
    const born = new Float32Array(SPILL_COUNT).fill(-1);
    const vel = new Float32Array(SPILL_COUNT * 3);
    const spin = new Float32Array(SPILL_COUNT);
    for (let i = 0; i < SPILL_COUNT; i++) {
      const ang = (i / SPILL_COUNT) * Math.PI * 2 + Math.random() * 0.2;
      const speed = 1.1 + Math.random() * 2.0;
      vel[i * 3] = Math.cos(ang) * speed;
      vel[i * 3 + 1] = 0.7 + Math.random() * 1.3;
      vel[i * 3 + 2] = Math.sin(ang) * speed;
      spin[i] = (Math.random() - 0.5) * 7;
    }
    return { born, vel, spin };
  }, []);

  const shardMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#a9c9e6',
        roughness: 0.18,
        metalness: 0.45,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
      }),
    [],
  );

  const halves = useMemo(
    () => ({
      top: buildHalf(0.72, CRACK_Y, true),
      bottom: buildHalf(0.72, CRACK_Y, false),
    }),
    [],
  );

  const dummy = useMemo(() => new THREE.Object3D(), []);

  useEffect(() => {
    return () => {
      halves.top.dispose();
      halves.bottom.dispose();
      shardMat.dispose();
      spillMesh.geometry.dispose();
      (spillMesh.material as THREE.Material).dispose();
      spillMesh.dispose();
    };
  }, [halves, shardMat, spillMesh]);

  // ---- interaction ----------------------------------------------------

  const onDown = useCallback((e: any) => {
    if (broken.current) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const el = e.nativeEvent.target as HTMLElement | null;
    el?.setPointerCapture?.(e.pointerId);
    held.current = true;
    lastPointer.current = { x: e.nativeEvent.clientX, y: e.nativeEvent.clientY };
    document.body.style.cursor = 'grabbing';
  }, []);

  const onMove = useCallback((e: any) => {
    if (!held.current || broken.current) return;
    const last = lastPointer.current;
    if (!last) return;
    const dx = e.nativeEvent.clientX - last.x;
    const dy = e.nativeEvent.clientY - last.y;
    lastPointer.current = { x: e.nativeEvent.clientX, y: e.nativeEvent.clientY };
    const k = 0.0042;
    omega.current.x += -dy * k;
    omega.current.y += dx * k;
    omega.current.z += dx * dy * k * 0.02;
  }, []);

  const release = useCallback((e: any) => {
    const el = e.nativeEvent.target as HTMLElement | null;
    el?.releasePointerCapture?.(e.pointerId);
    held.current = false;
    lastPointer.current = null;
    if (!broken.current) document.body.style.cursor = 'grab';
  }, []);

  const onOver = useCallback(() => {
    if (!broken.current && !held.current) document.body.style.cursor = 'grab';
  }, []);

  const onOut = useCallback(() => {
    if (!held.current && !broken.current) document.body.style.cursor = 'default';
  }, []);

  // ---- frame loop -----------------------------------------------------

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const t = state.clock.elapsedTime;

    // floating spin with inertia
    const sg = spinGroup.current;
    if (sg) {
      omega.current.multiplyScalar(Math.exp(-dt * 0.9));
      const len = omega.current.length();
      if (len > 1e-5) {
        const q = new THREE.Quaternion().setFromAxisAngle(
          omega.current.clone().normalize(),
          len * dt,
        );
        sg.quaternion.premultiply(q);
      }
      if (!broken.current) sg.position.y = Math.sin(t * 0.7) * 0.07;
    }

    // pressure + escalating shake
    const sh = shakeGroup.current;
    if (sh) {
      if (held.current && !broken.current) {
        holdTime.current += dt;
        pressure.current = Math.min(1, holdTime.current / HOLD_BREAK_SECONDS);
        if (holdTime.current >= HOLD_BREAK_SECONDS) {
          broken.current = true;
          breakT.current = 0;
          held.current = false;
          document.body.style.cursor = 'default';
          onBreakRef.current();
        }
      } else {
        holdTime.current = 0;
        pressure.current = Math.max(
          0,
          pressure.current - dt * (broken.current ? 3.5 : 1.6),
        );
      }

      const amp = Math.pow(pressure.current, 2.6) * 0.13;
      sh.position.set(
        (Math.sin(t * 131.7) + Math.sin(t * 58.3)) * 0.5 * amp,
        (Math.sin(t * 117.9) + Math.sin(t * 45.1)) * 0.5 * amp,
        (Math.sin(t * 99.3) + Math.sin(t * 71.5)) * 0.5 * amp,
      );
      sh.rotation.set(
        Math.sin(t * 121.3) * amp * 1.7,
        Math.sin(t * 89.7) * amp * 1.7,
        Math.sin(t * 103.1) * amp * 1.7,
      );
    }

    if (glowLight.current) {
      glowLight.current.intensity = 2.2 + pressure.current * 5.0;
    }

    if (broken.current) {
      breakT.current += dt;
      const bt = breakT.current;

      if (intactGroup.current) intactGroup.current.visible = false;

      const easeOut = (x: number) => 1 - Math.pow(1 - Math.min(Math.max(x, 0), 1), 3);
      const k = easeOut(bt / 1.0);

      if (halvesTop.current) {
        halvesTop.current.visible = true;
        halvesTop.current.position.set(0, 0.58 * k, 0);
        halvesTop.current.rotation.set(0.3 * k, 0.42 * k, 0.24 * k);
      }
      if (halvesBottom.current) {
        halvesBottom.current.visible = true;
        halvesBottom.current.position.set(0, -0.52 * k, 0);
        halvesBottom.current.rotation.set(-0.24 * k, -0.36 * k, -0.18 * k);
      }
      shardMat.opacity = 0.55 * (1 - k * 0.75);

      // decaying camera shake
      const ck = 1 - Math.min(bt / 0.5, 1);
      state.camera.position.x = Math.sin(t * 91.0) * 0.12 * ck;
      state.camera.position.y = 0.2 + Math.cos(t * 84.0) * 0.09 * ck;
      state.camera.position.z = 4.6;

      // crack flash
      if (flashLight.current) {
        flashLight.current.intensity = Math.max(0, 26 * Math.exp(-bt * 7));
      }

      // QR spill — pours out of the crack like liquid
      let active = 0;
      for (let i = 0; i < SPILL_COUNT; i++) {
        if (spill.born[i] < 0 && bt >= (i / SPILL_COUNT) * 0.75) spill.born[i] = bt;
        const born = spill.born[i];
        if (born < 0) continue;
        const age = bt - born;
        if (age > 1.5) continue;
        const px = spill.vel[i * 3] * age;
        const py = CRACK_Y + spill.vel[i * 3 + 1] * age - 0.5 * 5.5 * age * age;
        const pz = spill.vel[i * 3 + 2] * age;
        dummy.position.set(px, py, pz);
        const sc = Math.max(0.5 * (1 - age * 0.3), 0.05);
        dummy.scale.setScalar(sc);
        dummy.rotation.set(0, 0, spill.spin[i] * age);
        dummy.updateMatrix();
        spillMesh.setMatrixAt(active, dummy.matrix);
        active++;
      }
      spillMesh.count = active;
      spillMesh.instanceMatrix.needsUpdate = true;
      (spillMesh.material as THREE.MeshBasicMaterial).opacity = Math.max(
        0,
        1 - Math.max(0, bt - 1.0) / 0.6,
      );
    }
  });

  // ---- render ---------------------------------------------------------

  return (
    <Canvas
      camera={{ position: [0, 0.2, 4.6], fov: 42 }}
      dpr={[1, 2]}
      gl={{ antialias: true, alpha: false }}
      onCreated={({ gl }) => gl.setClearColor('#020404')}
    >
      <ambientLight intensity={0.35} />
      <directionalLight position={[3, 5, 6]} intensity={1.1} color="#cfe0ff" />
      <pointLight
        ref={glowLight}
        position={[0, 0, 0]}
        color="#3cff8f"
        intensity={2.2}
        distance={5}
        decay={2}
      />
      <pointLight
        ref={flashLight}
        position={[0, CRACK_Y, 0]}
        color="#b8ffd9"
        intensity={0}
        distance={9}
        decay={2}
      />
      <pointLight position={[-3, 2, -4]} intensity={0.6} color="#30c0ff" distance={10} decay={2} />

      <group ref={spinGroup}>
        <group
          ref={shakeGroup}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={release}
          onPointerCancel={release}
          onPointerOver={onOver}
          onPointerOut={onOut}
        >
          <group ref={intactGroup}>
            {/* glass shell */}
            <mesh>
              <cylinderGeometry args={[0.72, 0.72, 1.9, 64, 1, true]} />
              <meshPhysicalMaterial
                color="#cfe0ff"
                transparent
                opacity={0.13}
                roughness={0.05}
                metalness={0.1}
                clearcoat={1}
                clearcoatRoughness={0.12}
                side={THREE.DoubleSide}
                depthWrite={false}
              />
            </mesh>

            {/* matrix liquid */}
            <MatrixLiquid pressureRef={pressure} />

            {/* emissive seams */}
            <mesh position={[0, 0.93, 0]}>
              <cylinderGeometry args={[0.727, 0.727, 0.02, 64, 1, true]} />
              <meshBasicMaterial color="#41ff9d" toneMapped={false} />
            </mesh>
            <mesh position={[0, -0.93, 0]}>
              <cylinderGeometry args={[0.727, 0.727, 0.02, 64, 1, true]} />
              <meshBasicMaterial color="#41ff9d" toneMapped={false} />
            </mesh>

            {/* metal end caps */}
            <mesh position={[0, 1.03, 0]}>
              <cylinderGeometry args={[0.74, 0.74, 0.16, 48]} />
              <meshStandardMaterial color="#7d8b9a" metalness={0.92} roughness={0.34} />
            </mesh>
            <mesh position={[0, 1.13, 0]}>
              <cylinderGeometry args={[0.38, 0.44, 0.07, 32]} />
              <meshStandardMaterial color="#5c6a78" metalness={0.9} roughness={0.42} />
            </mesh>
            <mesh position={[0, -1.03, 0]}>
              <cylinderGeometry args={[0.74, 0.74, 0.16, 48]} />
              <meshStandardMaterial color="#7d8b9a" metalness={0.92} roughness={0.34} />
            </mesh>
            <mesh position={[0, -1.13, 0]}>
              <cylinderGeometry args={[0.4, 0.44, 0.07, 32]} />
              <meshStandardMaterial color="#5c6a78" metalness={0.9} roughness={0.42} />
            </mesh>
          </group>

          {/* shattered halves */}
          <group ref={halvesTop} visible={false}>
            <mesh geometry={halves.top} material={shardMat} />
            <mesh position={[0, 1.03, 0]}>
              <cylinderGeometry args={[0.74, 0.74, 0.16, 48]} />
              <meshStandardMaterial color="#7d8b9a" metalness={0.92} roughness={0.34} />
            </mesh>
            <mesh position={[0, 1.13, 0]}>
              <cylinderGeometry args={[0.38, 0.44, 0.07, 32]} />
              <meshStandardMaterial color="#5c6a78" metalness={0.9} roughness={0.42} />
            </mesh>
          </group>
          <group ref={halvesBottom} visible={false}>
            <mesh geometry={halves.bottom} material={shardMat} />
            <mesh position={[0, -1.03, 0]}>
              <cylinderGeometry args={[0.74, 0.74, 0.16, 48]} />
              <meshStandardMaterial color="#7d8b9a" metalness={0.92} roughness={0.34} />
            </mesh>
            <mesh position={[0, -1.13, 0]}>
              <cylinderGeometry args={[0.4, 0.44, 0.07, 32]} />
              <meshStandardMaterial color="#5c6a78" metalness={0.9} roughness={0.42} />
            </mesh>
          </group>
        </group>
      </group>

      <primitive object={spillMesh} />
    </Canvas>
  );
}
