import * as THREE from 'three';
import { ModelLoaderFactory } from '../loaders/ModelLoaderFactory.js';

const TCP_CANDIDATES = ['tool0', 'ee_link', 'end_effector', 'wrist_3_link', 'link6', 'link_6', 'gripper_link'];

export function defaultTcpLinkName(model) {
    if (!model?.links) return null;
    for (const n of TCP_CANDIDATES) {
        if (model.links.has(n)) return n;
    }
    return deepestLeafLinkName(model);
}

function deepestLeafLinkName(model) {
    const isParent = new Set();
    model.joints.forEach((j) => {
        if (j.parent) isParent.add(j.parent);
    });
    const leaves = [...model.links.keys()].filter((name) => !isParent.has(name));
    let best = model.rootLink;
    let bestD = -1;
    for (const leaf of leaves) {
        const d = depthFromRoot(model, leaf);
        if (d > bestD) {
            bestD = d;
            best = leaf;
        }
    }
    return best;
}

function depthFromRoot(model, linkName) {
    let d = 0;
    let cur = linkName;
    while (cur && cur !== model.rootLink) {
        let jn = null;
        model.joints.forEach((j) => {
            if (j.child === cur) jn = j;
        });
        if (!jn) break;
        d++;
        cur = jn.parent;
    }
    return d;
}

export function jointChainToLink(model, linkName) {
    const chain = [];
    let cur = linkName;
    while (cur && cur !== model.rootLink) {
        let jn = null;
        model.joints.forEach((j) => {
            if (j.child === cur) jn = j;
        });
        if (!jn) break;
        chain.push(jn);
        cur = jn.parent;
    }
    chain.reverse();
    return chain.filter((j) => ['revolute', 'continuous', 'prismatic'].includes(j.type));
}

function getLinkObject(model, linkName) {
    const link = model.getLink(linkName);
    return link?.threeObject || null;
}

export function getTcpPoseInBase(model, tcpLinkName) {
    if (!model?.threeObject || !model.rootLink || !tcpLinkName) return null;
    model.threeObject.updateMatrixWorld(true);
    const base = getLinkObject(model, model.rootLink);
    const tcp = getLinkObject(model, tcpLinkName);
    if (!base || !tcp) return null;
    const invBase = new THREE.Matrix4().copy(base.matrixWorld).invert();
    const rel = new THREE.Matrix4().multiplyMatrices(invBase, tcp.matrixWorld);
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const sc = new THREE.Vector3();
    rel.decompose(pos, quat, sc);
    return { position: pos, quaternion: quat.clone().normalize() };
}

function quatToRotationVector(q) {
    const qq = q.clone().normalize();
    if (qq.w < 0) qq.multiplyScalar(-1);
    const w = Math.min(1, Math.max(-1, qq.w));
    let angle = 2 * Math.acos(w);
    const s = Math.sqrt(Math.max(0, 1 - w * w));
    if (s < 1e-8) return new THREE.Vector3(0, 0, 0);
    return new THREE.Vector3(qq.x / s, qq.y / s, qq.z / s).multiplyScalar(angle);
}

function deltaRotVec(qA, qB) {
    const inv = qB.clone().invert();
    const qd = qA.clone().multiply(inv).normalize();
    return quatToRotationVector(qd);
}

function poseError6(targetPos, targetQuat, curPos, curQuat, out) {
    out[0] = targetPos.x - curPos.x;
    out[1] = targetPos.y - curPos.y;
    out[2] = targetPos.z - curPos.z;
    const r = deltaRotVec(targetQuat, curQuat);
    out[3] = r.x;
    out[4] = r.y;
    out[5] = r.z;
}

function applyJointVector(model, jointNames, q, ignoreLimits) {
    jointNames.forEach((name, i) => {
        ModelLoaderFactory.setJointAngle(model, name, q[i], ignoreLimits);
        const j = model.getJoint(name);
        if (j) j.currentValue = q[i];
    });
    if (model.threeObject) model.threeObject.updateMatrixWorld(true);
}

function clampQ(model, jointNames, q, ignoreLimits) {
    if (ignoreLimits) return q;
    return q.map((val, i) => {
        const j = model.getJoint(jointNames[i]);
        if (!j?.limits || j.limits.lower === undefined || j.limits.upper === undefined) return val;
        return Math.min(Math.max(val, j.limits.lower), j.limits.upper);
    });
}

function buildJacobian(model, tcpLinkName, jointNames, q, curPos, curQuat, eps, ignoreLimits, J) {
    const m = 6;
    const n = jointNames.length;
    for (let j = 0; j < n; j++) {
        const saved = q[j];
        q[j] = saved + eps;
        applyJointVector(model, jointNames, q, ignoreLimits);
        const curP = getTcpPoseInBase(model, tcpLinkName);
        q[j] = saved;
        applyJointVector(model, jointNames, q, ignoreLimits);
        if (!curP) {
            for (let i = 0; i < m; i++) J[i][j] = 0;
            continue;
        }
        J[0][j] = (curP.position.x - curPos.x) / eps;
        J[1][j] = (curP.position.y - curPos.y) / eps;
        J[2][j] = (curP.position.z - curPos.z) / eps;
        const drot = deltaRotVec(curP.quaternion, curQuat);
        J[3][j] = drot.x / eps;
        J[4][j] = drot.y / eps;
        J[5][j] = drot.z / eps;
    }
}

