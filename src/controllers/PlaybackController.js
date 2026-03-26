import * as THREE from 'three';
import { ModelLoaderFactory } from '../loaders/ModelLoaderFactory.js';
import {
    defaultTcpLinkName,
    jointChainToLink,
    numericalIkSolve,
    getTcpPoseInBase,
    quaternionFromRpyRollPitchYaw,
    rotationAngleBetweenQuaternions
} from '../kinematics/SerialKinematics.js';
import { quadBezierLength, quadBezierPoint } from '../kinematics/TcpCurveMath.js';

function poseFromStoredAb(ab) {
    const pos = new THREE.Vector3(ab.x, ab.y, ab.z);
    const quat = quaternionFromRpyRollPitchYaw(ab.roll, ab.pitch, ab.yaw);
    return { position: pos, quaternion: quat };
}

function applyJointInterp(model, fromJ, toJ, progress, sceneManager) {
    if (!model.joints) return;
    model.joints.forEach((joint, name) => {
        if (joint.type === 'fixed') return;
        if (fromJ[name] === undefined || toJ[name] === undefined) return;
        const valA = fromJ[name];
        const valB = toJ[name];
        const interp = valA + (valB - valA) * progress;
        ModelLoaderFactory.setJointAngle(model, name, interp);
        joint.currentValue = interp;
        if (sceneManager.constraintManager) {
            sceneManager.constraintManager.applyConstraints(model, joint);
        }
        if (model === sceneManager.currentModel) {
            const slider = document.querySelector(`input[data-joint="${name}"]`);
            if (slider) {
                slider.value = interp;
                const control = slider.closest('.joint-control');
                if (control && control._updateDisplay) control._updateDisplay();
            }
        }
    });
}

function jointPairDurationMs(model, fromJ, toJ, speedScale) {
    let maxTime = 0;
    if (!model.joints) return 100;
    model.joints.forEach((joint, name) => {
        if (joint.type === 'fixed') return;
        if (fromJ[name] === undefined || toJ[name] === undefined) return;
        const diff = Math.abs(toJ[name] - fromJ[name]);
        let maxVel = 1.0;
        if (joint.limits && joint.limits.velocity) maxVel = joint.limits.velocity;
        if (maxVel <= 0) maxVel = 1.0;
        const timeForJoint = diff / maxVel / speedScale;
        if (timeForJoint > maxTime) maxTime = timeForJoint;
    });
    return Math.max(100, maxTime * 1000);
}

function tcpSpeedPercentFromEntry(entry) {
    if (!entry) return 100;
    if (entry.speed != null) return Math.max(1, Math.min(100, entry.speed));
    if (entry.playbackSpeed != null) return Math.max(1, Math.min(100, entry.playbackSpeed));
    return 100;
}

function tcpSegmentDurationMs(entry) {
    const poseA = poseFromStoredAb(entry.a);
    const poseB = poseFromStoredAb(entry.b);
    const dist = poseA.position.distanceTo(poseB.position);
    const rotA = rotationAngleBetweenQuaternions(poseA.quaternion, poseB.quaternion);
    const speedPct = tcpSpeedPercentFromEntry(entry);
    const speedScale = speedPct / 100;
    const refLinear = 0.08;
    const baseSec = Math.max(dist / refLinear, rotA / 0.05, 0.15);
    const sec = baseSec / Math.max(0.01, speedScale);
    return sec * 1000;
}

function tcpCurveSegmentDurationMs(entry) {
    const poseA = poseFromStoredAb(entry.a);
    const poseW = poseFromStoredAb(entry.w);
    const poseB = poseFromStoredAb(entry.b);
    const dist = quadBezierLength(poseA.position, poseW.position, poseB.position);
    const rotA = rotationAngleBetweenQuaternions(poseA.quaternion, poseB.quaternion);
    const speedPct = tcpSpeedPercentFromEntry(entry);
    const speedScale = speedPct / 100;
    const refLinear = 0.08;
    const baseSec = Math.max(dist / refLinear, rotA / 0.05, 0.15);
    const sec = baseSec / Math.max(0.01, speedScale);
    return sec * 1000;
}

