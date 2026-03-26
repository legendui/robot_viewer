import * as THREE from 'three';
import { ModelLoaderFactory } from '../loaders/ModelLoaderFactory.js';
import {
    defaultTcpLinkName,
    getTcpPoseInBase,
    jointChainToLink,
    numericalIkSolve,
    quaternionFromRpyRollPitchYaw
} from '../kinematics/SerialKinematics.js';
import { quadBezierLength } from '../kinematics/TcpCurveMath.js';

function applyQWithConstraints(model, jointNames, q, ignoreLimits, constraintManager) {
    jointNames.forEach((name, i) => {
        ModelLoaderFactory.setJointAngle(model, name, q[i], ignoreLimits);
        const j = model.getJoint(name);
        if (j) j.currentValue = q[i];
        if (constraintManager) constraintManager.applyConstraints(model, j);
    });
    if (model.threeObject) model.threeObject.updateMatrixWorld(true);
}

function snapshotChainQ(model, jointNames) {
    return jointNames.map((n) => model.getJoint(n)?.currentValue ?? 0);
}

function updateSlidersIfActive(sceneManager, model) {
    if (model !== sceneManager.currentModel) return;
    model.joints.forEach((joint, name) => {
        if (joint.type === 'fixed') return;
        const slider = document.querySelector(`input[data-joint="${name}"]`);
        if (slider) {
            slider.value = joint.currentValue;
            const control = slider.closest('.joint-control');
            if (control && control._updateDisplay) control._updateDisplay();
        }
    });
}

export class CartesianPathController {
    constructor(app) {
        this.app = app;
        this._setA = false;
        this._setB = false;
        this._setW = false;
        this._goalBRaf = null;
        this._goalBDirty = false;
        this._editTcpIndex = null;
        this._editTcpModelUuid = null;
        this._ikStatus = { bOk: true, wOk: true, b: null, w: null, noChain: true };
        this._teachPanelInitial = null;
        this._teachResetScope = 'b';
        this._bindUi();
        this._setTcpAInputsReadonly(true);
    }

    clearTcpWaypointEdit() {
        this._editTcpIndex = null;
        this._editTcpModelUuid = null;
    }

    openPanel(mode = 'moveL') {
        const panel = document.getElementById('tcp-path-panel');
        if (!panel) return;
        this.clearTcpWaypointEdit();
        panel.style.display = 'block';
        const model = this.app.sceneManager?.currentModel;
        this._populateTcpLinkSelect();
        if (model?.userData?.tcpPath) {
            this._loadTcpFromModel(model);
        } else {
            this.setTcpMode(mode);
            this._resetInputsToZero();
            this._setA = false;
            this._setB = false;
            this._setW = false;
        }
        if (model) {
            const tl = model.userData?.tcpPath?.tcpLink;
            if (tl && model.links.has(tl)) {
                const sel = document.getElementById('tcp-path-link-select');
                if (sel) sel.value = tl;
            }
        }
        this._syncStartAFromCurrentTcp();
        this._updateDistanceLabel();
        this._refreshViz();
        this._captureTeachPanelInitial();
        this._scheduleGoalBIk();
    }

    setTcpMode(mode) {
        const panel = document.getElementById('tcp-path-panel');
        const l = document.getElementById('tcp-mode-l');
        const c = document.getElementById('tcp-mode-c');
        const wstep = document.getElementById('tcp-path-step-w');
        const m = mode === 'moveC' ? 'moveC' : 'moveL';
        if (panel) panel.dataset.tcpMode = m;
        if (l && c) {
            l.classList.toggle('active', m !== 'moveC');
            c.classList.toggle('active', m === 'moveC');
        }
        if (wstep) wstep.style.display = m === 'moveC' ? 'block' : 'none';
        this._syncTeachResetScopeUi();
    }

    onAngleUnitChanged() {
        const panel = document.getElementById('tcp-path-panel');
        if (panel?.style.display !== 'none') {
            this._syncStartAFromCurrentTcp();
            this._scheduleGoalBIk();
        }
    }

    _syncStartAFromCurrentTcp() {
        const model = this.app.sceneManager?.currentModel;
        if (!model?.threeObject) return;
        const sel = document.getElementById('tcp-path-link-select');
        if (!sel) return;
        const tcpName =
            sel.value && model.links.has(sel.value) ? sel.value : defaultTcpLinkName(model);
        if (!tcpName) return;
        const pose = getTcpPoseInBase(model, tcpName);
        if (!pose) return;
        this._fillPoseInputs('tcp-a', pose);
        this._setA = true;
    }

    _setTcpAInputsReadonly(ro) {
        ['x', 'y', 'z', 'roll', 'pitch', 'yaw'].forEach((s) => {
            const el = document.getElementById(`tcp-a-${s}`);
            if (el) el.readOnly = !!ro;
        });
    }

