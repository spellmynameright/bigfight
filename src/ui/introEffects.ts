import * as THREE from 'three';

// Keep the last fraction of a second in stage space so the ribbon follows
// the actual arm motion through a turn, including the near and far sides.
function ribbon(scene: THREE.Scene, shard: THREE.Object3D, side: number) {
  const count = 22;
  const geometry = new THREE.PlaneGeometry(1, 1, 1, count - 1);
  const points = geometry.getAttribute('position');
  const colors = new THREE.Float32BufferAttribute(new Float32Array(2 * count * 4), 4);
  geometry.setAttribute('color', colors);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  }));
  mesh.frustumCulled = mesh.visible = false;
  scene.add(mesh);
  const history = Array.from({ length: count }, () => ({ t: -1, edge: new THREE.Vector3(), inner: new THREE.Vector3() }));
  let last = 0;
  return {
    draw(t: number) {
      const active = t > 2.22 && t < 2.79 || t > 3.64 && t < 4.79 || t > 6.77 && t < 7.18 || t > 9.21 && t < 9.73;
      mesh.visible = active;
      if (!active) return;
      const current = history[last]!;
      if (t < current.t || t > current.t + .1) for (const row of history) row.t = -1;
      if (t !== current.t) last = (last + 1) % count;
      const row = history[last]!;
      row.t = t;
      shard.localToWorld(row.edge.set(side * .234, -.685, 0));
      shard.localToWorld(row.inner.set(side * .075, -.39, 0));
      let rows = 0;
      for (let i = 0; i < count; i++) {
        const { t: at, edge, inner } = history[(last + count - i) % count]!;
        const fade = 1 - (t - at) / .145;
        if (fade <= 0 || at < 0) break;
        points.setXYZ(2*i, edge.x, edge.y, edge.z);
        points.setXYZ(2*i+1, edge.x + (inner.x-edge.x)*fade, edge.y + (inner.y-edge.y)*fade, edge.z + (inner.z-edge.z)*fade);
        colors.setXYZW(2*i, 1, .43, .91, fade * .95);
        colors.setXYZW(2*i+1, .44, .02, .98, 0);
        rows++;
      }
      geometry.setDrawRange(0, 6 * (rows-1));
      points.needsUpdate = colors.needsUpdate = true;
    },
    dispose() {
      mesh.removeFromParent();
      geometry.dispose();
      mesh.material.dispose();
    },
  };
}

export function shrineTrails(scene: THREE.Scene, root: THREE.Object3D) {
  const pair: ReturnType<typeof ribbon>[] = [];
  for (const [i, name] of ['left', 'right'].entries()) {
    const shard = root.getObjectByName('shadow-shard-' + name);
    if (shard) pair.push(ribbon(scene, shard, i ? 1 : -1));
  }
  return {
    draw(t: number) { for (const trail of pair) trail.draw(t); },
    dispose() { for (const trail of pair) trail.dispose(); },
  };
}

// The hatchling sneezes a firework on the reward screen. It leaves his mouth
// in world space so he can recoil and watch it open above him.
export function sneeze(scene: THREE.Scene, head: THREE.Object3D) {
  const shape = new THREE.Shape();
  shape.moveTo(0, 1);
  for (let i = 1; i <= 8; i++) {
    const a = i * Math.PI / 4, r = i % 2 ? .35 : 1;
    shape.lineTo(r * Math.sin(a), r * Math.cos(a));
  }
  const sparks = new THREE.InstancedMesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({
    side: THREE.DoubleSide, depthWrite: false,
  }), 36);
  sparks.frustumCulled = sparks.visible = false;
  const transform = new THREE.Object3D(), origin = new THREE.Vector3();
  const gold = new THREE.Color(0xffc029), hot = new THREE.Color(0xfffcdb), red = new THREE.Color(0xff4f27);
  for (let i = 0; i < sparks.count; i++) sparks.setColorAt(i, i % 2 ? gold : i % 4 ? red : hot);
  scene.add(sparks);
  let fired = false;
  return {
    draw(t: number) {
      const age = t - 11.31;
      if (age < 0) fired = false;
      sparks.visible = age >= 0 && age < 1.64;
      if (!sparks.visible) return;
      if (!fired) head.localToWorld(origin.set(0, -.33, .82));
      fired = true;
      for (let i = 0; i < sparks.count; i++) {
        const fly = THREE.MathUtils.smoothstep(age - .009 * (i % 9), 0, .36);
        const p = THREE.MathUtils.clamp((age - .32 - .007 * (i % 9)) / 1.24, 0, 1);
        const angle = 2 * Math.PI * i / sparks.count;
        const spread = (1 - (1-p) ** 6) * .018;
        const x = 16 * Math.sin(angle) ** 3;
        const y = 13*Math.cos(angle) - 5*Math.cos(2*angle) - 2*Math.cos(3*angle) - Math.cos(4*angle);
        transform.position.copy(origin);
        transform.position.x += .43 * fly + x * spread;
        transform.position.y += .39 * fly + y * spread + p * (.36 - .48 * p);
        transform.position.z += .17 * fly;
        transform.rotation.z = age * 4 + angle;
        transform.scale.setScalar((.042 + .011 * Math.cos(24 * age + i)) * (1 - p ** 3) * Math.min(1, age * 14));
        transform.updateMatrix();
        sparks.setMatrixAt(i, transform.matrix);
      }
      sparks.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      sparks.removeFromParent();
      sparks.dispose();
      sparks.geometry.dispose();
      sparks.material.dispose();
    },
  };
}