function applyTcpSegmentProgress(model, seg, progress, sceneManager) {
    const entry = seg.entry;
    const fromJ = seg.jointsFrom || {};
    const toJ = entry.jointsAtB || {};
    const p = Math.min(1, Math.max(0, progress));
    const ignoreLimits = !!sceneManager.ignoreLimits;
    const cm = sceneManager.constraintManager;

    if (toJ && Object.keys(toJ).length > 0 && model.joints) {
        let moved = false;
        model.joints.forEach((joint, name) => {
            if (joint.type === 'fixed') return;
            if (toJ[name] === undefined) return;
            const fv =
                fromJ[name] !== undefined ? fromJ[name] : (model.getJoint(name)?.currentValue ?? 0);
            const tv = toJ[name];
            const interp = fv + (tv - fv) * p;
            ModelLoaderFactory.setJointAngle(model, name, interp, ignoreLimits);
            joint.currentValue = interp;
            if (cm) cm.applyConstraints(model, joint);
            moved = true;
            if (model === sceneManager.currentModel) {
                const slider = document.querySelector(`input[data-joint="${name}"]`);
                if (slider) {
                    slider.value = interp;
                    const control = slider.closest('.joint-control');
                    if (control && control._updateDisplay) control._updateDisplay();
                }
            }
        });
        if (moved) {
            if (model.threeObject) model.threeObject.updateMatrixWorld(true);
            return true;
        }
    }

    const tcpName = entry.tcpLink && model.links.has(entry.tcpLink) ? entry.tcpLink : defaultTcpLinkName(model);
    if (!tcpName) return false;
    const chain = jointChainToLink(model, tcpName);
    if (chain.length === 0) return false;

    const poseA = poseFromStoredAb(entry.a);
    const poseB = poseFromStoredAb(entry.b);
    let pos;
    let quat;
    if (entry.type === 'tcpCurve' && entry.w) {
        const poseW = poseFromStoredAb(entry.w);
        pos = quadBezierPoint(poseA.position, poseW.position, poseB.position, p);
        quat = new THREE.Quaternion().copy(poseA.quaternion).slerp(poseB.quaternion, p);
    } else {
        pos = new THREE.Vector3().copy(poseA.position).lerp(poseB.position, p);
        quat = new THREE.Quaternion().copy(poseA.quaternion).slerp(poseB.quaternion, p);
    }

    const jointNames = chain.map((j) => j.name);
    const initialQ = jointNames.map((n) => model.getJoint(n)?.currentValue ?? 0);

    const res = numericalIkSolve(model, tcpName, pos, quat, {
        maxIter: p < 0.02 ? 55 : 40,
        tolPos: 0.008,
        tolRot: 0.08,
        ignoreLimits,
        initialQ
    });
    if (!res.jointNames || !res.q) return false;

    res.jointNames.forEach((name, i) => {
        ModelLoaderFactory.setJointAngle(model, name, res.q[i], ignoreLimits);
        const j = model.getJoint(name);
        if (j) j.currentValue = res.q[i];
        if (cm) cm.applyConstraints(model, j);
    });
    if (model.threeObject) model.threeObject.updateMatrixWorld(true);

    if (model === sceneManager.currentModel) {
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
    return true;
}

function jointDictClose(a, b, tol = 1e-5) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) {
        if (Math.abs((a[k] || 0) - (b[k] || 0)) > tol) return false;
    }
    return true;
}

function buildReplaySegments(saved, startJoints, model) {
    const segs = [];
    if (!saved || saved.length === 0) return segs;
    let prev = { ...startJoints };
    const firstJoint = saved.find((s) => (!s.type || s.type === 'joint') && s.joints);

    for (let i = 0; i < saved.length; i++) {
        const s = saved[i];
        if (s.type === 'tcpLine' || s.type === 'tcpCurve') {
            const jointsFrom = { ...prev };
            let durationMs =
                s.type === 'tcpCurve' ? tcpCurveSegmentDurationMs(s) : tcpSegmentDurationMs(s);
            if (s.jointsAtB && Object.keys(s.jointsAtB).length > 0 && Object.keys(jointsFrom).length > 0) {
                const speedScale = tcpSpeedPercentFromEntry(s) / 100;
                durationMs = Math.max(
                    durationMs,
                    jointPairDurationMs(model, jointsFrom, s.jointsAtB, speedScale)
                );
            }
            segs.push({ kind: 'tcp', entry: s, jointsFrom, durationMs });
            if (s.jointsAtB && Object.keys(s.jointsAtB).length > 0) prev = { ...s.jointsAtB };
            continue;
        }
        const isJoint = !s.type || s.type === 'joint';
        if (isJoint && s.joints) {
            const speedScale = s.speed != null ? Math.max(1, s.speed) / 100 : 1.0;
            if (!jointDictClose(prev, s.joints)) {
                const seg = {
                    kind: 'joint',
                    from: { ...prev },
                    to: { ...s.joints },
                    speedScale,
                    durationMs: jointPairDurationMs(model, prev, s.joints, speedScale)
                };
                segs.push(seg);
            }
            prev = { ...s.joints };
        }
    }

    if (firstJoint && firstJoint.joints && !jointDictClose(prev, firstJoint.joints)) {
        const speedScale = firstJoint.speed != null ? Math.max(1, firstJoint.speed) / 100 : 1.0;
        segs.push({
            kind: 'joint',
            from: { ...prev },
            to: { ...firstJoint.joints },
            speedScale,
            durationMs: jointPairDurationMs(model, prev, firstJoint.joints, speedScale)
        });
    }

    return segs;
}