    onClearPositions() {
        const model = this.app.sceneManager?.currentModel;
        if (model?.userData) delete model.userData.tcpPath;
        this.stop();
        this._setA = false;
        this._setB = false;
        this._setW = false;
        this._resetInputsToZero();
        this._updateDistanceLabel();
        this.app.sceneManager?.tcpPathVisualization?.clear?.();
        this._refreshViz();
        this._teachPanelInitial = null;
    }

    _resetInputsToZero() {
        ['tcp-a', 'tcp-w', 'tcp-b'].forEach((prefix) => {
            ['x', 'y', 'z', 'roll', 'pitch', 'yaw'].forEach((s) => {
                const el = document.getElementById(`${prefix}-${s}`);
                if (el) el.value = '0';
            });
        });
    }

    _saveTcpToModel() {
        const model = this.app.sceneManager?.currentModel;
        if (!model) return;
        if (!model.userData) model.userData = {};
        const sel = document.getElementById('tcp-path-link-select');
        const pb = this.app.playbackController;
        const speedPct = pb?.speedSlider
            ? Math.min(100, Math.max(1, parseInt(pb.speedSlider.value, 10)))
            : 10;
        const panel = document.getElementById('tcp-path-panel');
        const tcpMode = panel?.dataset.tcpMode === 'moveC' ? 'moveC' : 'moveL';
        const base = {
            tcpMode,
            tcpLink: sel?.value || '',
            setA: this._setA,
            setB: this._setB,
            setW: this._setW,
            speed: speedPct,
            a: {
                x: this._readNumber('tcp-a-x', 0),
                y: this._readNumber('tcp-a-y', 0),
                z: this._readNumber('tcp-a-z', 0),
                roll: this._readNumber('tcp-a-roll', 0),
                pitch: this._readNumber('tcp-a-pitch', 0),
                yaw: this._readNumber('tcp-a-yaw', 0)
            },
            b: {
                x: this._readNumber('tcp-b-x', 0),
                y: this._readNumber('tcp-b-y', 0),
                z: this._readNumber('tcp-b-z', 0),
                roll: this._readNumber('tcp-b-roll', 0),
                pitch: this._readNumber('tcp-b-pitch', 0),
                yaw: this._readNumber('tcp-b-yaw', 0)
            }
        };
        if (tcpMode === 'moveC') {
            base.w = {
                x: this._readNumber('tcp-w-x', 0),
                y: this._readNumber('tcp-w-y', 0),
                z: this._readNumber('tcp-w-z', 0),
                roll: this._readNumber('tcp-w-roll', 0),
                pitch: this._readNumber('tcp-w-pitch', 0),
                yaw: this._readNumber('tcp-w-yaw', 0)
            };
        }
        model.userData.tcpPath = base;
    }

    _loadTcpFromModel(model) {
        if (!model?.userData?.tcpPath) {
            this._resetInputsToZero();
            this._setA = false;
            this._setB = false;
            this._setW = false;
            return;
        }
        const t = model.userData.tcpPath;
        this._setA = !!t.setA;
        this._setB = !!t.setB;
        this._setW = !!t.setW;
        if (t.tcpMode === 'moveC') {
            this.setTcpMode('moveC');
        } else {
            this.setTcpMode('moveL');
        }
        const set = (id, val) => {
            const el = document.getElementById(id);
            if (el) el.value = String(val);
        };
        if (t.a) {
            set('tcp-a-x', t.a.x ?? 0);
            set('tcp-a-y', t.a.y ?? 0);
            set('tcp-a-z', t.a.z ?? 0);
            set('tcp-a-roll', t.a.roll ?? 0);
            set('tcp-a-pitch', t.a.pitch ?? 0);
            set('tcp-a-yaw', t.a.yaw ?? 0);
        }
        if (t.w) {
            set('tcp-w-x', t.w.x ?? 0);
            set('tcp-w-y', t.w.y ?? 0);
            set('tcp-w-z', t.w.z ?? 0);
            set('tcp-w-roll', t.w.roll ?? 0);
            set('tcp-w-pitch', t.w.pitch ?? 0);
            set('tcp-w-yaw', t.w.yaw ?? 0);
        }
        if (t.b) {
            set('tcp-b-x', t.b.x ?? 0);
            set('tcp-b-y', t.b.y ?? 0);
            set('tcp-b-z', t.b.z ?? 0);
            set('tcp-b-roll', t.b.roll ?? 0);
            set('tcp-b-pitch', t.b.pitch ?? 0);
            set('tcp-b-yaw', t.b.yaw ?? 0);
        }
        const pb = this.app.playbackController;
        if (pb?.speedSlider && t.speed != null) {
            const s = t.speed;
            let pct = 10;
            if (s >= 1 && s <= 100 && Number.isFinite(s)) pct = Math.round(s);
            else if (s > 0 && s < 1) pct = 100;
            pb.speedSlider.value = String(pct);
            if (pb.speedValue) pb.speedValue.textContent = `${pct}%`;
        }
    }

