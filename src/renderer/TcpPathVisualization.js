import * as THREE from 'three';
import { sampleQuadBezier } from '../kinematics/TcpCurveMath.js';

export class TcpPathVisualization {
    constructor(sceneManager) {
        this.sceneManager = sceneManager;
        this.app = null;
        this.enabled = false;

        this.group = new THREE.Group();
        this.group.name = 'tcpPathViz';
        sceneManager.scene.add(this.group);

        this.modelGroups = new Map();
        this.previewGroup = new THREE.Group();
        this.previewGroup.name = 'tcpPathPreview';
        this.group.add(this.previewGroup);

        this.matLine = new THREE.LineBasicMaterial({
            color: 0x00c8ff,
            depthTest: true,
            transparent: true,
            opacity: 0.9
        });
        this.matPreview = new THREE.LineBasicMaterial({
            color: 0x88eeff,
            depthTest: true,
            transparent: true,
            opacity: 0.95
        });

        this.group.visible = false;

        this._tmpV0 = new THREE.Vector3();
        this._tmpV1 = new THREE.Vector3();
    }

    setApp(app) {
        this.app = app;
    }

    setEnabled(on) {
        this.enabled = !!on;
        this._syncVisibility();
    }

    clear() {
        this._clearModelLines();
        this._syncVisibility();
    }

    rebuildFromApp() {
        if (!this.app?.loadedModels) return;
        this._clearModelLines();
        for (const model of this.app.loadedModels) {
            if (!model?.rootLink || !model.joints || model.joints.size === 0) continue;
            const saved = model.savedPositions;
            if (!saved?.length) continue;
            const sub = new THREE.Group();
            sub.name = `tcpTraj_${model.uuid}`;
            for (const pos of saved) {
                if (pos.type === 'tcpLine' && pos.a && pos.b) {
                    const g = this._makeLine(model, pos.a, pos.b);
                    if (g) sub.add(g);
                } else if (pos.type === 'tcpCurve' && pos.a && pos.w && pos.b) {
                    const g = this._makeBezier(model, pos.a, pos.w, pos.b);
                    if (g) sub.add(g);
                }
            }
            if (sub.children.length) {
                this.group.add(sub);
                this.modelGroups.set(model.uuid, sub);
            }
        }
        this._rebuildPreview();
        this._syncVisibility();
    }

    _clearModelLines() {
        for (const g of this.modelGroups.values()) {
            this.group.remove(g);
            g.traverse((o) => {
                if (o.geometry) o.geometry.dispose();
            });
        }
        this.modelGroups.clear();
        while (this.previewGroup.children.length) {
            const c = this.previewGroup.children[0];
            this.previewGroup.remove(c);
            if (c.geometry) c.geometry.dispose();
        }
    }

    _baseObject(model) {
        if (!model?.rootLink) return null;
        return model.getLink(model.rootLink)?.threeObject;
    }

    _makeLine(model, ab, bb) {
        const base = this._baseObject(model);
        if (!base) return null;
        const pa = new THREE.Vector3(ab.x, ab.y, ab.z);
        const pb = new THREE.Vector3(bb.x, bb.y, bb.z);
        const geom = new THREE.BufferGeometry();
        const arr = new Float32Array(6);
        geom.setAttribute('position', new THREE.BufferAttribute(arr, 3));
        const line = new THREE.Line(geom, this.matLine);
        line.userData.basePos = [pa, pb];
        line.userData.modelUuid = model.uuid;
        line.raycast = () => {};
        return line;
    }

    _makeBezier(model, a, w, b) {
        const p0 = new THREE.Vector3(a.x, a.y, a.z);
        const p1 = new THREE.Vector3(w.x, w.y, w.z);
        const p2 = new THREE.Vector3(b.x, b.y, b.z);
        const pts = sampleQuadBezier(p0, p1, p2, 28);
        const arr = new Float32Array(pts.length * 3);
        for (let i = 0; i < pts.length; i++) {
            arr[i * 3] = pts[i].x;
            arr[i * 3 + 1] = pts[i].y;
            arr[i * 3 + 2] = pts[i].z;
        }
        const geom = new THREE.BufferGeometry();
        geom.setAttribute('position', new THREE.BufferAttribute(arr, 3));
        const line = new THREE.Line(geom, this.matLine);
        line.userData.baseSamples = pts;
        line.userData.modelUuid = model.uuid;
        line.raycast = () => {};
        return line;
    }