export class PlaybackController {
    constructor(app, sceneManager, jointControlsUI) {
        this.app = app;
        this.sceneManager = sceneManager;
        this.jointControlsUI = jointControlsUI;
        this.isReplaying = false;
        this.isPaused = false;
        this._pauseStartedAt = null;
        this._pauseResumeText = null;
        this._replaySegStatusEl = null;
        this.loopEnabled = true;
        this.loopBtn = null;
        this.stepBtn = null;
        this._editingWaypoint = null;

        window.removeWaypoint = (modelId, index) => {
            this.removePosition(modelId, index);
        };

        window.editWaypoint = (modelId, index) => {
            this.beginEditWaypoint(modelId, index);
        };

        window.reorderWaypoint = (modelId, fromIdx, toIdx) => {
            this.reorderSavedPositions(modelId, fromIdx, toIdx);
        };

        this.initUI();
    }

    clearJointWaypointEdit() {
        this._editingWaypoint = null;
    }

    reorderSavedPositions(modelId, fromIdx, toIdx) {
        this.app.undoManager?.pushSnapshot?.('reorder');
        const model = this.app.loadedModels.find((m) => m.uuid === modelId);
        if (!model?.savedPositions) return;
        const arr = model.savedPositions;
        const n = arr.length;
        const from = Number(fromIdx);
        const to = Number(toIdx);
        if (from === to || from < 0 || to < 0 || from >= n || to >= n) return;

        const tcpCtrl = this.app.cartesianPathController;
        let tcpEditId = null;
        if (tcpCtrl?._editTcpModelUuid === modelId && tcpCtrl._editTcpIndex != null) {
            const te = arr[tcpCtrl._editTcpIndex];
            if ((te?.type === 'tcpLine' || te?.type === 'tcpCurve') && te.id != null)
                tcpEditId = te.id;
        }
        let jointEditId = null;
        if (this._editingWaypoint?.modelId === modelId) {
            const je = arr[this._editingWaypoint.index];
            if (je && je.type !== 'tcpLine' && je.type !== 'tcpCurve' && je.id != null)
                jointEditId = je.id;
        }

        const [item] = arr.splice(from, 1);
        const insertAt = from < to ? to - 1 : to;
        arr.splice(insertAt, 0, item);
        if (this.isReplaying) this.stopReplay();

        if (tcpEditId != null && tcpCtrl?._editTcpModelUuid === modelId) {
            const ni = arr.findIndex(
                (p) =>
                    p.id === tcpEditId && (p.type === 'tcpLine' || p.type === 'tcpCurve')
            );
            if (ni >= 0) tcpCtrl._editTcpIndex = ni;
            else tcpCtrl.clearTcpWaypointEdit();
        } else if (tcpCtrl?._editTcpModelUuid === modelId && tcpCtrl._editTcpIndex != null) {
            tcpCtrl.clearTcpWaypointEdit();
        }

        if (jointEditId != null && this._editingWaypoint?.modelId === modelId) {
            const ni = arr.findIndex((p) => p.id === jointEditId);
            if (ni >= 0) this._editingWaypoint = { modelId, index: ni };
            else this.clearJointWaypointEdit();
        }

        this.app.updateFileTreeUI(true);
    }