    _bindUi() {
        const panel = document.getElementById('tcp-path-panel');
        const closeBtn = document.getElementById('tcp-path-close');
        const capB = document.getElementById('tcp-path-capture-b');
        const scopeA = document.getElementById('tcp-teach-reset-scope-a');
        const scopeW = document.getElementById('tcp-teach-reset-scope-w');
        const scopeB = document.getElementById('tcp-teach-reset-scope-b');
        const resetTeachBtn = document.getElementById('tcp-teach-reset-btn');
        const savePathBtn = document.getElementById('tcp-path-save');
        const topTcpBtn = document.getElementById('tcp-path-btn');
        const topTcpCBtn = document.getElementById('tcp-path-c-btn');
        const capW = document.getElementById('tcp-path-capture-w');

        closeBtn?.addEventListener('click', () => {
            if (panel) panel.style.display = 'none';
            this.clearTcpWaypointEdit();
        });
        topTcpBtn?.addEventListener('click', () => this.openPanel('moveL'));
        topTcpCBtn?.addEventListener('click', () => this.openPanel('moveC'));
        capB?.addEventListener('click', () => this._capturePoint('b'));
        capW?.addEventListener('click', () => this._capturePoint('w'));
        savePathBtn?.addEventListener('click', () => this.saveTcpPathToSavedPositions());

        scopeA?.addEventListener('click', () => {
            this._teachResetScope = 'a';
            this._syncTeachResetScopeUi();
        });
        scopeB?.addEventListener('click', () => {
            this._teachResetScope = 'b';
            this._syncTeachResetScopeUi();
        });
        scopeW?.addEventListener('click', () => {
            this._teachResetScope = 'w';
            this._syncTeachResetScopeUi();
        });

        resetTeachBtn?.addEventListener('click', () => {
            if (this._teachResetScope === 'a') this.resetTcpPointA();
            else if (this._teachResetScope === 'b') this.resetTcpPointB();
            else this.resetTcpPointW();
        });

        this._syncTeachResetScopeUi();

        document.getElementById('tcp-mode-l')?.addEventListener('click', () => {
            this.setTcpMode('moveL');
            this._saveTcpToModel();
            this._updateDistanceLabel();
            this._refreshViz();
            this._scheduleGoalBIk();
        });
        document.getElementById('tcp-mode-c')?.addEventListener('click', () => {
            this.setTcpMode('moveC');
            this._saveTcpToModel();
            this._updateDistanceLabel();
            this._refreshViz();
            this._scheduleGoalBIk();
        });

        document.getElementById('tcp-path-link-select')?.addEventListener('change', () => {
            this._syncStartAFromCurrentTcp();
            this._saveTcpToModel();
            this._scheduleGoalBIk();
        });

        const onTcpBAdjust = (t) => {
            if (!(t instanceof HTMLInputElement)) return;
            const id = t.id || '';
            if (!id.startsWith('tcp-b-')) return;
            this._setB = true;
            this._updateDistanceLabel();
            this._refreshViz();
            this._saveTcpToModel();
            this._scheduleGoalBIk();
        };

        panel?.addEventListener('input', (e) => {
            const t = e.target;
            if (!(t instanceof HTMLInputElement)) return;
            const id = t.id || '';
            if (id.startsWith('tcp-a-')) this._setA = true;
            if (id.startsWith('tcp-b-')) this._setB = true;
            if (id.startsWith('tcp-w-')) this._setW = true;
            this._updateDistanceLabel();
            this._refreshViz();
            this._saveTcpToModel();
            if (id.startsWith('tcp-b-') || id.startsWith('tcp-w-')) this._scheduleGoalBIk();
        });

        panel?.addEventListener('change', (e) => {
            const t = e.target;
            if (!(t instanceof HTMLInputElement)) return;
            onTcpBAdjust(t);
            const id = t.id || '';
            if (id.startsWith('tcp-w-')) {
                this._setW = true;
                this._updateDistanceLabel();
                this._refreshViz();
                this._saveTcpToModel();
                this._scheduleGoalBIk();
            }
        });
    }

    _scheduleGoalBIk() {
        this._goalBDirty = true;
        if (this._goalBRaf != null) return;
        const run = () => {
            this._goalBRaf = null;
            if (!this._goalBDirty) return;
            this._goalBDirty = false;
            this._applyGoalBIk();
            if (this._goalBDirty) {
                this._goalBRaf = requestAnimationFrame(run);
            }
        };
        this._goalBRaf = requestAnimationFrame(run);
    }

