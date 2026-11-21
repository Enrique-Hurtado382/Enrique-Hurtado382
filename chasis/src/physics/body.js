// Cuerpo rígido 3D con integración semi-implícita (Euler simpléctico).
// Las orientaciones se guardan como cuaternión y como matriz de rotación
// (fila mayor, R[0..8]) para que los bucles calientes trabajen con números.

export class RigidBody {
  constructor(mass, ix, iy, iz) {
    this.mass = mass;
    this.invMass = mass > 0 ? 1 / mass : 0;
    this.inertia = [ix, iy, iz];
    this.invInertia = [ix > 0 ? 1 / ix : 0, iy > 0 ? 1 / iy : 0, iz > 0 ? 1 / iz : 0];
    this.pos = [0, 0, 0];
    this.quat = [0, 0, 0, 1]; // x y z w
    this.vel = [0, 0, 0];
    this.angVel = [0, 0, 0];
    this.force = [0, 0, 0];
    this.torque = [0, 0, 0];
    this.R = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    this.Iw = [0, 0, 0, 0, 0, 0, 0, 0, 0]; // inversa del tensor de inercia en coordenadas de mundo
    this.acc = [0, 0, 0]; // aceleración del último paso (para sensores, cámara y sonido)
    this.sleeping = false;
    this.sleepTimer = 0;
    this.gravityScale = 1;
    this.linearDamping = 0.0;
    this.angularDamping = 0.0;
    this.updateDerived();
  }

  setMass(mass, ix, iy, iz) {
    this.mass = mass;
    this.invMass = 1 / mass;
    this.inertia = [ix, iy, iz];
    this.invInertia = [1 / ix, 1 / iy, 1 / iz];
    this.updateDerived();
  }

  updateDerived() {
    const [x, y, z, w] = this.quat;
    const R = this.R;
    const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
    R[0] = 1 - 2 * (yy + zz); R[1] = 2 * (xy - wz); R[2] = 2 * (xz + wy);
    R[3] = 2 * (xy + wz); R[4] = 1 - 2 * (xx + zz); R[5] = 2 * (yz - wx);
    R[6] = 2 * (xz - wy); R[7] = 2 * (yz + wx); R[8] = 1 - 2 * (xx + yy);
    const [a, b, c] = this.invInertia;
    const I = this.Iw;
    // Iw = R diag(a,b,c) Rᵀ
    for (let i = 0; i < 3; i++) {
      for (let j = i; j < 3; j++) {
        const v = R[i * 3] * a * R[j * 3] + R[i * 3 + 1] * b * R[j * 3 + 1] + R[i * 3 + 2] * c * R[j * 3 + 2];
        I[i * 3 + j] = v;
        I[j * 3 + i] = v;
      }
    }
  }

  // Punto local → mundo
  toWorld(lx, ly, lz, out) {
    const R = this.R;
    out[0] = this.pos[0] + R[0] * lx + R[1] * ly + R[2] * lz;
    out[1] = this.pos[1] + R[3] * lx + R[4] * ly + R[5] * lz;
    out[2] = this.pos[2] + R[6] * lx + R[7] * ly + R[8] * lz;
    return out;
  }

  dirToWorld(lx, ly, lz, out) {
    const R = this.R;
    out[0] = R[0] * lx + R[1] * ly + R[2] * lz;
    out[1] = R[3] * lx + R[4] * ly + R[5] * lz;
    out[2] = R[6] * lx + R[7] * ly + R[8] * lz;
    return out;
  }

  dirToLocal(wx, wy, wz, out) {
    const R = this.R;
    out[0] = R[0] * wx + R[3] * wy + R[6] * wz;
    out[1] = R[1] * wx + R[4] * wy + R[7] * wz;
    out[2] = R[2] * wx + R[5] * wy + R[8] * wz;
    return out;
  }

  toLocal(wx, wy, wz, out) {
    return this.dirToLocal(wx - this.pos[0], wy - this.pos[1], wz - this.pos[2], out);
  }

  // Velocidad de un punto (mundo)
  pointVel(px, py, pz, out) {
    const rx = px - this.pos[0], ry = py - this.pos[1], rz = pz - this.pos[2];
    const w = this.angVel;
    out[0] = this.vel[0] + w[1] * rz - w[2] * ry;
    out[1] = this.vel[1] + w[2] * rx - w[0] * rz;
    out[2] = this.vel[2] + w[0] * ry - w[1] * rx;
    return out;
  }

  addForce(fx, fy, fz) {
    this.force[0] += fx;
    this.force[1] += fy;
    this.force[2] += fz;
  }

  addForceAt(fx, fy, fz, px, py, pz) {
    this.force[0] += fx;
    this.force[1] += fy;
    this.force[2] += fz;
    const rx = px - this.pos[0], ry = py - this.pos[1], rz = pz - this.pos[2];
    this.torque[0] += ry * fz - rz * fy;
    this.torque[1] += rz * fx - rx * fz;
    this.torque[2] += rx * fy - ry * fx;
  }

