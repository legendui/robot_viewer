import * as THREE from 'three';

export function quadBezierPoint(p0, p1, p2, t) {
    const u = 1 - t;
    return new THREE.Vector3(
        u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x,
        u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y,
        u * u * p0.z + 2 * u * t * p1.z + t * t * p2.z
    );
}

export function quadBezierLength(p0, p1, p2, samples = 24) {
    let len = 0;
    let prev = p0.clone();
    for (let i = 1; i <= samples; i++) {
        const t = i / samples;
        const p = quadBezierPoint(p0, p1, p2, t);
        len += prev.distanceTo(p);
        prev = p;
    }
    return len;
}

export function sampleQuadBezier(p0, p1, p2, segments = 32) {
    const pts = [];
    for (let i = 0; i <= segments; i++) {
        pts.push(quadBezierPoint(p0, p1, p2, i / segments));
    }
    return pts;
}