    _readPrefixVec(prefix) {
        const x = parseFloat(document.getElementById(`${prefix}-x`)?.value);
        const y = parseFloat(document.getElementById(`${prefix}-y`)?.value);
        const z = parseFloat(document.getElementById(`${prefix}-z`)?.value);
        return new THREE.Vector3(
            Number.isFinite(x) ? x : 0,
            Number.isFinite(y) ? y : 0,
            Number.isFinite(z) ? z : 0
        );
    }

    _rebuildPreview() {
        const panel = document.getElementById('tcp-path-panel');
        if (!panel || panel.style.display === 'none' || !this.enabled) return;
        const model = this.app?.sceneManager?.currentModel;
        if (!model?.rootLink) return;
        const mode = panel.dataset.tcpMode || 'moveL';
        const a = this._readPrefixVec('tcp-a');
        if (mode === 'moveC') {
            const w = this._readPrefixVec('tcp-w');
            const b = this._readPrefixVec('tcp-b');
            const pts = sampleQuadBezier(a, w, b, 28);
            const arr = new Float32Array(pts.length * 3);
            for (let i = 0; i < pts.length; i++) {
                arr[i * 3] = pts[i].x;
                arr[i * 3 + 1] = pts[i].y;
                arr[i * 3 + 2] = pts[i].z;
            }
            const geom = new THREE.BufferGeometry();
            geom.setAttribute('position', new THREE.BufferAttribute(arr, 3));
            const line = new THREE.Line(geom, this.matPreview);
            line.userData.baseSamples = pts;
            line.userData.modelUuid = model.uuid;
            line.raycast = () => {};
            this.previewGroup.add(line);
        } else {
            const b = this._readPrefixVec('tcp-b');
            const geom = new THREE.BufferGeometry();
            const arr = new Float32Array(6);
            geom.setAttribute('position', new THREE.BufferAttribute(arr, 3));
            const line = new THREE.Line(geom, this.matPreview);
            line.userData.basePos = [a, b];
            line.userData.modelUuid = model.uuid;
            line.raycast = () => {};
            this.previewGroup.add(line);
        }
    }

    refreshWorldPositions() {
        if (!this.enabled) return;
        const models = this.app?.loadedModels;
        if (!models) return;

        const modelByUuid = new Map();
        models.forEach((m) => {
            if (m?.uuid) modelByUuid.set(m.uuid, m);
        });

        models.forEach((model) => {
            const sub = this.modelGroups.get(model.uuid);
            if (!sub) return;
            const base = this._baseObject(model);
            if (!base) return;
            base.updateMatrixWorld(true);
            const matWorld = base.matrixWorld;
            sub.children.forEach((line) => this._updateLineWorld(line, matWorld));
        });

        this.previewGroup.children.forEach((line) => {
            const mid = line.userData.modelUuid;
            const m = modelByUuid.get(mid);
            if (!m) return;
            const base = this._baseObject(m);
            if (!base) return;
            base.updateMatrixWorld(true);
            this._updateLineWorld(line, base.matrixWorld);
        });
    }

    _updateLineWorld(line, baseMatrixWorld) {
        const pos = line.geometry.attributes.position;
        const arr = pos.array;
        if (line.userData.basePos) {
            const [pa, pb] = line.userData.basePos;
            this._tmpV0.copy(pa).applyMatrix4(baseMatrixWorld);
            this._tmpV1.copy(pb).applyMatrix4(baseMatrixWorld);
            arr[0] = this._tmpV0.x;
            arr[1] = this._tmpV0.y;
            arr[2] = this._tmpV0.z;
            arr[3] = this._tmpV1.x;
            arr[4] = this._tmpV1.y;
            arr[5] = this._tmpV1.z;
        } else if (line.userData.baseSamples) {
            const n = line.userData.baseSamples.length;
            for (let i = 0; i < n; i++) {
                const s = line.userData.baseSamples[i];
                this._tmpV0.copy(s).applyMatrix4(baseMatrixWorld);
                arr[i * 3] = this._tmpV0.x;
                arr[i * 3 + 1] = this._tmpV0.y;
                arr[i * 3 + 2] = this._tmpV0.z;
            }
        }
        pos.needsUpdate = true;
    }

    _syncVisibility() {
        const has =
            this.enabled &&
            (this.modelGroups.size > 0 || this.previewGroup.children.length > 0);
        this.group.visible = has;
    }
}