    _applySavedJointEntryToModel(model, entry) {
        if (!entry?.joints || !model?.joints) return;
        const ignoreLimits = !!this.sceneManager.ignoreLimits;
        const cm = this.sceneManager.constraintManager;
        Object.entries(entry.joints).forEach(([name, val]) => {
            if (!model.getJoint(name)) return;
            ModelLoaderFactory.setJointAngle(model, name, val, ignoreLimits);
            const j = model.getJoint(name);
            if (j) j.currentValue = val;
            if (cm && j) cm.applyConstraints(model, j);
        });
        if (model.threeObject) model.threeObject.updateMatrixWorld(true);
        if (model === this.sceneManager.currentModel && model.joints) {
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
    }

    beginEditWaypoint(modelId, index) {
        const model = this.app.loadedModels.find((m) => m.uuid === modelId);
        if (!model?.savedPositions?.[index]) return;
        const entry = model.savedPositions[index];
        this.app.undoManager?.pushSnapshot?.('edit waypoint');
        this.stopReplay();
        this.app.setActiveModel(model);
        this.app.cartesianPathController?.clearTcpWaypointEdit?.();
        if (entry.type === 'tcpLine' || entry.type === 'tcpCurve') {
            this.clearJointWaypointEdit();
            this.app.cartesianPathController?.beginEditTcpWaypoint?.(model, index);
        } else {
            this._applySavedJointEntryToModel(model, entry);
            this._editingWaypoint = { modelId: model.uuid, index };
            this.app.sceneManager?.render?.();
        }
        this.app.updateFileTreeUI(true);
    }

    initUI() {
        this.saveBtn = document.getElementById('save-pos-btn');
        this.replayBtn = document.getElementById('replay-btn');
        this.pauseBtn = document.getElementById('pause-btn');
        this.pauseSpan = this.pauseBtn?.querySelector('span') || null;
        this.loopBtn = document.getElementById('loop-btn');
        this._replaySegStatusEl = document.getElementById('replay-seg-status');
        this.stepBtn = document.getElementById('step-btn');
        this.clearBtn = document.getElementById('clear-pos-btn');
        this.exportBtn = document.getElementById('export-program-btn');
        this.exportXmlBtn = document.getElementById('export-program-xml-btn');
        this.speedSlider = document.getElementById('playback-speed-slider');
        this.speedValue = document.getElementById('playback-speed-value');

        if (this.saveBtn) {
            this.addTrajectoryBtn = document.getElementById('add-trajectory-btn');
            if (this.addTrajectoryBtn) {
                this.addTrajectoryBtn.addEventListener('click', () => this.openFolderUpload());
            }
            this.saveBtn.addEventListener('click', () => this.saveCurrentPosition());
        }
        if (this.replayBtn) {
            this.replayBtn.addEventListener('click', () => this.toggleReplay());
        }
        if (this.pauseBtn) {
            this.pauseBtn.addEventListener('click', () => this.togglePause());
        }
        if (this.loopBtn) {
            this.loopBtn.addEventListener('click', () => {
                this.loopEnabled = !this.loopEnabled;
                this.loopBtn.classList.toggle('active', this.loopEnabled);
            });
            this.loopEnabled = this.loopBtn.classList.contains('active');
        }
        if (this.stepBtn) {
            this.stepBtn.addEventListener('click', () => this.stepOnce());
        }
        if (this.clearBtn) {
            this.clearBtn.addEventListener('click', () => this.clearPositions());
        }
        if (this.exportBtn) {
            this.exportBtn.addEventListener('click', () => this.exportProgramJson());
        }
        if (this.exportXmlBtn) {
            this.exportXmlBtn.addEventListener('click', () => this.exportProgramXml());
        }
        if (this.speedSlider && this.speedValue) {
            this.speedSlider.addEventListener('input', (e) => {
                this.speedValue.textContent = `${e.target.value}%`;
            });
        }

        this._updatePauseButtonUI();
    }

    exportProgramXml() {
        const payload = this._buildNetworkProgramPayload();
        if (!payload || !payload.motions || payload.motions.length === 0) return;

        const escAttr = (s) =>
            String(s ?? '')
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;')
                .replace(/'/g, '&apos;');

        const escText = (s) =>
            String(s ?? '')
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;');

        const xmlHeader = `<?xml version="Turin.Robot.V2.0" encoding="UTF-8"?>`;
        const bodies = payload.motions
            .map((m) => {
                const p = m.MotionStart || {};
                const attrs =
                    ` UseInThread="${escAttr(p.UseInThread ?? 'false')}"` +
                    ` IsGcode="${escAttr(p.IsGcode ?? 'false')}"` +
                    ` MainFileName="${escAttr(p.MainFileName ?? 'test')}"` +
                    ` StartFileName="${escAttr(p.StartFileName ?? '')}"` +
                    ` StartLine="${escAttr(p.StartLine ?? '1')}"` +
                    ` ExeLines="${escAttr(p.ExeLines ?? '0')}"` +
                    ` ExeLoops="${escAttr(p.ExeLoops ?? '0')}"`;
                const data = escText(m.Data ?? '');
                return (
                    `<Cmd Name="MotionStart" CmdCont="0" Status="Send">` +
                    `<Param${attrs}/>` +
                    `<Data>${data}</Data>` +
                    `</Cmd>`
                );
            })
            .join('');

        const xml = `${xmlHeader}<Bodys>${bodies}</Bodys>`;
        const blob = new Blob([xml], { type: 'application/xml;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `turin_motionstart_${Date.now()}.xml`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
    }

    _buildNetworkProgramPayload() {
        const models = this.app?.loadedModels || [];

        const fmt3 = (n) => {
            const x = typeof n === 'number' && Number.isFinite(n) ? n : 0;
            const y = Math.abs(x) < 5e-7 ? 0 : x;
            return y.toFixed(3);
        };

        const toDeg = (rad) => (typeof rad === 'number' && Number.isFinite(rad) ? (rad * 180) / Math.PI : 0);
        const toMm = (m) => (typeof m === 'number' && Number.isFinite(m) ? m * 1000 : 0);

        const clampSpeedPct = (v) => {
            const n = typeof v === 'number' && Number.isFinite(v) ? v : parseFloat(v);
            const x = Number.isFinite(n) ? Math.round(n) : 100;
            return Math.max(1, Math.min(100, x));
        };
        const clampInt = (v, d, min, max) => {
            const n = Number.isFinite(v) ? v : parseInt(v, 10);
            const x = Number.isFinite(n) ? Math.round(n) : d;
            return Math.max(min, Math.min(max, x));
        };
        const pad2 = (n) => String(clampInt(n, 0, 0, 99)).padStart(2, '0');

        const exportOptions = this.app?.networkExportOptions || {};
        const fixedSpeedEnabled = !!exportOptions.fixedSpeedEnabled;
        const fixedSpeedPercent = clampSpeedPct(exportOptions.fixedSpeedPercent ?? 10);
        const tailParamA = clampInt(exportOptions.tailParamA ?? 0, 0, 0, 9999);
        const tailParamB = clampInt(exportOptions.tailParamB ?? 1, 1, 0, 9999);
        const coordNo = clampInt(exportOptions.coordNo ?? 0, 0, 0, 99);
        const toolNo = clampInt(exportOptions.toolNo ?? 1, 1, 0, 99);
        const userNo = clampInt(exportOptions.userNo ?? 0, 0, 0, 99);
        const useInThread = exportOptions.useInThread ? 'true' : 'false';
        const isGcode = exportOptions.isGcode ? 'true' : 'false';
        const startLine = String(clampInt(exportOptions.startLine ?? 1, 1, 1, 999999));
        const exeLines = String(clampInt(exportOptions.exeLines ?? 0, 0, 0, 999999));
        const exeLoops = String(clampInt(exportOptions.exeLoops ?? 0, 0, 0, 999999));

        const getNonFixedJointOrder = (model) => {
            const order = [];
            if (!model?.joints) return order;
            model.joints.forEach((joint, name) => {
                if (joint.type !== 'fixed') order.push(name);
            });
            return order;
        };

        const getAxes1to9 = (model, virt) => {
            const order = getNonFixedJointOrder(model);
            const axes = Array(9).fill(0);
            for (let i = 0; i < 9; i++) {
                const name = order[i];
                if (!name) continue;
                const raw = virt.get(name);
                const v = typeof raw === 'number' && Number.isFinite(raw) ? raw : 0;
                const joint = model.getJoint?.(name);
                if (joint?.type === 'prismatic') axes[i] = toMm(v);
                else axes[i] = toDeg(v);
            }
            return axes;
        };

        const getTcpPoseForVirt = (model, tcpName, virt) => {
            if (!model?.threeObject) return null;

            const order = getNonFixedJointOrder(model);
            const backup = [];
            for (const name of order) backup.push(model.getJoint(name)?.currentValue ?? 0);

            for (let i = 0; i < order.length; i++) {
                const name = order[i];
                const v = virt.get(name);
                const val = typeof v === 'number' && Number.isFinite(v) ? v : 0;
                ModelLoaderFactory.setJointAngle(model, name, val, false);
                const j = model.getJoint(name);
                if (j) j.currentValue = val;
            }
            model.threeObject.updateMatrixWorld(true);

            const pose = getTcpPoseInBase(model, tcpName);

            for (let i = 0; i < order.length; i++) {
                const name = order[i];
                const val = backup[i];
                ModelLoaderFactory.setJointAngle(model, name, val, false);
                const j = model.getJoint(name);
                if (j) j.currentValue = val;
            }
            model.threeObject.updateMatrixWorld(true);
            return pose;
        };

        const buildMoveLine = ({ kind, tool, axes, speedPct, toolTypeComment }) => {
            const toolX = fmt3(tool.x);
            const toolY = fmt3(tool.y);
            const toolZ = fmt3(tool.z);
            const toolRX = fmt3(tool.rx);
            const toolRY = fmt3(tool.ry);
            const toolRZ = fmt3(tool.rz);

            const j7 = fmt3(axes[6]);
            const j8 = fmt3(axes[7]);
            const j9 = fmt3(axes[8]);

            const j1 = fmt3(axes[0]);
            const j2 = fmt3(axes[1]);
            const j3 = fmt3(axes[2]);
            const j4 = fmt3(axes[3]);
            const j5 = fmt3(axes[4]);
            const j6 = fmt3(axes[5]);

            const S = clampSpeedPct(speedPct);
            const cmdName = kind === 'moveL' ? 'MoveL' : 'MoveJ';
            const comment = toolTypeComment;
            const tNo = pad2(toolNo);
            const uNo = pad2(userNo);
            return `${cmdName}(${toolX},${toolY},${toolZ},${toolRX},${toolRY},${toolRZ},${j7},${j8},${j9},${j1},${j2},${j3},${j4},${j5},${j6},${j7},${j8},${j9},${S},${tailParamA},${tailParamB},${coordNo},${tNo},${uNo})##${comment}  S=${S}%  T=${tNo}`;
        };

        const motions = [];

        for (const model of models) {
            const saved = model?.savedPositions;
            if (!model || !saved || saved.length === 0) continue;

            const virt = new Map();
            const order = getNonFixedJointOrder(model);
            for (const name of order) {
                virt.set(name, model.getJoint(name)?.currentValue ?? 0);
            }

            const defaultTcpName = defaultTcpLinkName(model);
            const dataLines = [];

            for (const entry of saved) {
                if (!entry) continue;
                const type = entry.type || 'joint';
                if (type !== 'joint' && type !== 'tcpLine') continue;

                const speedPct = fixedSpeedEnabled
                    ? fixedSpeedPercent
                    : clampSpeedPct(entry.speed ?? entry.playbackSpeed ?? 100);

                if (type === 'joint') {
                    if (entry.joints) {
                        Object.entries(entry.joints).forEach(([jname, val]) => {
                            if (!virt.has(jname)) return;
                            if (typeof val === 'number' && Number.isFinite(val)) virt.set(jname, val);
                        });
                    }

                    const tcpName = defaultTcpName;
                    if (!tcpName) continue;
                    const pose = getTcpPoseForVirt(model, tcpName, virt);
                    if (!pose) continue;

                    const euler = new THREE.Euler().setFromQuaternion(pose.quaternion, 'XYZ');
                    const axes = getAxes1to9(model, virt);
                    const tool = {
                        x: toMm(pose.position.x),
                        y: toMm(pose.position.y),
                        z: toMm(pose.position.z),
                        rx: toDeg(euler.x),
                        ry: toDeg(euler.y),
                        rz: toDeg(euler.z)
                    };

                    dataLines.push(
                        buildMoveLine({
                            kind: 'moveJ',
                            tool,
                            axes,
                            speedPct,
                            toolTypeComment: '关节运动'
                        })
                    );
                } else if (type === 'tcpLine') {
                    if (entry.jointsAtB) {
                        Object.entries(entry.jointsAtB).forEach(([jname, val]) => {
                            if (!virt.has(jname)) return;
                            if (typeof val === 'number' && Number.isFinite(val)) virt.set(jname, val);
                        });
                    }

                    const tcpName = entry.tcpLink && model.links?.has(entry.tcpLink) ? entry.tcpLink : defaultTcpName;
                    if (!tcpName) continue;
                    const axes = getAxes1to9(model, virt);
                    const b = entry.b;
                    if (!b) continue;

                    const tool = {
                        x: toMm(b.x),
                        y: toMm(b.y),
                        z: toMm(b.z),
                        rx: toDeg(b.roll),
                        ry: toDeg(b.pitch),
                        rz: toDeg(b.yaw)
                    };

                    dataLines.push(
                        buildMoveLine({
                            kind: 'moveL',
                            tool,
                            axes,
                            speedPct,
                            toolTypeComment: '直线运动'
                        })
                    );
                }
            }

            if (dataLines.length === 0) continue;

            const mainName = model?.name ? String(model.name).replace(/\s+/g, '_') : `motion_${model.uuid}`;
            motions.push({
                MotionStart: {
                    UseInThread: useInThread,
                    IsGcode: isGcode,
                    MainFileName: mainName,
                    StartFileName: '',
                    StartLine: startLine,
                    ExeLines: exeLines,
                    ExeLoops: exeLoops
                },
                Data: dataLines.join('\n')
            });
        }

        if (motions.length === 0) return null;
        return {
            schemaVersion: 1,
            createdAt: new Date().toISOString(),
            motions
        };
    }

    exportProgramJson() {
        const payload = this._buildNetworkProgramPayload();
        if (!payload || !payload.motions || payload.motions.length === 0) return;

        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `robot_network_program_${Date.now()}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
    }

    _updateStepButtonUI() {
        if (!this.stepBtn) return;
        const can = !!this.isReplaying && this.isPaused;
        this.stepBtn.disabled = !can;
        this.stepBtn.style.opacity = can ? '1' : '0.45';
    }

    _updatePauseButtonUI() {
        if (!this.pauseBtn || !this.pauseSpan) return;
        if (!this.isReplaying) {
            this.pauseSpan.textContent = window.i18n.t('pauseReplay');
            this.pauseBtn.classList.remove('active');
            this.pauseBtn.disabled = true;
            this.pauseBtn.style.opacity = '0.45';
            this.pauseBtn.title = window.i18n?.t?.('pauseReplay') || 'Pause';
            this._updateStepButtonUI();
            return;
        }
        this.pauseBtn.disabled = false;
        this.pauseBtn.style.opacity = '1';
        if (this.isPaused) {
            this.pauseSpan.textContent = window.i18n.t('resumeReplay');
            this.pauseBtn.classList.add('active');
            this.pauseBtn.title = window.i18n?.t?.('resumeReplay') || 'Resume';
        } else {
            this.pauseSpan.textContent = window.i18n.t('pauseReplay');
            this.pauseBtn.classList.remove('active');
            this.pauseBtn.title = window.i18n?.t?.('pauseReplay') || 'Pause';
        }
        this._updateStepButtonUI();
    }

    _setReplaySegStatusText(text) {
        if (!this._replaySegStatusEl) return;
        this._replaySegStatusEl.textContent = text || '';
    }

    _formatSegLabel(seg) {
        if (!seg) return '';
        if (seg.kind === 'joint') return 'MOVE_J';
        if (seg.kind === 'tcp') {
            if (seg.entry?.type === 'tcpCurve') return 'MOVE_C';
            if (seg.entry?.type === 'tcpLine') return 'MOVE_L';
            return 'TCP';
        }
        return '—';
    }

    togglePause() {
        if (!this.isReplaying) return;
        if (this.isPaused) {
            const now = performance.now();
            const delta = now - (this._pauseStartedAt ?? now);
            this.replayState?.forEach((s) => {
                s.segmentStartTime += delta;
            });
            this.isPaused = false;
            this._pauseStartedAt = null;
            this._updatePauseButtonUI();
        } else {
            this.isPaused = true;
            this._pauseStartedAt = performance.now();
            this._updatePauseButtonUI();
        }
    }

    stepOnce() {
        if (!this.isReplaying || !this.isPaused) return;
        if (!this.replayState || this.replayState.length === 0) return;

        const now = performance.now();
        this.replayState.forEach((state) => {
            const segs = state.segments;
            if (!segs || segs.length === 0) return;
            if (!this.loopEnabled && state.done) return;

            const nextIdx = state.segIdx + 1;
            if (this.loopEnabled) {
                state.segIdx = nextIdx % segs.length;
            } else {
                state.segIdx = Math.min(nextIdx, segs.length - 1);
            }
            state.segmentStartTime = now;

            const seg = segs[state.segIdx];
            if (!seg) return;
            const p = 0;
            if (seg.kind === 'tcp') {
                applyTcpSegmentProgress(state.model, seg, p, this.sceneManager);
            } else if (seg.kind === 'joint') {
                applyJointInterp(state.model, seg.from, seg.to, p, this.sceneManager);
            }
        });

        this.sceneManager.render();
        const t = window.i18n?.t?.('replaySegStatus') || 'Current replay segment';
        const s0 = this.replayState?.[0];
        const seg0 = s0?.segments?.[s0.segIdx];
        const motion = this._formatSegLabel(seg0);
        this._setReplaySegStatusText(`${t}: ${motion} 0%`);

        if (this.sceneManager.onMeasurementUpdate) this.sceneManager.onMeasurementUpdate();
    }

    openFolderUpload() {
        const input = document.createElement('input');
        input.type = 'file';
        input.multiple = true;
        input.webkitdirectory = true;
        input.style.display = 'none';

        input.addEventListener('change', (e) => {
            const files = Array.from(e.target.files || []);
            if (files.length > 0) {
                const dt = new DataTransfer();
                files.forEach((file) => dt.items.add(file));

                const dropEvent = new DragEvent('drop', {
                    bubbles: true,
                    cancelable: true,
                    dataTransfer: dt
                });
                document.body.dispatchEvent(dropEvent);
            }
            document.body.removeChild(input);
        });

        document.body.appendChild(input);
        input.click();
    }

    saveCurrentPosition() {
        if (!this.sceneManager.currentModel) return;

        const sm = this.sceneManager.currentModel;
        const model = this.app.loadedModels?.find((m) => m.uuid === sm.uuid) ?? sm;
        this.app.undoManager?.pushSnapshot?.('save waypoint');
        const speed = this.speedSlider ? parseInt(this.speedSlider.value) : 10;

        const position = {
            id: Date.now(),
            type: 'joint',
            joints: {},
            speed: speed
        };

        if (model.joints) {
            model.joints.forEach((joint, name) => {
                if (joint.type !== 'fixed') {
                    position.joints[name] = joint.currentValue || 0;
                }
            });
        }

        if (!model.savedPositions) {
            model.savedPositions = [];
        }

        this.app.cartesianPathController?.clearTcpWaypointEdit?.();

        const ed = this._editingWaypoint;
        if (ed && ed.modelId === model.uuid && ed.index >= 0 && model.savedPositions[ed.index]) {
            const idx = ed.index;
            position.id = model.savedPositions[idx].id != null ? model.savedPositions[idx].id : position.id;
            model.savedPositions[idx] = position;
            this.clearJointWaypointEdit();
        } else {
            model.savedPositions.push(position);
        }

        this.app.updateFileTreeUI(true);
    }

    clearPositions() {
        if (!this.sceneManager.currentModel) return;
        const sm = this.sceneManager.currentModel;
        const model = this.app.loadedModels?.find((m) => m.uuid === sm.uuid) ?? sm;
        this.app.undoManager?.pushSnapshot?.('clear');
        model.savedPositions = [];
        this.stopReplay();
        this.clearJointWaypointEdit();
        this.app.cartesianPathController?.clearTcpWaypointEdit?.();
        this.app.cartesianPathController?.onClearPositions?.();

        this.app.updateFileTreeUI(true);
    }

    removePosition(modelId, index) {
        const model = this.app.loadedModels.find((m) => m.uuid === modelId);
        if (model && model.savedPositions) {
            this.app.undoManager?.pushSnapshot?.('remove');
            const cc = this.app.cartesianPathController;
            if (cc?._editTcpModelUuid === modelId && cc._editTcpIndex === index) {
                cc.clearTcpWaypointEdit();
            } else if (cc?._editTcpModelUuid === modelId && cc._editTcpIndex != null && cc._editTcpIndex > index) {
                cc._editTcpIndex -= 1;
            }
            model.savedPositions.splice(index, 1);
            if (this._editingWaypoint?.modelId === modelId) {
                const ei = this._editingWaypoint.index;
                if (ei === index) this.clearJointWaypointEdit();
                else if (ei > index) this._editingWaypoint = { modelId, index: ei - 1 };
            }
            this.app.updateFileTreeUI(true);
            if (this.isReplaying) {
                this.stopReplay();
            }
        }
    }

    toggleReplay() {
        const hasWaypoints = this.app.loadedModels.some((m) => m.savedPositions && m.savedPositions.length > 0);
        if (!hasWaypoints) return;

        if (this.isReplaying) {
            this.stopReplay();
        } else {
            this.startReplay();
        }
    }

    startReplay() {
        this.app.cartesianPathController?.stop?.();
        this.replayModels = this.app.loadedModels.filter((m) => m.savedPositions && m.savedPositions.length > 0);
        if (this.replayModels.length === 0) return;

        const t0 = performance.now();
        this.replayState = this.replayModels.map((model) => {
            const startPos = { joints: {} };
            const saved = model.savedPositions || [];
            const firstJoint = saved.find((s) => (!s.type || s.type === 'joint') && s.joints);

            if (firstJoint?.joints) {
                startPos.joints = { ...firstJoint.joints };
            } else if (model.joints) {
                model.joints.forEach((joint, name) => {
                    if (joint.type !== 'fixed') {
                        startPos.joints[name] = joint.currentValue || 0;
                    }
                });
            }
            const segments = buildReplaySegments(model.savedPositions || [], startPos.joints, model);
            return {
                model,
                segments,
                segIdx: 0,
                segmentStartTime: t0,
                startPos
            };
        });

        if (this.replayState.every((s) => !s.segments || s.segments.length === 0)) {
            return;
        }

        this.isReplaying = true;
        this.isPaused = false;
        this._pauseStartedAt = null;
        this._setReplaySegStatusText(window.i18n?.t?.('replaySegStatus') + ': —');
        this._updatePauseButtonUI();
        if (this.replayBtn) {
            this.replayBtn.classList.add('active');
            const span = this.replayBtn.querySelector('span');
            if (span) span.textContent = window.i18n.t('stopReplay');
        }

        this.replayStep();
    }

    stopReplay() {
        this.isReplaying = false;
        this.isPaused = false;
        this._pauseStartedAt = null;
        this._setReplaySegStatusText('');
        if (this.replayBtn) {
            this.replayBtn.classList.remove('active');
            const span = this.replayBtn.querySelector('span');
            if (span) span.textContent = window.i18n.t('replay');
        }
        this._updatePauseButtonUI();
    }

    replayStep() {
        if (!this.isReplaying) return;

        const now = performance.now();

        if (this.isPaused) {
            this.sceneManager.render();
            if (this.sceneManager.onMeasurementUpdate) {
                this.sceneManager.onMeasurementUpdate();
            }
            requestAnimationFrame(() => this.replayStep());
            return;
        }

        let currentLabelText = null;
        const currentModel = this.sceneManager?.currentModel || null;

        let allDone = true;

        this.replayState.forEach((state) => {
            const model = state.model;
            const segs = state.segments;
            if (!segs || segs.length === 0) return;
            if (state.done) return;

            let seg = segs[state.segIdx % segs.length];
            let dur = Math.max(1, seg.durationMs || 100);
            let elapsed = now - state.segmentStartTime;

            while (elapsed >= dur && segs.length > 0) {
                elapsed -= dur;
                if (!this.loopEnabled && state.segIdx >= segs.length - 1) {
                    state.segIdx = segs.length - 1;
                    state.done = true;
                    seg = segs[state.segIdx];
                    dur = Math.max(1, seg.durationMs || 100);
                    elapsed = dur;
                    break;
                }
                state.segIdx = (state.segIdx + 1) % segs.length;
                seg = segs[state.segIdx % segs.length];
                dur = Math.max(1, seg.durationMs || 100);
            }
            state.segmentStartTime = now - elapsed;
            const p = Math.min(1, elapsed / dur);

            if (seg.kind === 'tcp') {
                applyTcpSegmentProgress(model, seg, p, this.sceneManager);
            } else if (seg.kind === 'joint') {
                applyJointInterp(model, seg.from, seg.to, p, this.sceneManager);
            }

            if (!currentLabelText && model === currentModel) {
                const motion = this._formatSegLabel(seg);
                const pct = Math.round(p * 100);
                const t = window.i18n?.t?.('replaySegStatus') || 'Current replay segment';
                currentLabelText = `${t}: ${motion} ${pct}%`;
            }

            if (!state.done) allDone = false;
        });

        this.sceneManager.render();

        if (this.sceneManager.onMeasurementUpdate) {
            this.sceneManager.onMeasurementUpdate();
        }

        if (!currentLabelText && this.replayState?.[0]?.model) {
            const motion = '—';
            const t = window.i18n?.t?.('replaySegStatus') || 'Current replay segment';
            this._setReplaySegStatusText(`${t}: ${motion}`);
        } else if (currentLabelText) {
            this._setReplaySegStatusText(currentLabelText);
        }

        if (!this.loopEnabled && allDone) {
            this.stopReplay();
            return;
        }

        requestAnimationFrame(() => this.replayStep());
    }
}
