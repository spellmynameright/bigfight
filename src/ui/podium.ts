import * as THREE from 'three';

/** Bevelled arena pedestal. A radial shadow seats the fighter on the inlaid
 * floor. The lit rim and the vents share the fighter's own suit colour.
 * All bands share vertices along their circumference and take one draw. */
export function podium(accent: number): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> {
  const steel = 0x516093, ink = 0x151836, edge = 0xaebfe3;
  const light = new THREE.Color(accent).lerp(new THREE.Color(0xffffff), 0.38).getHex();
  const rgb = new THREE.Color();
  const positions: number[] = [], colours: number[] = [], indices: number[] = [];
  const steps = 96;
  // From the centre of the floor out to the rim and down the drum.
  const profile: [number, number, number, number?][] = [
    [0, 0.024, 0x151533], [0.32, 0.024, 0x1c2246], [0.62, 0.024, steel],
    [0.7, 0.024, 0x6874a0], [0.71, 0.024, ink], [0.727, 0.024, ink],
    [0.738, 0.024, light], [0.75, 0.024, light], [0.76, 0.024, steel],
    [0.854, 0.024, 0x313867], [0.87, 0.024, ink], [0.896, 0.024, ink],
    [0.905, 0.024, accent], [0.955, 0.024, light], [0.984, 0.009, accent],
    [0.984, -0.022, accent], [0.984, -0.027, ink], [0.984, -0.059, ink],
    [0.97, -0.075, steel], [0.966, -0.088, ink],
    [0.97, -0.104, ink, accent], [0.98, -0.152, ink, light],
    [0.982, -0.16, ink], [0.992, -0.224, 0x2e315c], [1.053, -0.245, edge],
    [1.08, -0.267, steel], [1.08, -0.315, 0x292947], [1.045, -0.36, ink], [0, -0.36, ink],
  ];
  profile.forEach(([radius, y, color, vent], row) => {
    for (let i = 0; i < steps; i++) {
      const angle = (i / steps) * 2 * Math.PI;
      const lit = vent !== undefined && i % 8 < 5;
      rgb.setHex(lit ? vent : color);
      if (!lit && color !== light && color !== accent) rgb.multiplyScalar(0.9 + 0.23 * Math.cos(angle + 0.8));
      positions.push(radius * Math.sin(angle), y, radius * Math.cos(angle));
      colours.push(rgb.r, rgb.g, rgb.b);
      if (row === 0) continue;
      const a = row * steps + i, b = row * steps + (i + 1) % steps;
      indices.push(a - steps, a, b, a - steps, b, b - steps);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  geometry.setIndex(indices);
  return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
}