    cancelPendingGoalIk() {
        this._goalBDirty = false;
        if (this._goalBRaf != null) {
            cancelAnimationFrame(this._goalBRaf);
            this._goalBRaf = null;
        }
    }

    _applyGoalBIk() {
        const model = this.app.sceneManager?.currentModel;
        if (!model?.threeObject) {
            const wrap = document.getElementById('tcp-ik-status-wrap');
            const saveBtn = document.getElementById('tcp-path-save');
            if (wrap) wrap.style.display = 'none';
            if (saveBtn) {
                saveBtn.disabled = true;
                saveBtn.style.opacity = '0.45';
            }
            return;
        }

        const sel = document.getElementById('tcp-path-link-select');
        const tcpName =
            sel?.value && model.links.has(sel.value) ? sel.value : defaultTcpLinkName(model);
        if (!tcpName) return;

        const chain = jointChainToLink(model, tcpName);
        const jointNames = chain.map((j) => j.name);
        const ignoreLimits = !!this.app.sceneManager?.ignoreLimits;
        const cm = this.app.sceneManager?.constraintManager;
        const panel = document.getElementById('tcp-path-panel');
        const isC = panel?.dataset.tcpMode === 'moveC';

        if (chain.length === 0) {
            this._ikStatus = { bOk: true, wOk: true, b: null, w: null, noChain: true };
            this._updateIkStatusBar();
            return;
        }

        const s0 = snapshotChainQ(model, jointNames);
        const poseB = this._readPoseFromInputs('tcp-b');

        const resB = numericalIkSolve(model, tcpName, poseB.position, poseB.quaternion, {
            maxIter: 64,
            tolPos: 0.014,
            tolRot: 0.14,
            ignoreLimits,
            initialQ: [...s0]
        });

        applyQWithConstraints(model, jointNames, s0, ignoreLimits, cm);

        let resW = null;
        if (isC && resB.ok && resB.jointNames && resB.q) {
            applyQWithConstraints(model, resB.jointNames, resB.q, ignoreLimits, cm);
            const sB = snapshotChainQ(model, jointNames);
            const poseW = this._readPoseFromInputs('tcp-w');
            resW = numericalIkSolve(model, tcpName, poseW.position, poseW.quaternion, {
                maxIter: 64,
                tolPos: 0.014,
                tolRot: 0.14,
                ignoreLimits,
                initialQ: [...sB]
            });
            applyQWithConstraints(model, jointNames, sB, ignoreLimits, cm);
        }

        if (resB.ok && resB.jointNames && resB.q) {
            applyQWithConstraints(model, resB.jointNames, resB.q, ignoreLimits, cm);
            this._setB = true;
            updateSlidersIfActive(this.app.sceneManager, model);
        }

        this._ikStatus = {
            bOk: !!resB.ok,
            wOk: isC ? (resW ? !!resW.ok : true) : true,
            b: resB,
            w: resW,
            noChain: false
        };
        this._updateIkStatusBar();
        this._saveTcpToModel();
        this._updateDistanceLabel();
        this._refreshViz();
        this.app.sceneManager?.render?.();
        if (this.app.sceneManager?.onMeasurementUpdate) this.app.sceneManager.onMeasurementUpdate();
    }

    _updateIkStatusBar() {
        const wrap = document.getElementById('tcp-ik-status-wrap');
        const bar = document.getElementById('tcp-ik-status-bar');
        const text = document.getElementById('tcp-ik-status-text');
        const saveBtn = document.getElementById('tcp-path-save');
        if (!wrap || !bar || !text) return;

        const st = this._ikStatus;
        const t = window.i18n?.t?.bind(window.i18n) || ((k) => k);
        const fmtMm = (x) => (typeof x === 'number' && Number.isFinite(x) ? (x * 1000).toFixed(1) : '—');
        const fmtDeg = (x) =>
            typeof x === 'number' && Number.isFinite(x) ? ((x * 180) / Math.PI).toFixed(1) : '—';

        let ok = true;
        let color = '#2e7d32';
        let line = '';

        if (st.noChain) {
            ok = true;
            color = '#546e7a';
            line = t('tcpIkNoChain');
        } else if (!st.bOk) {
            ok = false;
            color = '#c62828';
            line = t('tcpIkUnreachableB');
            if (st.b && (st.b.posErr != null || st.b.rotErr != null)) {
                line += ` · Δ ${fmtMm(st.b.posErr)} mm · ${fmtDeg(st.b.rotErr)}°`;
            }
        } else if (!st.wOk) {
            ok = false;
            color = '#ef6c00';
            line = t('tcpIkUnreachableW');
            if (st.w && (st.w.posErr != null || st.w.rotErr != null)) {
                line += ` · Δ ${fmtMm(st.w.posErr)} mm · ${fmtDeg(st.w.rotErr)}°`;
            }
        } else {
            line = t('tcpIkReachable');
            if (st.b && (st.b.posErr != null || st.b.rotErr != null)) {
                line += ` · B Δ ${fmtMm(st.b.posErr)} mm · ${fmtDeg(st.b.rotErr)}°`;
            }
        }

        wrap.style.display = 'block';
        bar.style.background = color;
        text.style.color = ok && !st.noChain ? 'var(--text-secondary)' : color;
        text.textContent = line;

        if (saveBtn) {
            const canSave = st.noChain || (st.bOk && st.wOk);
            saveBtn.disabled = !canSave;
            saveBtn.style.opacity = canSave ? '1' : '0.45';
            saveBtn.title = canSave ? '' : t('tcpIkSaveBlocked');
        }
    }

