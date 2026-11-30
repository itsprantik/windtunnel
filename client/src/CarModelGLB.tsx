
import { useEffect, useMemo } from "react";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";


export type CarModelId = "ferrari-2026" | "manthey-porsche";

export const CAR_MODEL_URLS: Record<CarModelId, string> = {
  "ferrari-2026": "/models/ferrari-2026.glb",
  "manthey-porsche": "/models/manthey-porsche-911-gt3-rs.glb",
};

export const CAR_MODEL_LABELS: Record<CarModelId, string> = {
  "ferrari-2026": "2026 Ferrari F1",
  "manthey-porsche": "Porsche 911 GT3 RS Manthey",
};

type CarModelGLBProps = {
  model: CarModelId;
  onBounds?: (bounds: {
    length: number;
    height: number;
    width: number;
  }) => void;
};

export default function CarModelGLB({
  model,
  onBounds
}: CarModelGLBProps) {
  const gltf = useGLTF(CAR_MODEL_URLS[model]);

  const prepared = useMemo(() => {
    const object = gltf.scene.clone(true);

    object.updateMatrixWorld(true);

    const originalBounds = new THREE.Box3().setFromObject(object);
    const originalSize = new THREE.Vector3();

    originalBounds.getSize(originalSize);

    // Detect whether the car's length is along X or Z.
    // The tunnel airflow travels along the X-axis.
    if (originalSize.z > originalSize.x) {
      object.rotation.y = Math.PI / 2;
    } else {
      object.rotation.y = 0;
    }

    object.updateMatrixWorld(true);

    // Recalculate dimensions after correcting orientation.
    const orientedBounds = new THREE.Box3().setFromObject(object);
    const orientedSize = new THREE.Vector3();
    const orientedCenter = new THREE.Vector3();

    orientedBounds.getSize(orientedSize);
    orientedBounds.getCenter(orientedCenter);

    // Normalize car length.
    const sourceLength = Math.max(orientedSize.x, 0.001);
    const scale = 1.9 / sourceLength;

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
  }, [gltf.scene]);

  useEffect(() => {
    onBounds?.(prepared.bounds);
  }, [prepared.bounds, onBounds]);

  return (
    <group position={[0, -0.72, 0]}>
      <primitive object={prepared.object} />
    </group>
  );
}

useGLTF.preload(CAR_MODEL_URLS["ferrari-2026"]);
useGLTF.preload(CAR_MODEL_URLS["manthey-porsche"]);
