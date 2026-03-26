import * as THREE from 'three';
import { ModelLoaderFactory } from '../loaders/ModelLoaderFactory.js';

function deepCloneJson(v) {
    return JSON.parse(JSON.stringify(v));
}

export class UndoRedoManager {
    constructor(app) {
        this.app = app;
        this.undoStack = [];
        this.redoStack = [];
        this.maxSteps = 80;
        this._isApplying = false;
    }

    pushSnapshot(reason = '') {
        if (this._isApplying) return;
        const model = this.app.sceneManager?.currentModel;
        if (!model || !model.threeObject) return;

        const savedPositions = deepCloneJson(model.savedPositions || []);
        const tcpPath = deepCloneJson(model.userData?.tcpPath || null);

        const wp = model.threeObject.getWorldPosition(new THREE.Vector3());
        const wq = model.threeObject.getWorldQuaternion(new THREE.Quaternion()).normalize();

        const joints = {};
        if (model.joints) {
            model.joints.forEach((joint, name) => {
                if (joint.type === 'fixed') return;
                joints[name] = joint.currentValue ?? 0;
            });
        }

        this.undoStack.push({
            reason,
            modelUUID: model.uuid,
            savedPositions,
            tcpPath,
            worldPos: { x: wp.x, y: wp.y, z: wp.z },
            worldQuat: { x: wq.x, y: wq.y, z: wq.z, w: wq.w },
            joints
        });

        if (this.undoStack.length > this.maxSteps) this.undoStack.shift();
        this.redoStack = [];
    }

    undo() {
        if (!this.undoStack.length) return;
        this._isApplying = true;

        const cur = this._createCurrentSnapshot();
        if (cur) this.redoStack.push(cur);

        const snap = this.undoStack.pop();
        this._applySnapshot(snap);

        this._isApplying = false;
    }

    redo() {
        if (!this.redoStack.length) return;
        this._isApplying = true;

        const cur = this._createCurrentSnapshot();
        if (cur) this.undoStack.push(cur);

        const snap = this.redoStack.pop();
        this._applySnapshot(snap);

        this._isApplying = false;
    }

    _createCurrentSnapshot() {
        const model = this.app.sceneManager?.currentModel;
        if (!model || !model.threeObject) return null;

        const savedPositions = deepCloneJson(model.savedPositions || []);
        const tcpPath = deepCloneJson(model.userData?.tcpPath || null);

        const wp = model.threeObject.getWorldPosition(new THREE.Vector3());
        const wq = model.threeObject.getWorldQuaternion(new THREE.Quaternion()).normalize();

        const joints = {};
        if (model.joints) {
            model.joints.forEach((joint, name) => {
                if (joint.type === 'fixed') return;
                joints[name] = joint.currentValue ?? 0;
            });
        }

        return {
            reason: '',
            modelUUID: model.uuid,
            savedPositions,
            tcpPath,
            worldPos: { x: wp.x, y: wp.y, z: wp.z },
            worldQuat: { x: wq.x, y: wq.y, z: wq.z, w: wq.w },
            joints
        };
    }

    _applySnapshot(snap) {
        const model = this.app.loadedModels?.find((m) => m.uuid === snap.modelUUID) || this.app.sceneManager?.currentModel;
        if (!model || !model.threeObject) return;

        this.app.playbackController?.stopReplay?.();
        this.app.cartesianPathController?.cancelPendingGoalIk?.();

        const ignoreLimits = !!this.app.sceneManager?.ignoreLimits;
        const cm = this.app.sceneManager?.constraintManager;

        model.savedPositions = deepCloneJson(snap.savedPositions || []);
        if (!model.userData) model.userData = {};
        model.userData.tcpPath = deepCloneJson(snap.tcpPath);

        const obj = model.threeObject;
        const parent = obj.parent;

        const wp = new THREE.Vector3(snap.worldPos.x, snap.worldPos.y, snap.worldPos.z);
        const wq = new THREE.Quaternion(snap.worldQuat.x, snap.worldQuat.y, snap.worldQuat.z, snap.worldQuat.w).normalize();

        if (parent && parent.isObject3D) {
            const lp = wp.clone();
            parent.worldToLocal(lp);
            obj.position.copy(lp);

            const parentWorldQuat = parent.getWorldQuaternion(new THREE.Quaternion());
            const localQuat = parentWorldQuat.clone().invert().multiply(wq);
            obj.quaternion.copy(localQuat);
        } else {
            obj.position.copy(wp);
            obj.quaternion.copy(wq);
        }

        obj.updateMatrixWorld(true);

        if (model.joints && snap.joints) {
            Object.entries(snap.joints).forEach(([name, val]) => {
                if (!model.getJoint?.(name)) return;
                ModelLoaderFactory.setJointAngle(model, name, val, ignoreLimits);
                const j = model.getJoint(name);
                if (j) {
                    j.currentValue = val;
                    cm?.applyConstraints(model, j);
                }
            });
        }

        if (model === this.app.sceneManager.currentModel) {
            model.joints?.forEach((joint, name) => {
                if (joint.type === 'fixed') return;
                const slider = document.querySelector(`input[data-joint="${name}"]`);
                if (slider) {
                    slider.value = joint.currentValue;
                    const control = slider.closest('.joint-control');
                    if (control && control._updateDisplay) control._updateDisplay();
                }
            });
            this.app.jointControlsUI?.syncBasePose?.(model);
        }

        this.app.cartesianPathController?.onActiveModelChanged?.();
        this.app.sceneManager?.tcpPathVisualization?.rebuildFromApp?.();
        this.app.updateFileTreeUI?.(true);
        this.app.sceneManager?.render?.();
    }
}

