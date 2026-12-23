// Rapier world with a fixed 120 Hz step. Static colliders are plain boxes/cylinders so buildings are cheap.
import RAPIER from '@dimforge/rapier3d-compat';
import type { Quaternion, Vector3 } from 'three';

export { RAPIER };
export const STEP = 1 / 120;
export let world: RAPIER.World;
export async function initPhysics() {
  await RAPIER.init();
  world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = STEP;
}
/** Collision groups: membership << 16 | filter. */
export const G_STATIC = (0x0001 << 16) | 0xffff;
export const G_PLAYER = (0x0002 << 16) | 0xfffd;
/** Solid for the pilot but ignored by rays, so poles and trunks never pull the camera in. */
export const G_THIN = (0x0008 << 16) | 0xffff;
export const RAY_STATIC = (0x0004 << 16) | 0x0001;

type Opt = { yaw?: number; quat?: Quaternion; tag?: string; friction?: number; restitution?: number };
/** Surface names by collider handle ('road', 'glass', 'metal', 'grass', 'water', 'concrete'). */
export const tags = new Map<number, string>();
const place = (d: RAPIER.ColliderDesc, x: number, y: number, z: number, o: Opt) => {
  d.setTranslation(x, y, z).setCollisionGroups(G_STATIC).setFriction(o.friction ?? 0.8).setRestitution(o.restitution ?? 0.05);
  if (o.quat) d.setRotation(o.quat);
  else if (o.yaw) d.setRotation({ x: 0, y: Math.sin(o.yaw / 2), z: 0, w: Math.cos(o.yaw / 2) });
  const c = world.createCollider(d);
  if (o.tag) tags.set(c.handle, o.tag);
  return c;
};
/** Axis-aligned (or yawed) static box given its centre and full size. */
export const addBox = (x: number, y: number, z: number, sx: number, sy: number, sz: number, o: Opt = {}) => place(RAPIER.ColliderDesc.cuboid(sx / 2, sy / 2, sz / 2), x, y, z, o);
export const addCylinder = (x: number, y: number, z: number, r: number, h: number, o: Opt = {}) => place(RAPIER.ColliderDesc.cylinder(h / 2, r), x, y, z, o);
export const addMesh = (verts: Float32Array, idx: Uint32Array, o: Opt = {}) => place(RAPIER.ColliderDesc.trimesh(verts, idx), 0, 0, 0, o);
export const removeCollider = (c: RAPIER.Collider) => { tags.delete(c.handle); world.removeCollider(c, false); };

const ray = { origin: { x: 0, y: 0, z: 0 }, dir: { x: 0, y: -1, z: 0 } } as RAPIER.Ray;
/** Distance to the first static surface along dir, or null. */
export function cast(o: Vector3, d: Vector3, max: number): { dist: number; normal: { x: number; y: number; z: number }; tag: string } | null {
  ray.origin = o; ray.dir = d;
  const h = world.castRayAndGetNormal(ray, max, true, undefined, RAY_STATIC);
  return h ? { dist: h.timeOfImpact, normal: h.normal, tag: tags.get(h.collider.handle) ?? 'concrete' } : null;
}
