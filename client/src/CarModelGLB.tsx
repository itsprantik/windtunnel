import { useEffect, useMemo } from "react";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";

export type CarModelId =
  | "ferrari-2026"
  | "manthey-porsche"
  | "bugatti"
  | "mclarenp1";


export const CAR_MODEL_URLS: Record<CarModelId, string> = {
  "ferrari-2026": "/models/ferrari-2026.glb",
  "manthey-porsche": "/models/manthey-porsche-911-gt3-rs.glb",
  bugatti: "/models/bugatti.glb",
  mclarenp1: "/models/mclarenp1.glb",
};


export const CAR_MODEL_LABELS: Record<CarModelId, string> = {
  "ferrari-2026": "2026 Ferrari F1",
  "manthey-porsche": "Porsche 911 GT3 RS Manthey",
  bugatti: "Bugatti",
  mclarenp1: "McLaren P1",
};

type CarModelGLBProps = {
  model: CarModelId;
  onBounds?: (bounds: {
    length: number;
    height: number;
    width: number;
  }) => void;
  // Optional: gives the prepared 3D object to the parent (used for wing animation).
  onReady?: (object: THREE.Object3D) => void;
};

export default function CarModelGLB({
  model,
  onBounds,
  onReady,
}: CarModelGLBProps) {
  const gltf = useGLTF(CAR_MODEL_URLS[model]);

  const prepared = useMemo(() => {
    const object = gltf.scene.clone(true);

    object.updateMatrixWorld(true);

    const originalBounds = new THREE.Box3().setFromObject(object);
    const originalSize = new THREE.Vector3();

    originalBounds.getSize(originalSize);

    // Detect the model's original length axis.
    const axisCorrection =
      originalSize.z > originalSize.x ? Math.PI / 2 : 0;

    // Reverse the car so its FRONT faces incoming airflow (+X).
    object.rotation.y = axisCorrection + Math.PI;

    object.updateMatrixWorld(true);

    // Recalculate dimensions after orientation correction.
    const orientedBounds = new THREE.Box3().setFromObject(object);
    const orientedSize = new THREE.Vector3();
    const orientedCenter = new THREE.Vector3();

    orientedBounds.getSize(orientedSize);
    orientedBounds.getCenter(orientedCenter);

    // Normal car length: 1.9 units.
    // Ferrari F1: 20% larger.
    const sizeMultiplier = model === "ferrari-2026" ? 1.2 : 1;

    const sourceLength = Math.max(orientedSize.x, 0.001);
    const scale = (1.9 / sourceLength) * sizeMultiplier;

    object.scale.setScalar(scale);

    // Centre the model and place its bottom at local Y = 0.
    object.position.set(
      -orientedCenter.x * scale,
      -orientedBounds.min.y * scale,
      -orientedCenter.z * scale
    );

    object.updateMatrixWorld(true);

    const finalBounds = new THREE.Box3().setFromObject(object);
    const finalSize = new THREE.Vector3();

    finalBounds.getSize(finalSize);

    object.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.castShadow = true;
        child.receiveShadow = true;

        const materials = Array.isArray(child.material)
          ? child.material
          : [child.material];

        materials.forEach((material) => {
          material.side = THREE.DoubleSide;
          material.needsUpdate = true;
        });
      }
    });

    return {
      object,
      bounds: {
        length: finalSize.x,
        height: finalSize.y,
        width: finalSize.z,
      },
    };
  }, [gltf.scene, model]);

  useEffect(() => {
    onBounds?.(prepared.bounds);
  }, [prepared.bounds, onBounds]);

  useEffect(() => {
    onReady?.(prepared.object);
  }, [prepared.object, onReady]);

  return (
    <group position={[0, -0.72, 0]}>
      <primitive object={prepared.object} />
    </group>
  );
}

useGLTF.preload(CAR_MODEL_URLS["ferrari-2026"]);
useGLTF.preload(CAR_MODEL_URLS["manthey-porsche"]);
useGLTF.preload(CAR_MODEL_URLS.bugatti);
useGLTF.preload(CAR_MODEL_URLS.mclarenp1);