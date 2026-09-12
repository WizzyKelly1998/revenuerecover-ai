"use client";

import * as React from "react";
import * as THREE from "three";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Float } from "@react-three/drei";

/**
 * "Recovery flow" scene: amber call-particles arrive from the left, dive into the core (the
 * assistant), and rise out the right as emerald revenue-particles. Camera parallaxes with the
 * pointer. Everything is instanced; no textures, no network assets.
 */
const CALLS = 140;
const REVENUE = 160;
const tmp = new THREE.Object3D();
const tmpColor = new THREE.Color();

function Core() {
  const ref = React.useRef<THREE.Mesh>(null);
  const ring = React.useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    if (ref.current) {
      const s = 1 + Math.sin(t * 1.6) * 0.035;
      ref.current.scale.setScalar(s);
      ref.current.rotation.y = t * 0.15;
    }
    if (ring.current) {
      ring.current.rotation.z = t * 0.35;
      ring.current.rotation.x = Math.sin(t * 0.4) * 0.35 + 1.1;
    }
  });
  return (
    <group>
      <mesh ref={ref}>
        <icosahedronGeometry args={[0.9, 3]} />
        <meshStandardMaterial color="#0f172a" emissive="#10b981" emissiveIntensity={0.55} roughness={0.25} metalness={0.6} flatShading />
      </mesh>
      <mesh ref={ring}>
        <torusGeometry args={[1.55, 0.02, 12, 120]} />
        <meshBasicMaterial color="#22d3ee" transparent opacity={0.65} />
      </mesh>
      <mesh rotation={[Math.PI / 2.2, 0.4, 0]}>
        <torusGeometry args={[2.05, 0.012, 8, 140]} />
        <meshBasicMaterial color="#34d399" transparent opacity={0.3} />
      </mesh>
      <pointLight color="#34d399" intensity={6} distance={7} />
    </group>
  );
}

function Particles({ reduced }: { reduced: boolean }) {
  const calls = React.useRef<THREE.InstancedMesh>(null);
  const rev = React.useRef<THREE.InstancedMesh>(null);
  const seeds = React.useMemo(() => ({
    calls: Array.from({ length: CALLS }, (_, i) => ({ t: (i / CALLS) * 1.0, y: (Math.random() - 0.5) * 2.6, z: (Math.random() - 0.5) * 2.2, speed: 0.08 + Math.random() * 0.06, size: 0.035 + Math.random() * 0.05 })),
    rev: Array.from({ length: REVENUE }, (_, i) => ({ t: (i / REVENUE) * 1.0, x: (Math.random() - 0.5) * 2.4, z: (Math.random() - 0.5) * 2.2, speed: 0.06 + Math.random() * 0.06, size: 0.03 + Math.random() * 0.045, drift: Math.random() * Math.PI * 2 })),
  }), []);

  useFrame((_, delta) => {
    const step = reduced ? 0 : delta;
    if (calls.current) {
      seeds.calls.forEach((s, i) => {
        s.t = (s.t + step * s.speed) % 1;
        // Left (x=-7) → core (x=0) with a curve that bends into the core.
        const x = -7 + s.t * 7;
        const pull = Math.pow(s.t, 2.2);
        tmp.position.set(x, s.y * (1 - pull), s.z * (1 - pull));
        const sc = s.size * (1 - pull * 0.7);
        tmp.scale.setScalar(sc);
        tmp.updateMatrix();
        calls.current!.setMatrixAt(i, tmp.matrix);
        tmpColor.setHSL(0.09 + pull * 0.06, 0.95, 0.55 + pull * 0.15);
        calls.current!.setColorAt(i, tmpColor);
      });
      calls.current.instanceMatrix.needsUpdate = true;
      if (calls.current.instanceColor) calls.current.instanceColor.needsUpdate = true;
    }
    if (rev.current) {
      seeds.rev.forEach((s, i) => {
        s.t = (s.t + step * s.speed) % 1;
        const e = Math.pow(s.t, 0.65);
        const x = e * 7 + Math.sin(s.drift + s.t * 6) * 0.15 * e;
        const y = e * 1.4 + Math.sin(s.drift + s.t * 4) * 0.35 * e;
        tmp.position.set(x, y, s.z * e);
        tmp.scale.setScalar(s.size * (0.3 + e));
        tmp.updateMatrix();
        rev.current!.setMatrixAt(i, tmp.matrix);
        tmpColor.setHSL(0.42 + e * 0.08, 0.85, 0.5 + e * 0.15);
        rev.current!.setColorAt(i, tmpColor);
      });
      rev.current.instanceMatrix.needsUpdate = true;
      if (rev.current.instanceColor) rev.current.instanceColor.needsUpdate = true;
    }
  });

  return (
    <>
      <instancedMesh ref={calls} args={[undefined, undefined, CALLS]} frustumCulled={false}>
        <sphereGeometry args={[1, 8, 8]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={rev} args={[undefined, undefined, REVENUE]} frustumCulled={false}>
        <octahedronGeometry args={[1, 0]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
    </>
  );
}

function Rig({ reduced }: { reduced: boolean }) {
  const { camera, pointer } = useThree();
  useFrame(() => {
    if (reduced) return;
    camera.position.x += (pointer.x * 0.9 - camera.position.x) * 0.04;
    camera.position.y += (pointer.y * 0.5 + 0.4 - camera.position.y) * 0.04;
    camera.lookAt(0, 0.2, 0);
  });
  return null;
}

function Grid() {
  return (
    <gridHelper args={[26, 26, "#1f2a40", "#141c2d"]} position={[0, -2.6, 0]} rotation={[0, 0, 0]}>
      <meshBasicMaterial attach="material" color="#1a2338" transparent opacity={0.35} />
    </gridHelper>
  );
}

/** `paused` stops the render loop while the hero is off-screen so scrolling the page costs nothing. */
export default function RecoveryScene({ reduced, paused }: { reduced: boolean; paused: boolean }) {
  return (
    <Canvas dpr={[1, 1.5]} camera={{ position: [0, 0.4, 8.5], fov: 42 }} gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }} frameloop={reduced || paused ? "demand" : "always"} style={{ background: "transparent" }}>
      <ambientLight intensity={0.35} />
      <directionalLight position={[4, 6, 4]} intensity={1.4} color="#c7f9e5" />
      <Float speed={reduced ? 0 : 1.2} rotationIntensity={0.15} floatIntensity={0.4}>
        <Core />
      </Float>
      <Particles reduced={reduced} />
      <Grid />
      <Rig reduced={reduced} />
      <fog attach="fog" args={["#070a12", 9, 16]} />
    </Canvas>
  );
}
