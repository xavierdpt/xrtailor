// The 3D view: draws the cloth and the hands, and reports what the user does with them.
// It knows nothing about simulations, only about shapes to show one after another.
import type { meshViews, MeshView, Pick } from "@xrtailor/backend-wasm/view";
import type { Hand, Vector } from "@xrtailor/protocol";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import type { Shape } from "./samples.ts";

export interface ShownHand extends Hand { id: number; color: string; radius: number }
export interface StageEvents {
  onGrab(pick: Pick, point: Vector): void;
  onSelect(id: number | null): void;
  onTarget(id: number, target: Vector): void;
  /** Once per image, with the moment shown, in seconds. */
  onTime(time: number): void;
}

const CLOTH = new THREE.Color("#c9543f"), CLICK = 5, NEAR_HANDLE = 14; // pixels
const HOLD_END = 0.6; // seconds to stay on the last state before looping

interface HandModel { group: THREE.Group; target: THREE.Mesh; grabbed: THREE.Mesh; line: THREE.Line }

export class Stage {
  grabbing = false;
  playing = true;
  time = 0;
  /** States to play, in order. It may grow while it plays. */
  states: Float32Array[] = [];
  /** False while more states are coming. */
  complete = true;
  fps = 30;

  #renderer = new THREE.WebGLRenderer({ antialias: true });
  #scene = new THREE.Scene();
  #camera = new THREE.PerspectiveCamera(40, 1, 0.01, 50);
  #orbit = new OrbitControls(this.#camera, this.#renderer.domElement);
  #gizmo = new TransformControls(this.#camera, this.#renderer.domElement);
  #cloth: THREE.Mesh<THREE.BufferGeometry, THREE.Material> | null = null;
  #obstacle: THREE.Mesh | null = null;
  #view: MeshView | null = null;
  #triangles: Uint32Array = new Uint32Array();
  #hands: ShownHand[] = [];
  #models = new Map<number, HandModel>();
  #selected: number | null = null;
  #observer: ResizeObserver;
  #events: StageEvents;
  #last = 0;