    onTcpPathVizToggled(active) {
        const v = this.app.sceneManager?.tcpPathVisualization;
        if (v) v.setEnabled(active);
        this._refreshViz();
        this.app.sceneManager?.render?.();
    }

    onActiveModelChanged() {
        const model = this.app.sceneManager?.currentModel;
        const panel = document.getElementById('tcp-path-panel');
        this._populateTcpLinkSelect();
        if (model) {
            this._loadTcpFromModel(model);
            const tl = model.userData?.tcpPath?.tcpLink;
            if (tl && model.links.has(tl)) {
                const sel = document.getElementById('tcp-path-link-select');
                if (sel) sel.value = tl;
            }
        } else {
            this._resetInputsToZero();
            this._setA = false;
            this._setB = false;
            this._setW = false;
        }
        if (model && panel?.style.display !== 'none') {
            this._syncStartAFromCurrentTcp();
        }
        this._updateDistanceLabel();
        this._refreshViz();
        if (panel?.style.display !== 'none') {
            this._scheduleGoalBIk();
        }
    }

    _populateTcpLinkSelect() {
        const sel = document.getElementById('tcp-path-link-select');
        const model = this.app.sceneManager?.currentModel;
        if (!sel || !model?.links) return;
        const prev = sel.value;
        sel.innerHTML = '';
        const names = [...model.links.keys()].sort();
        for (const n of names) {
            const opt = document.createElement('option');
            opt.value = n;
            opt.textContent = n;
            sel.appendChild(opt);
        }
        const def = defaultTcpLinkName(model);
        const saved = model.userData?.tcpPath?.tcpLink;
        if (saved && names.includes(saved)) sel.value = saved;
        else if (def && names.includes(def)) sel.value = def;
        else if (prev && names.includes(prev)) sel.value = prev;
    }

    _readNumber(id, fallback) {
        const el = document.getElementById(id);
        if (!el) return fallback;
        const v = parseFloat(el.value);
        return Number.isFinite(v) ? v : fallback;
    }

    _unitR() {
        const unitDeg = document.querySelector('#unit-deg.active');
        const toRad = (deg) => (deg * Math.PI) / 180;
        return (v) => (unitDeg ? toRad(v) : v);
    }

    _fillPoseInputs(prefix, pose) {
        const unitDeg = document.querySelector('#unit-deg.active');
        const euler = new THREE.Euler().setFromQuaternion(pose.quaternion, 'XYZ');
        const set = (id, val) => {
            const el = document.getElementById(id);
            if (el) el.value = String(val);
        };
        set(`${prefix}-x`, pose.position.x.toFixed(4));
        set(`${prefix}-y`, pose.position.y.toFixed(4));
        set(`${prefix}-z`, pose.position.z.toFixed(4));
        if (unitDeg) {
            set(`${prefix}-roll`, ((euler.x * 180) / Math.PI).toFixed(3));
            set(`${prefix}-pitch`, ((euler.y * 180) / Math.PI).toFixed(3));
            set(`${prefix}-yaw`, ((euler.z * 180) / Math.PI).toFixed(3));
        } else {
            set(`${prefix}-roll`, euler.x.toFixed(4));
            set(`${prefix}-pitch`, euler.y.toFixed(4));
            set(`${prefix}-yaw`, euler.z.toFixed(4));
        }
    }

    _readPoseFromInputs(prefix) {
        const R = this._unitR();
        const pos = new THREE.Vector3(
            this._readNumber(`${prefix}-x`, 0),
            this._readNumber(`${prefix}-y`, 0),
            this._readNumber(`${prefix}-z`, 0)
        );
        const quat = quaternionFromRpyRollPitchYaw(
            R(this._readNumber(`${prefix}-roll`, 0)),
            R(this._readNumber(`${prefix}-pitch`, 0)),
            R(this._readNumber(`${prefix}-yaw`, 0))
        );
        return { position: pos, quaternion: quat };
    }

