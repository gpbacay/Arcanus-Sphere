import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { offsetOf, playAt, stands, type Clip, type Quat } from "@/shared/motion";

/**
 * An AR project's things, for the AR view (ar.ts): the one .glb the studio made of them (modules/studio/files.ts), lit
 * like a room and casting a shadow on what they stand on. Metres, Y up, the floor at y = 0.
 * An empty node with `extras.arcanus: "orb"` marks where Arcanus's orb goes among them, and `extras.motion` on a thing's node
 * is how it moves: its track in the AR Engine's timeline.
 */
export type ArProject = {
  /** The things, their light and their shadow. Its matrix is set from outside: it stands where the rig is. */
  stage: THREE.Group;
  /** The same shapes, drawn as depth alone. */
  veil: THREE.Object3D;
  /** A box round it all, never drawn, for a finger to take hold of. */
  grip: THREE.Mesh;
  orbAt: THREE.Matrix4;
  wide: number;
  deep: number;
  high: number;
  light: (renderer: THREE.WebGLRenderer) => void;
  environment: () => THREE.Texture | null;
  /** Put everything where it is `T` seconds after it all began. Missing: nothing in it moves. */
  play?: (T: number) => void;
  dispose: () => void;
};

export async function loadModel(bytes: ArrayBuffer): Promise<ArProject> {
  const { scene, animations } = await new GLTFLoader().parseAsync(bytes, "");
  scene.updateMatrixWorld(true);
  const orbAt = new THREE.Matrix4();
  scene.traverse((o) => {
    if (o.userData.arcanus === "orb") orbAt.copy(o.matrixWorld);
  });
  const box = new THREE.Box3().setFromObject(scene);
  if (box.isEmpty()) box.set(new THREE.Vector3(-0.2, 0, -0.2), new THREE.Vector3(0.2, 0.4, 0.2)); // the orb alone, on a picture
  const [size, middle] = [box.getSize(new THREE.Vector3()), box.getCenter(new THREE.Vector3())];
  const most = Math.max(size.x, size.y, size.z);

  // Its middle over the point it stands on, wherever it was in the project.
  const shift = new THREE.Vector3(-middle.x, 0, -middle.z);
  scene.position.add(shift);
  orbAt.premultiply(new THREE.Matrix4().makeTranslation(shift));

  const stage = new THREE.Group();
  stage.matrixAutoUpdate = false;
  const hidden = new THREE.MeshBasicMaterial({ colorWrite: false });
  const veil = scene.clone(true);
  const play = player([scene, veil], animations, (orb) => orbAt.copy(orb.matrix).premultiply(new THREE.Matrix4().makeTranslation(shift)));
  const drop: THREE.Object3D[] = [];
  veil.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    // Glass hides nothing.
    if ([o.material].flat().some((m: THREE.Material) => m.transparent)) drop.push(o);
    else o.material = hidden;
    o.renderOrder = -1;
  });
  for (const o of drop) o.removeFromParent();
  scene.traverse((o) => {
    if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = ![o.material].flat().some((m: THREE.Material) => m.transparent);
  });

  // Over a camera's picture nothing is tone mapped, so all the light on something white must add up to no more than white.
  const sun = new THREE.DirectionalLight("#fff4e2", 1.5);
  sun.position.set(most * 0.6, box.max.y + most * 1.2, most * 0.9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.radius = 5;
  const reach = most * 0.95;
  Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: most * 0.05, far: most * 4 });
  sun.shadow.normalBias = most * 0.004;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(most * 4, most * 4).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.32 }));
  ground.receiveShadow = true;
  stage.add(scene, sun, sun.target, ground, new THREE.HemisphereLight("#ffffff", "#8a8680", 0.5));

  const grip = new THREE.Mesh(new THREE.BoxGeometry(Math.max(size.x, 0.12), Math.max(size.y, 0.12), Math.max(size.z, 0.12)).translate(0, middle.y, 0), new THREE.MeshBasicMaterial({ visible: false }));
  let room: THREE.WebGLRenderTarget | null = null;
  return {
    stage,
    veil,
    grip,
    orbAt,
    wide: Math.max(size.x, size.z),
    deep: size.z,
    high: size.y,
    light(renderer) {
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      // Light from all round, or metal is black.
      const pmrem = new THREE.PMREMGenerator(renderer);
      const around = new RoomEnvironment();
      room = pmrem.fromScene(around, 0.04);
      around.dispose();
      pmrem.dispose();
    },
    environment: () => room?.texture ?? null,
    ...(play ? { play } : {}),
    dispose() {
      scene.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.geometry.dispose();
        for (const m of [o.material].flat() as THREE.MeshStandardMaterial[]) {
          m.map?.dispose();
          m.dispose();
        }
      });
      for (const mesh of [ground, grip]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
      hidden.dispose();
      sun.dispose();
      room?.dispose();
    },
  };
}

/** What moves the things: the same scene twice, seen and as depth alone. Undefined when nothing in it does. */
function player(scenes: THREE.Object3D[], animations: THREE.AnimationClip[], onOrb: (orb: THREE.Object3D) => void): ((T: number) => void) | undefined {
  const movers = scenes.flatMap((scene, twin) => {
    const mixer = new THREE.AnimationMixer(scene);
    const found: { node: THREE.Object3D; rest: { p: [number, number, number]; s: number }; q: Quat; clips: Clip[]; own: { clip: Clip; action: THREE.AnimationAction }[]; mixer: THREE.AnimationMixer; orb: boolean }[] = [];
    scene.traverse((node) => {
      const { arcanus, motion, clips = [] } = node.userData as { arcanus?: string; motion?: Clip[]; clips?: number[] };
      if (!arcanus || !motion?.length) return;
      const own = motion.flatMap((clip) => {
        const animation = clip.move === "file" ? animations[clips[clip.clip ?? 0]] : undefined;
        // Its own copy: the same one may be on the track twice.
        return animation ? [{ clip, action: mixer.clipAction(animation.clone()).play() }] : [];
      });
      found.push({ node, rest: { p: node.position.toArray(), s: node.scale.x }, q: node.quaternion.toArray() as Quat, clips: motion, own, mixer, orb: arcanus === "orb" && !twin });
    });
    return found;
  });
  if (!movers.length) return undefined;
  return (T) => {
    for (const { node, rest, q, clips, own, mixer, orb } of movers) {
      const at = stands(rest, q, offsetOf(clips, T));
      node.position.fromArray(at.p);
      node.quaternion.fromArray(at.q);
      node.scale.setScalar(at.s);
      if (orb) {
        node.updateMatrix();
        onOrb(node);
      }
      // Of its own animations the one that began last has it.
      const now = own.map(({ clip }) => playAt(clip, T));
      const last = now.findLastIndex((u, i) => u !== null && (T >= own[i].clip.at || !now.some((v, j) => v !== null && j < i)));
      own.forEach(({ clip, action }, i) => {
        action.setEffectiveWeight(i === last ? 1 : 0);
        action.time = Math.min(action.getClip().duration, (clip.from ?? 0) + (now[i] ?? 0));
      });
      if (own.length) mixer.update(0);
    }
  };
}