  constructor(parent: HTMLElement, events: StageEvents) {
    this.#events = events;
    const canvas = this.#renderer.domElement;
    this.#renderer.setPixelRatio(devicePixelRatio);
    this.#renderer.shadowMap.enabled = true;
    parent.append(canvas);

    this.#scene.background = new THREE.Color("#1c1f24");
    this.#scene.add(new THREE.HemisphereLight("#dfe8ff", "#5a4a40", 1.5));
    const sun = new THREE.DirectionalLight("#fff4e0", 2.5);
    sun.position.set(1.5, 4, 2.5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.normalBias = 0.01;
    Object.assign(sun.shadow.camera, { left: -1.5, right: 1.5, top: 2, bottom: -2 });
    this.#scene.add(sun);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(3, 64).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: "#3a4049", roughness: 1 }));
    floor.receiveShadow = true;
    this.#scene.add(floor);

    this.#camera.position.set(1.4, 1.5, 2.9);
    this.#orbit.target.set(0, 0.75, 0);
    this.#gizmo.setSize(0.7);
    this.#scene.add(this.#gizmo.getHelper());
    this.#gizmo.addEventListener("dragging-changed", (e) => { this.#orbit.enabled = !e.value; });
    this.#gizmo.addEventListener("objectChange", () => {
      if (this.#selected === null) return;
      this.#events.onTarget(this.#selected, this.#models.get(this.#selected)!.target.position.toArray() as Vector);
    });

    // A click, unlike a drag, which turns the camera or moves the gizmo.
    let down: { x: number; y: number } | null = null;
    canvas.addEventListener("pointerdown", (e) => {
      down = e.button === 0 && !(this.#gizmo as { axis: string | null }).axis ? { x: e.clientX, y: e.clientY } : null;
    });
    canvas.addEventListener("pointerup", (e) => {
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < CLICK) this.#click(e);
      down = null;
    });

    this.#observer = new ResizeObserver(() => {
      const { clientWidth: width, clientHeight: height } = parent;
      if (!width || !height) return;
      this.#renderer.setSize(width, height);
      this.#camera.aspect = width / height;
      this.#camera.updateProjectionMatrix();
    });
    this.#observer.observe(parent);
    this.#renderer.setAnimationLoop((now) => this.#draw(now));
  }

  setCloth(makeView: Awaited<ReturnType<typeof meshViews>>, { rest, triangles, ball, body }: Shape) {
    this.#view?.dispose();
    for (const old of [this.#cloth, this.#obstacle]) {
      if (!old) continue;
      this.#scene.remove(old);
      old.geometry.dispose();
      (old.material as THREE.Material).dispose();
    }
    this.#view = makeView(rest, triangles);
    this.#triangles = triangles;
    const geometry = new THREE.BufferGeometry();
    geometry.setIndex(new THREE.BufferAttribute(triangles, 1));
    for (const name of ["position", "normal", "color"]) {
      geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(rest.length), 3));
    }
    this.#cloth = new THREE.Mesh(geometry,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }));
    this.#cloth.castShadow = this.#cloth.receiveShadow = true;
    this.#cloth.frustumCulled = false; // its shape changes all the time
    this.#scene.add(this.#cloth);
    let geometryOfObstacle: THREE.BufferGeometry | null = null;
    if (ball) geometryOfObstacle = new THREE.SphereGeometry(ball.radius, 48, 32).translate(ball.x, ball.y, ball.z);
    if (body) {
      const positions = body.positions.slice(), normals = new Float32Array(positions.length);
      const view = makeView(body.positions, body.triangles);
      view.blend(body.positions, body.positions, 0, positions, normals);
      view.dispose();
      geometryOfObstacle = new THREE.BufferGeometry();
      geometryOfObstacle.setIndex(new THREE.BufferAttribute(body.triangles, 1));
      geometryOfObstacle.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      geometryOfObstacle.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
    }
    this.#obstacle = geometryOfObstacle && new THREE.Mesh(geometryOfObstacle,
      new THREE.MeshStandardMaterial({ color: "#b9bec8", roughness: 0.6 }));
    if (this.#obstacle) {
      this.#obstacle.castShadow = this.#obstacle.receiveShadow = true;
      this.#scene.add(this.#obstacle);
    }
    this.#paint();
  }

  setHands(hands: ShownHand[], selected: number | null) {
    const samePatches = hands.length === this.#hands.length && hands.every((h, i) => {
      const old = this.#hands[i]!;
      return h.id === old.id && h.radius === old.radius && h.triangle === old.triangle;
    });
    this.#hands = hands;
    this.#selected = selected;
    for (const [id, { group, line, target, grabbed }] of this.#models) {
      if (hands.some((h) => h.id === id)) continue;
      this.#scene.remove(group);
      for (const part of [line, target, grabbed]) {
        part.geometry.dispose();
        (part.material as THREE.Material).dispose();
      }
      this.#models.delete(id);
    }
    for (const { id, color, target } of hands) {
      if (!this.#models.has(id)) this.#models.set(id, this.#model(color));
      this.#models.get(id)!.target.position.set(...target);
    }
    if (selected === null) this.#gizmo.detach();
    else this.#gizmo.attach(this.#models.get(selected)!.target);
    if (!samePatches) this.#paint();
  }

  get duration() { return Math.max(0, this.states.length - 1) / this.fps; }

  dispose() {
    this.#observer.disconnect();
    this.#renderer.setAnimationLoop(null);
    this.#gizmo.dispose();
    this.#orbit.dispose();
    this.#view?.dispose();
    this.#renderer.dispose();
    this.#renderer.domElement.remove();
  }

  #model(color: string): HandModel {
    const ball = (radius: number, opacity: number) => new THREE.Mesh(new THREE.SphereGeometry(radius, 24, 16),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false }));
    const target = ball(0.018, 0.9), grabbed = ball(0.008, 1);
    const line = new THREE.Line(new THREE.BufferGeometry().setAttribute("position",
      new THREE.BufferAttribute(new Float32Array(6), 3)), new THREE.LineBasicMaterial({ color, depthTest: false }));
    line.frustumCulled = false;
    for (const part of [target, grabbed, line]) part.renderOrder = 1; // always visible
    const group = new THREE.Group().add(target, grabbed, line);
    this.#scene.add(group);
    return { group, target, grabbed, line };
  }

  // Colors each patch, more strongly where the hand grabs more.
  #paint() {
    if (!this.#cloth || !this.#view) return;
    const colors = this.#cloth.geometry.attributes.color!;
    for (let i = 0; i < colors.count; i++) colors.setXYZ(i, CLOTH.r, CLOTH.g, CLOTH.b);
    const now = new THREE.Color();
    for (const hand of this.#hands) {
      const color = new THREE.Color(hand.color), weights = this.#view.patch(hand);
      const most = weights.reduce((a, b) => Math.max(a, b), 0);
      weights.forEach((w, i) => {
        if (w <= 0) return;
        now.setRGB(colors.getX(i), colors.getY(i), colors.getZ(i)).lerp(color, 0.3 + 0.6 * w / most);
        colors.setXYZ(i, now.r, now.g, now.b);
      });
    }
    colors.needsUpdate = true;
  }

  #click(e: PointerEvent) {
    const { left, top, width, height } = this.#renderer.domElement.getBoundingClientRect();
    const x = e.clientX - left, y = e.clientY - top;
    const projected = new THREE.Vector3();
    const handle = this.#hands.find(({ id }) => {
      projected.copy(this.#models.get(id)!.target.position).project(this.#camera);
      return Math.hypot((projected.x + 1) / 2 * width - x, (1 - projected.y) / 2 * height - y) < NEAR_HANDLE;
    });
    if (handle) return this.#events.onSelect(handle.id);
    if (!this.grabbing) return this.#events.onSelect(null);
    const origin = this.#camera.position;
    const direction = projected.set(x / width * 2 - 1, 1 - y / height * 2, 0.5).unproject(this.#camera)
      .sub(origin).normalize();
    const pick = this.#view?.pick(origin.toArray() as Vector, direction.toArray() as Vector);
    if (!pick) return;
    this.#events.onGrab(pick, direction.multiplyScalar(pick.distance).add(origin).toArray() as Vector);
  }

  #draw(now: number) {
    const elapsed = Math.min((now - this.#last) / 1000, 0.1);
    this.#last = now;
    if (this.#cloth && this.#view && this.states.length) {
      if (this.playing) this.time += elapsed;
      // Past the last known state: go back to the start, by which time there may be more.
      if (this.playing && this.time > this.duration + (this.complete ? HOLD_END : 0)) this.time = 0;
      const at = Math.min(this.time, this.duration) * this.fps;
      const index = Math.min(Math.floor(at), Math.max(0, this.states.length - 2));
      const { position, normal } = this.#cloth.geometry.attributes as Record<string, THREE.BufferAttribute>;
      this.#view.blend(this.states[index]!, this.states[index + 1] ?? this.states[index]!, at - index,
        position!.array as Float32Array, normal!.array as Float32Array);
      position!.needsUpdate = normal!.needsUpdate = true;
      this.#moveHands(position!);
    }
    this.#events.onTime(Math.min(this.time, this.duration));
    this.#orbit.update();
    this.#renderer.render(this.#scene, this.#camera);
  }

  // Puts the marker of each grab on the cloth as it is shown, with a line to its target.
  #moveHands(position: THREE.BufferAttribute) {
    const corner = new THREE.Vector3();
    for (const { id, triangle, u, v } of this.#hands) {
      const { target, grabbed, line } = this.#models.get(id)!;
      grabbed.position.set(0, 0, 0);
      [1 - u - v, u, v].forEach((share, k) => {
        grabbed.position.addScaledVector(corner.fromBufferAttribute(position, this.#triangles[3 * triangle + k]!), share);
      });
      const ends = line.geometry.attributes.position as THREE.BufferAttribute;
      ends.setXYZ(0, ...grabbed.position.toArray());
      ends.setXYZ(1, ...target.position.toArray());
      ends.needsUpdate = true;
    }
  }
}