    _applyStoredAbToInputs(prefix, ab) {
        if (!ab) return;
        const unitDeg = document.querySelector('#unit-deg.active');
        const set = (id, val) => {
            const el = document.getElementById(id);
            if (el) el.value = String(val);
        };
        set(`${prefix}-x`, Number(ab.x ?? 0).toFixed(4));
        set(`${prefix}-y`, Number(ab.y ?? 0).toFixed(4));
        set(`${prefix}-z`, Number(ab.z ?? 0).toFixed(4));
        const r = ab.roll ?? 0;
        const p = ab.pitch ?? 0;
        const y = ab.yaw ?? 0;
        if (unitDeg) {
            set(`${prefix}-roll`, ((r * 180) / Math.PI).toFixed(3));
            set(`${prefix}-pitch`, ((p * 180) / Math.PI).toFixed(3));
            set(`${prefix}-yaw`, ((y * 180) / Math.PI).toFixed(3));
        } else {
            set(`${prefix}-roll`, r.toFixed(4));
            set(`${prefix}-pitch`, p.toFixed(4));
            set(`${prefix}-yaw`, y.toFixed(4));
        }
    }

    _captureAbFromInputs(prefix) {
        const R = this._unitR();
        return {
            x: this._readNumber(`${prefix}-x`, 0),
            y: this._readNumber(`${prefix}-y`, 0),
            z: this._readNumber(`${prefix}-z`, 0),
            roll: R(this._readNumber(`${prefix}-roll`, 0)),
            pitch: R(this._readNumber(`${prefix}-pitch`, 0)),
            yaw: R(this._readNumber(`${prefix}-yaw`, 0))
        };
    }

    _captureTeachPanelInitial() {
        const panel = document.getElementById('tcp-path-panel');
        if (!panel) return;
        const b = this._captureAbFromInputs('tcp-b');
        const w = this._captureAbFromInputs('tcp-w');
        this._teachPanelInitial = {
            tcpMode: panel?.dataset?.tcpMode === 'moveC' ? 'moveC' : 'moveL',
            setB: !!this._setB,
            setW: !!this._setW,
            b,
            w
        };
    }

    _syncTeachResetScopeUi() {
        const panel = document.getElementById('tcp-path-panel');
        if (!panel) return;
        const scopeA = document.getElementById('tcp-teach-reset-scope-a');
        const scopeB = document.getElementById('tcp-teach-reset-scope-b');
        const scopeW = document.getElementById('tcp-teach-reset-scope-w');
        if (!scopeA || !scopeB || !scopeW) return;

        const mode = panel?.dataset?.tcpMode === 'moveC' ? 'moveC' : 'moveL';
        const canW = mode === 'moveC';
        if (!canW && this._teachResetScope === 'w') this._teachResetScope = 'b';

        scopeA.classList.toggle('active', this._teachResetScope === 'a');
        scopeB.classList.toggle('active', this._teachResetScope === 'b');
        scopeW.classList.toggle('active', this._teachResetScope === 'w' && canW);

        scopeW.disabled = !canW;
        scopeW.style.opacity = canW ? '1' : '0.45';

        const key =
            this._teachResetScope === 'a'
                ? 'resetScopeTeachA'
                : this._teachResetScope === 'b'
                  ? 'resetScopeTeachB'
                  : 'resetScopeTeachW';
        this.app.setResetScopeIndicator?.(key);
    }

    syncTeachPanelAFromCurrentTcp() {
        const panel = document.getElementById('tcp-path-panel');
        if (!panel || panel.style.display === 'none') return;
        this._syncStartAFromCurrentTcp();
        this._updateDistanceLabel();
        this._refreshViz();
        this._saveTcpToModel();
    }

    resetTcpPointA() {
        this.app.undoManager?.pushSnapshot?.('reset tcp A');
        this.app.setResetScopeIndicator?.('resetScopeTeachA');
        this._syncStartAFromCurrentTcp();
        this._updateDistanceLabel();
        this._refreshViz();
        this._saveTcpToModel();
    }

    resetTcpPointB() {
        const init = this._teachPanelInitial;
        if (!init?.b) return;
        this.app.undoManager?.pushSnapshot?.('reset tcp B');
        this.app.setResetScopeIndicator?.('resetScopeTeachB');
        this.cancelPendingGoalIk();
        this._applyStoredAbToInputs('tcp-b', init.b);
        this._setB = !!init.setB;
        this._saveTcpToModel();
        this._updateDistanceLabel();
        this._refreshViz();
        this._scheduleGoalBIk();
    }

    resetTcpPointW() {
        const panel = document.getElementById('tcp-path-panel');
        if (panel?.dataset?.tcpMode !== 'moveC') return;
        const init = this._teachPanelInitial;
        if (!init?.w) return;
        this.app.undoManager?.pushSnapshot?.('reset tcp W');
        this.app.setResetScopeIndicator?.('resetScopeTeachW');
        this.cancelPendingGoalIk();
        this._applyStoredAbToInputs('tcp-w', init.w);
        this._setW = !!init.setW;
        this._saveTcpToModel();
        this._updateDistanceLabel();
        this._refreshViz();
        this._scheduleGoalBIk();
    }