function solve6x6Augmented(A, b) {
    const n = 6;
    const M = [];
    for (let i = 0; i < n; i++) {
        M.push([...A[i], b[i]]);
    }
    for (let col = 0; col < n; col++) {
        let piv = col;
        for (let r = col + 1; r < n; r++) {
            if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
        }
        if (piv !== col) {
            const t = M[col];
            M[col] = M[piv];
            M[piv] = t;
        }
        const div = M[col][col];
        if (Math.abs(div) < 1e-14) return null;
        for (let c = col; c <= n; c++) M[col][c] /= div;
        for (let r = 0; r < n; r++) {
            if (r === col) continue;
            const f = M[r][col];
            if (Math.abs(f) < 1e-15) continue;
            for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c];
        }
    }
    return M.map((row) => row[n]);
}

function dlsMultiply(model, jointNames, q, J, e, lambda, stepScale, ignoreLimits) {
    const m = 6;
    const n = jointNames.length;
    const M = Array(6)
        .fill(0)
        .map(() => Array(6).fill(0));
    const l2 = lambda * lambda;
    for (let i = 0; i < m; i++) {
        for (let j = 0; j < m; j++) {
            let s = 0;
            for (let k = 0; k < n; k++) s += J[i][k] * J[j][k];
            M[i][j] = s + (i === j ? l2 : 0);
        }
    }
    const y = solve6x6Augmented(M, e);
    if (!y) return null;
    const dq = Array(n).fill(0);
    for (let k = 0; k < n; k++) {
        let s = 0;
        for (let i = 0; i < m; i++) s += J[i][k] * y[i];
        dq[k] = s * stepScale;
    }
    const qn = q.map((v, i) => v + dq[i]);
    return clampQ(model, jointNames, qn, ignoreLimits);
}

export function numericalIkSolve(model, tcpLinkName, targetPos, targetQuat, options = {}) {
    const chain = jointChainToLink(model, tcpLinkName);
    if (chain.length === 0) return { ok: false, reason: 'noChain' };

    const jointNames = chain.map((j) => j.name);
    const q0 = jointNames.map((name) => model.getJoint(name)?.currentValue ?? 0);
    const q =
        options.initialQ && options.initialQ.length === jointNames.length
            ? [...options.initialQ]
            : [...q0];

    const maxIter = options.maxIter ?? 40;
    const tolPos = options.tolPos ?? 0.004;
    const tolRot = options.tolRot ?? 0.04;
    const lambda = options.lambda ?? 0.25;
    const eps = options.eps ?? 1e-3;
    const stepScale = options.stepScale ?? 0.55;
    const ignoreLimits = !!options.ignoreLimits;

    const e = new Array(6);
    const J = Array(6)
        .fill(0)
        .map(() => Array(jointNames.length).fill(0));

    let bestQ = [...q];
    let bestPosErr = Infinity;
    let bestRotErr = Infinity;
    let bestErr = Infinity;

    for (let iter = 0; iter < maxIter; iter++) {
        applyJointVector(model, jointNames, q, ignoreLimits);
        const cur = getTcpPoseInBase(model, tcpLinkName);
        if (!cur) {
            return {
                ok: false,
                reason: 'fk',
                q: bestQ,
                jointNames,
                posErr: bestPosErr,
                rotErr: bestRotErr
            };
        }

        poseError6(targetPos, targetQuat, cur.position, cur.quaternion, e);
        const posErr = Math.hypot(e[0], e[1], e[2]);
        const rotErr = Math.hypot(e[3], e[4], e[5]);
        const err = posErr + rotErr;
        if (err < bestErr) {
            bestErr = err;
            bestPosErr = posErr;
            bestRotErr = rotErr;
            bestQ = [...q];
        }
        if (posErr < tolPos && rotErr < tolRot) {
            return { ok: true, q: [...q], jointNames, posErr, rotErr };
        }

        buildJacobian(model, tcpLinkName, jointNames, q, cur.position, cur.quaternion, eps, ignoreLimits, J);
        const qNext = dlsMultiply(model, jointNames, q, J, e, lambda, stepScale, ignoreLimits);
        if (!qNext) {
            break;
        }
        for (let i = 0; i < q.length; i++) q[i] = qNext[i];
    }

    applyJointVector(model, jointNames, bestQ, ignoreLimits);
    const cur = getTcpPoseInBase(model, tcpLinkName);
    if (!cur) {
        return {
            ok: false,
            reason: 'fk',
            q: bestQ,
            jointNames,
            posErr: bestPosErr,
            rotErr: bestRotErr
        };
    }
    poseError6(targetPos, targetQuat, cur.position, cur.quaternion, e);
    const posErr = Math.hypot(e[0], e[1], e[2]);
    const rotErr = Math.hypot(e[3], e[4], e[5]);
    const ok = posErr < tolPos * 3 && rotErr < tolRot * 3;
    return { ok, q: [...bestQ], jointNames, posErr, rotErr };
}

export function quaternionFromRpyRollPitchYaw(roll, pitch, yaw) {
    const euler = new THREE.Euler(roll, pitch, yaw, 'XYZ');
    return new THREE.Quaternion().setFromEuler(euler);
}

export function rotationAngleBetweenQuaternions(a, b) {
    return 2 * Math.acos(Math.min(1, Math.abs(a.dot(b))));
}
