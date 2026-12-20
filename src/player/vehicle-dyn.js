/**
 * Shared arcade vehicle dynamics (truck + HMMWV).
 *  - throttle against the direction of travel BRAKES hard (instead of crawling to a stop)
 *  - steering is a bicycle model: yaw rate = speed * tan(steerAngle) / wheelbase,
 *    so the vehicle turns tightly when slow and stays planted when fast, and
 *    reverse steering inverts by itself
 */
import * as THREE from 'three';

export function driveSpeed(speed, throttle, accel, maxFwd, maxRev, dt) {
  if (throttle === 0) return THREE.MathUtils.lerp(speed, 0, 1 - Math.exp(-1.6 * dt));
  const against = throttle * speed < -0.2;          // pedal opposes motion -> brake
  const a = against ? accel * 2.4 : (throttle > 0 ? accel : accel * 0.8);
  // power fades near top speed so it eases into the limit
  const top = throttle > 0 ? maxFwd : maxRev;
  const fade = against ? 1 : Math.max(0.15, 1 - Math.pow(Math.abs(speed) / top, 3));
  return THREE.MathUtils.clamp(speed + a * fade * throttle * dt, -maxRev, maxFwd);
}

/** returns the new heading */
export function steerHeading(heading, speed, steerSm, maxFwd, dt, wheelbase = 2.7) {
  const k = Math.min(1, Math.abs(speed) / maxFwd);
  const angle = steerSm * 0.62 * (1 - 0.55 * k);
  const rate = THREE.MathUtils.clamp(speed * Math.tan(angle) / wheelbase, -2.3, 2.3);
  return heading - rate * dt;
}

/** body = 3 circles along the hull so the rear + sides cannot clip walls */
export function bodyCircles(x, z, heading, half = 1.6, r = 1.1) {
  const sx = Math.sin(heading), sz = Math.cos(heading);
  return [[x - sx * half, z - sz * half, r], [x, z, r], [x + sx * half, z + sz * half, r]];
}