    beginEditTcpWaypoint(model, index) {
        const entry = model?.savedPositions?.[index];
        if (!entry || (entry.type !== 'tcpLine' && entry.type !== 'tcpCurve') || !model.threeObject)
            return;
        this.app.playbackController?.clearJointWaypointEdit?.();
        this._editTcpModelUuid = model.uuid;
        this._editTcpIndex = index;

        const panel = document.getElementById('tcp-path-panel');
        if (!panel) return;
        panel.style.display = 'block';
        this._populateTcpLinkSelect();
        const sel = document.getElementById('tcp-path-link-select');
        if (entry.tcpLink && model.links.has(entry.tcpLink) && sel) {
            sel.value = entry.tcpLink;
        } else {
            const def = defaultTcpLinkName(model);
            if (def && sel && model.links.has(def)) sel.value = def;
        }
        if (entry.type === 'tcpCurve') {
            this.setTcpMode('moveC');
            this._applyStoredAbToInputs('tcp-w', entry.w);
            this._setW = true;
        } else {
            this.setTcpMode('moveL');
            this._setW = false;
        }
        this._syncStartAFromCurrentTcp();
        this._applyStoredAbToInputs('tcp-b', entry.b);
        const pct =
            entry.speed != null
                ? Math.max(1, Math.min(100, entry.speed))
                : entry.playbackSpeed != null
                  ? Math.max(1, Math.min(100, entry.playbackSpeed))
                  : 100;
        const pb = this.app.playbackController;
        if (pb?.speedSlider) pb.speedSlider.value = String(pct);
        if (pb?.speedValue) pb.speedValue.textContent = `${pct}%`;
        this._setA = true;
        this._setB = true;
        this._captureTeachPanelInitial();
        this._saveTcpToModel();
        this._updateDistanceLabel();
        this._refreshViz();
        this._scheduleGoalBIk();
        this.app.sceneManager?.render?.();
    }

    _capturePoint(which) {
        const model = this.app.sceneManager?.currentModel;
        const sel = document.getElementById('tcp-path-link-select');
        if (!model || !sel) return;
        this._populateTcpLinkSelect();
        const tcpName = sel.value || defaultTcpLinkName(model);
        const pose = getTcpPoseInBase(model, tcpName);
        if (!pose) return;
        const prefix = which === 'a' ? 'tcp-a' : which === 'w' ? 'tcp-w' : 'tcp-b';
        this._fillPoseInputs(prefix, pose);
        if (which === 'a') this._setA = true;
        else if (which === 'w') this._setW = true;
        else this._setB = true;
        this._saveTcpToModel();
        this._updateDistanceLabel();
        this._refreshViz();
        this._scheduleGoalBIk();
        if (which === 'b') {
            this._goalBDirty = false;
            if (this._goalBRaf != null) {
                cancelAnimationFrame(this._goalBRaf);
                this._goalBRaf = null;
            }
        }
    }

    _swapPoints() {
        const keys = ['x', 'y', 'z', 'roll', 'pitch', 'yaw'];
        for (const k of keys) {
            const a = document.getElementById(`tcp-a-${k}`);
            const b = document.getElementById(`tcp-b-${k}`);
            if (a && b) {
                const t = a.value;
                a.value = b.value;
                b.value = t;
            }
        }
        const s = this._setA;
        this._setA = this._setB;
        this._setB = s;
        this._saveTcpToModel();
        this._updateDistanceLabel();
        this._refreshViz();
        this._scheduleGoalBIk();
    }

    _updateDistanceLabel() {
        const el = document.getElementById('tcp-path-dist-value');
        if (!el) return;
        const pa = new THREE.Vector3(
            this._readNumber('tcp-a-x', 0),
            this._readNumber('tcp-a-y', 0),
            this._readNumber('tcp-a-z', 0)
        );
        const pb = new THREE.Vector3(
            this._readNumber('tcp-b-x', 0),
            this._readNumber('tcp-b-y', 0),
            this._readNumber('tcp-b-z', 0)
        );
        const panel = document.getElementById('tcp-path-panel');
        if (panel?.dataset.tcpMode === 'moveC') {
            const pw = new THREE.Vector3(
                this._readNumber('tcp-w-x', 0),
                this._readNumber('tcp-w-y', 0),
                this._readNumber('tcp-w-z', 0)
            );
            el.textContent = quadBezierLength(pa, pw, pb).toFixed(3);
        } else {
            el.textContent = pa.distanceTo(pb).toFixed(3);
        }
    }