  applyImpulseAt(jx, jy, jz, px, py, pz) {
    const im = this.invMass;
    this.vel[0] += jx * im;
    this.vel[1] += jy * im;
    this.vel[2] += jz * im;
    const rx = px - this.pos[0], ry = py - this.pos[1], rz = pz - this.pos[2];
    const tx = ry * jz - rz * jy, ty = rz * jx - rx * jz, tz = rx * jy - ry * jx;
    const I = this.Iw;
    this.angVel[0] += I[0] * tx + I[1] * ty + I[2] * tz;
    this.angVel[1] += I[3] * tx + I[4] * ty + I[5] * tz;
    this.angVel[2] += I[6] * tx + I[7] * ty + I[8] * tz;
  }

  // Masa efectiva en la dirección n aplicada en el punto p (para contactos)
  effMass(px, py, pz, nx, ny, nz) {
    const rx = px - this.pos[0], ry = py - this.pos[1], rz = pz - this.pos[2];
    const cx = ry * nz - rz * ny, cy = rz * nx - rx * nz, cz = rx * ny - ry * nx;
    const I = this.Iw;
    const ix = I[0] * cx + I[1] * cy + I[2] * cz;
    const iy = I[3] * cx + I[4] * cy + I[5] * cz;
    const iz = I[6] * cx + I[7] * cy + I[8] * cz;
    const ang = (iy * nz - iz * ny) * nx + (iz * nx - ix * nz) * ny + (ix * ny - iy * nx) * nz;
    return 1 / (this.invMass + ang);
  }

  integrate(dt, g) {
    const im = this.invMass;
    const ax = this.force[0] * im;
    const ay = this.force[1] * im + g * this.gravityScale;
    const az = this.force[2] * im;
    this.acc[0] = ax;
    this.acc[1] = ay - g * this.gravityScale; // aceleración "sentida" (sin gravedad)
    this.acc[2] = az;
    this.vel[0] += ax * dt;
    this.vel[1] += ay * dt;
    this.vel[2] += az * dt;
    if (this.linearDamping) {
      const d = Math.max(0, 1 - this.linearDamping * dt);
      this.vel[0] *= d;
      this.vel[1] *= d;
      this.vel[2] *= d;
    }
    const I = this.Iw;
    const t = this.torque;
    const w = this.angVel;
    w[0] += (I[0] * t[0] + I[1] * t[1] + I[2] * t[2]) * dt;
    w[1] += (I[3] * t[0] + I[4] * t[1] + I[5] * t[2]) * dt;
    w[2] += (I[6] * t[0] + I[7] * t[1] + I[8] * t[2]) * dt;
    if (this.angularDamping) {
      const d = Math.max(0, 1 - this.angularDamping * dt);
      w[0] *= d;
      w[1] *= d;
      w[2] *= d;
    }
    const wl = Math.hypot(w[0], w[1], w[2]);
    if (wl > 80) {
      const s = 80 / wl;
      w[0] *= s;
      w[1] *= s;
      w[2] *= s;
    }
    this.pos[0] += this.vel[0] * dt;
    this.pos[1] += this.vel[1] * dt;
    this.pos[2] += this.vel[2] * dt;
    // q += ½ (ω,0) ⊗ q dt
    const q = this.quat;
    const [qx, qy, qz, qw] = q;
    const hx = w[0] * dt * 0.5, hy = w[1] * dt * 0.5, hz = w[2] * dt * 0.5;
    q[0] += hx * qw + hy * qz - hz * qy;
    q[1] += hy * qw + hz * qx - hx * qz;
    q[2] += hz * qw + hx * qy - hy * qx;
    q[3] += -hx * qx - hy * qy - hz * qz;
    const ql = Math.hypot(q[0], q[1], q[2], q[3]);
    q[0] /= ql;
    q[1] /= ql;
    q[2] /= ql;
    q[3] /= ql;
    this.force[0] = this.force[1] = this.force[2] = 0;
    this.torque[0] = this.torque[1] = this.torque[2] = 0;
    this.updateDerived();
  }

  speed() {
    return Math.hypot(this.vel[0], this.vel[1], this.vel[2]);
  }

  kinetic() {
    const w = this.angVel;
    const R = this.R;
    // energía rotacional en ejes locales
    const lx = R[0] * w[0] + R[3] * w[1] + R[6] * w[2];
    const ly = R[1] * w[0] + R[4] * w[1] + R[7] * w[2];
    const lz = R[2] * w[0] + R[5] * w[1] + R[8] * w[2];
    const [ix, iy, iz] = this.inertia;
    return 0.5 * this.mass * (this.vel[0] ** 2 + this.vel[1] ** 2 + this.vel[2] ** 2) + 0.5 * (ix * lx * lx + iy * ly * ly + iz * lz * lz);
  }

  setRotationY(angle) {
    this.quat[0] = 0;
    this.quat[1] = Math.sin(angle / 2);
    this.quat[2] = 0;
    this.quat[3] = Math.cos(angle / 2);
    this.updateDerived();
  }
}
