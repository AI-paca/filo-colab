// A small surface-wave model in a plane. Two damped modes deform each
// perimeter. Inertia comes from the number of records in the group.
export function surface(mass: number) {
  const modes = [
    { q: 0, v: 0 },
    { q: 0, v: 0 },
  ];
  const inertia = 0.5 + mass;
  return (dt: number, phase: number, pressure: number) => {
    // Substeps keep the damped spring stable even on software WebGL.
    const n = Math.max(1, Math.ceil(dt * 120));
    modes.forEach((mode, j) => {
      const stiffness = 4 + j * 2;
      const damping = 1.46 * Math.sqrt(stiffness * inertia);
      const drive =
        Math.sin(phase * (1 + j * 0.65) + j * 2) * (0.13 - j * 0.048) + pressure * (j ? 0.06 : -0.25);
      for (let k = 0; k < n; k++) {
        const force = stiffness * (drive - mode.q) - damping * mode.v;
        mode.v += ((force / inertia) * dt) / n;
        mode.q += (mode.v * dt) / n;
      }
    });
    return modes.map((m) => m.q);
  };
}

// The integral of r(θ)^2 / 2 over a revolution is πR² for all phases.
// Different Fourier modes are orthogonal, so their squared amplitudes add.
export function surfaceRadius(a: number, phase: number, quadrupole: number, triangle: number) {
  const compensation = 1 / Math.sqrt(1 + (quadrupole ** 2 + triangle ** 2) * 0.5);
  return (
    compensation * (1 + quadrupole * Math.cos(2 * a + phase) + triangle * Math.sin(3 * a - 0.62 * phase))
  );
}