    _refreshViz() {
        const v = this.app.sceneManager?.tcpPathVisualization;
        const btn = document.getElementById('toggle-tcp-path-viz');
        if (!v) return;
        const wantOn = btn?.classList.contains('active');
        v.setEnabled(!!wantOn);
        if (!wantOn) {
            v.clear();
            return;
        }
        v.rebuildFromApp();
    }

    stop() {}

    saveTcpPathToSavedPositions() {
        const sm = this.app.sceneManager?.currentModel;
        if (!sm?.threeObject) return;
        const model =
            this.app.loadedModels?.find((m) => m.uuid === sm.uuid) ?? sm;

        const sel = document.getElementById('tcp-path-link-select');
        const tcpName =
            sel?.value && model.links.has(sel.value) ? sel.value : defaultTcpLinkName(model);
        if (!tcpName) return;

        this.app.undoManager?.pushSnapshot?.('save tcp waypoint');

        this._syncStartAFromCurrentTcp();

        const chain = jointChainToLink(model, tcpName);
        const poseB = this._readPoseFromInputs('tcp-b');
        const jointNames = chain.map((j) => j.name);
        const ignoreLimits = !!this.app.sceneManager?.ignoreLimits;
        const cm = this.app.sceneManager?.constraintManager;
        const panel = document.getElementById('tcp-path-panel');
        const isC = panel?.dataset.tcpMode === 'moveC';

        const s0 = snapshotChainQ(model, jointNames);

        let resB = { ok: true, jointNames, q: null };
        if (jointNames.length > 0) {
            resB = numericalIkSolve(model, tcpName, poseB.position, poseB.quaternion, {
                maxIter: 80,
                tolPos: 0.01,
                tolRot: 0.1,
                ignoreLimits,
                initialQ: [...s0]
            });
            applyQWithConstraints(model, jointNames, s0, ignoreLimits, cm);
        }

        if (jointNames.length > 0 && !resB.ok) {
            return;
        }

        if (isC && jointNames.length > 0 && resB.jointNames && resB.q) {
            const poseW = this._readPoseFromInputs('tcp-w');
            const resW = numericalIkSolve(model, tcpName, poseW.position, poseW.quaternion, {
                maxIter: 80,
                tolPos: 0.01,
                tolRot: 0.1,
                ignoreLimits,
                initialQ: [...resB.q]
            });
            if (!resW.ok) {
                return;
            }
        }

        const jointsAtB = {};
        if (resB.jointNames && resB.q) {
            resB.jointNames.forEach((name, i) => {
                jointsAtB[name] = resB.q[i];
            });
        } else if (jointNames.length > 0) {
            jointNames.forEach((name) => {
                jointsAtB[name] = model.getJoint(name)?.currentValue ?? 0;
            });
        } else if (model.joints) {
            model.joints.forEach((j, name) => {
                if (['revolute', 'continuous', 'prismatic'].includes(j.type)) {
                    jointsAtB[name] = model.getJoint(name)?.currentValue ?? 0;
                }
            });
        }

        const R = this._unitR();
        const pack = (pfx) => ({
            x: this._readNumber(`${pfx}-x`, 0),
            y: this._readNumber(`${pfx}-y`, 0),
            z: this._readNumber(`${pfx}-z`, 0),
            roll: R(this._readNumber(`${pfx}-roll`, 0)),
            pitch: R(this._readNumber(`${pfx}-pitch`, 0)),
            yaw: R(this._readNumber(`${pfx}-yaw`, 0))
        });

        const pb = this.app.playbackController;
        const speed = pb?.speedSlider
            ? Math.min(100, Math.max(1, parseInt(pb.speedSlider.value, 10)))
            : 10;

        const entry = isC
            ? {
                  type: 'tcpCurve',
                  id: Date.now(),
                  tcpLink: tcpName,
                  speed,
                  a: pack('tcp-a'),
                  w: pack('tcp-w'),
                  b: pack('tcp-b'),
                  jointsAtB
              }
            : {
                  type: 'tcpLine',
                  id: Date.now(),
                  tcpLink: tcpName,
                  speed,
                  a: pack('tcp-a'),
                  b: pack('tcp-b'),
                  jointsAtB
              };

        if (!model.savedPositions) model.savedPositions = [];

        const isUpdate =
            this._editTcpIndex != null &&
            this._editTcpModelUuid === model.uuid &&
            (model.savedPositions[this._editTcpIndex]?.type === 'tcpLine' ||
                model.savedPositions[this._editTcpIndex]?.type === 'tcpCurve');

        if (isUpdate) {
            const old = model.savedPositions[this._editTcpIndex];
            entry.id = old.id != null ? old.id : entry.id;
            model.savedPositions[this._editTcpIndex] = entry;
            this.clearTcpWaypointEdit();
        } else {
            model.savedPositions.push(entry);
        }

        this.app.updateFileTreeUI(true);
    }
}
