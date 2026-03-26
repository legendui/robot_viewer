/**
 * JointControlsUI - Joint control UI module
 * Responsible for creating and managing joint control sliders and input fields
 */
import { ModelLoaderFactory } from '../loaders/ModelLoaderFactory.js';
// import { setupBaseLinkControls } from './BaseLinkControls.js';
import { XMLUpdater } from '../utils/XMLUpdater.js';
import * as THREE from 'three';

export class JointControlsUI {
    constructor(sceneManager) {
        this.sceneManager = sceneManager;
        this.angleUnit = 'rad';
        this.initialJointValues = new Map(); // Save initial joint positions when model loads
        this.initialBaseWorldPos = null;
        this.initialBaseWorldQuat = null;
        this.basePoseInputs = null;
        this.basePoseYawTitle = null;
        this._basePoseSyncing = false;
    }

    /**
     * Setup joint controls
     */
    setupJointControls(model) {
        const container = document.getElementById('joint-controls');
        if (!container) return;

        container.innerHTML = '';

        if (!model || !model.threeObject) {
            const emptyState = document.createElement('div');
            emptyState.className = 'empty-state';
            emptyState.textContent = window.i18n.t('noModel');
            container.appendChild(emptyState);
            return;
        }

        this.createBasePoseControls(container, model);

        if (!model.joints || model.joints.size === 0) {
            const emptyState = document.createElement('div');
            emptyState.className = 'empty-state';
            emptyState.textContent = window.i18n.t('noControllableJoints') || window.i18n.t('noModel');
            container.appendChild(emptyState);
            return;
        }

        let controllableJoints = 0;
        model.joints.forEach((joint) => {
            if (joint.type !== 'fixed') {
                controllableJoints++;
            }
        });

        if (controllableJoints === 0) {
            const emptyState = document.createElement('div');
            emptyState.className = 'empty-state';
            emptyState.textContent = window.i18n.t('noControllableJoints');
            container.appendChild(emptyState);
            return;
        }

        // Save initial joint values only once per model (stable reset baseline)
        if (!model.userData) model.userData = {};
        if (!model.userData.initialJointValues) {
            const init = {};
            model.joints.forEach((joint, name) => {
                if (joint.type !== 'fixed') {
                    const limits = joint.limits || {};
                    const lower = limits.lower !== undefined ? limits.lower : -Math.PI;
                    const upper = limits.upper !== undefined ? limits.upper : Math.PI;
                    init[name] =
                        joint.currentValue !== undefined ? joint.currentValue : (lower + upper) / 2;
                }
            });
            model.userData.initialJointValues = init;
        }

        this.initialJointValues.clear();
        Object.entries(model.userData.initialJointValues).forEach(([name, value]) => {
            this.initialJointValues.set(name, value);
        });

        model.joints.forEach((joint, name) => {
            if (joint.type === 'fixed') return;
            const control = this.createJointControl(joint, model);
            container.appendChild(control);
        });
    }

    createBasePoseControls(container, model) {
        const wrapper = document.createElement('div');
        wrapper.className = 'base-pose-control';
        wrapper.style.marginBottom = '12px';

        const title = document.createElement('div');
        title.className = 'base-pose-title';
        title.textContent = window.i18n?.t ? (window.i18n.t('property') + ' - Base') : 'Property - Base';
        title.style.fontSize = '12px';
        title.style.fontWeight = '600';
        title.style.color = 'var(--text-secondary)';
        title.style.marginBottom = '8px';
        wrapper.appendChild(title);

        const makeRow = () => {
            const row = document.createElement('div');
            row.style.display = 'grid';
            row.style.gridTemplateColumns = 'auto 1fr auto 1fr auto';
            row.style.gap = '8px';
            row.style.alignItems = 'center';
            row.style.marginBottom = '6px';
            return row;
        };

        const makeInput = (key, step) => {
            const input = document.createElement('input');
            input.type = 'number';
            input.step = step;
            input.value = '0';
            input.style.width = '100%';
            input.dataset.baseKey = key;
            return input;
        };

        const angleStep = this.angleUnit === 'deg' ? '0.1' : '0.01';
        const posStep = '0.001';

        const posRow1 = makeRow();
        const xLabel = document.createElement('span'); xLabel.textContent = 'X';
        posRow1.appendChild(xLabel);
        const xInput = makeInput('x', posStep); posRow1.appendChild(xInput);
        const yLabel = document.createElement('span'); yLabel.textContent = 'Y';
        posRow1.appendChild(yLabel);
        const yInput = makeInput('y', posStep); posRow1.appendChild(yInput);
        wrapper.appendChild(posRow1);

        const posRow2 = document.createElement('div');
        posRow2.style.display = 'grid';
        posRow2.style.gridTemplateColumns = 'auto 1fr auto 1fr';
        posRow2.style.gap = '8px';
        posRow2.style.alignItems = 'center';
        posRow2.style.marginBottom = '6px';
        const zLabel = document.createElement('span'); zLabel.textContent = 'Z';
        posRow2.appendChild(zLabel);
        const zInput = makeInput('z', posStep); posRow2.appendChild(zInput);
        wrapper.appendChild(posRow2);

        const yawTitle = document.createElement('div');
        yawTitle.style.fontSize = '11px';
        yawTitle.style.color = 'var(--text-tertiary)';
        yawTitle.style.marginTop = '8px';
        yawTitle.style.marginBottom = '8px';
        yawTitle.textContent = this.angleUnit === 'deg' ? 'Yaw (deg)' : 'Yaw (rad)';
        wrapper.appendChild(yawTitle);
        this.basePoseYawTitle = yawTitle;

        const yawRow = document.createElement('div');
        yawRow.style.display = 'grid';
        yawRow.style.gridTemplateColumns = 'auto 1fr';
        yawRow.style.gap = '8px';
        yawRow.style.alignItems = 'center';
        yawRow.style.marginBottom = '6px';
        const yawLabel = document.createElement('span'); yawLabel.textContent = 'Yaw';
        yawRow.appendChild(yawLabel);
        const yawInput = makeInput('yaw', angleStep);
        yawRow.appendChild(yawInput);
        wrapper.appendChild(yawRow);

        this.basePoseInputs = { x: xInput, y: yInput, z: zInput, yaw: yawInput };

        const onChange = () => {
            if (this._basePoseSyncing) return;
            this.applyBasePoseFromInputs(model);
        };

        Object.values(this.basePoseInputs).forEach(inp => inp.addEventListener('change', onChange));

        container.appendChild(wrapper);
        this.syncBasePose(model);

        // Capture initial base (world) transform for full reset
        try {
            if (model?.threeObject) {
                this.initialBaseWorldPos = model.threeObject.getWorldPosition(new THREE.Vector3()).clone();
                this.initialBaseWorldQuat = model.threeObject
                    .getWorldQuaternion(new THREE.Quaternion())
                    .clone()
                    .normalize();
            }
        } catch (e) {}
    }

    resetBasePose(model) {
        if (!model?.threeObject) return;
        if (!this.initialBaseWorldPos || !this.initialBaseWorldQuat) return;

        const obj = model.threeObject;
        const parent = obj.parent;

        if (parent && parent.isObject3D) {
            const localPos = this.initialBaseWorldPos.clone();
            parent.worldToLocal(localPos);
            obj.position.copy(localPos);

            const parentWorldQuat = parent.getWorldQuaternion(new THREE.Quaternion());
            const localQuat = parentWorldQuat.clone().invert().multiply(this.initialBaseWorldQuat);
            obj.quaternion.copy(localQuat);
        } else {
            obj.position.copy(this.initialBaseWorldPos);
            obj.quaternion.copy(this.initialBaseWorldQuat);
        }

        obj.updateMatrixWorld(true);
        this.syncBasePose(model);
        this.sceneManager?.redraw?.();
        this.sceneManager?.render?.();

        if (this.sceneManager?.onMeasurementUpdate) {
            this.sceneManager.onMeasurementUpdate();
        }
    }

    syncBasePose(model) {
        if (!model?.threeObject || !this.basePoseInputs) return;
        this._basePoseSyncing = true;

        try {
            if (this.basePoseYawTitle) {
                this.basePoseYawTitle.textContent = this.angleUnit === 'deg' ? 'Yaw (deg)' : 'Yaw (rad)';
            }
            const worldPos = model.threeObject.getWorldPosition(new THREE.Vector3());
            const worldQuat = model.threeObject.getWorldQuaternion(new THREE.Quaternion());

            const toDisplayAngle = (rad) => this.angleUnit === 'deg' ? (rad * 180 / Math.PI) : rad;
            const toFixedAngle = () => this.angleUnit === 'deg' ? 2 : 3;

            // Swap displayed Y/Z:
            // - UI "Y" shows world Z
            // - UI "Z" shows world Y
            this.basePoseInputs.x.value = worldPos.x.toFixed(3);
            this.basePoseInputs.y.value = worldPos.z.toFixed(3);
            this.basePoseInputs.z.value = worldPos.y.toFixed(3);

            // Yaw around world up (world Y). Compute from projected forward vector on XZ plane.
            const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(worldQuat);
            let yawRad = Math.atan2(forward.x, forward.z);
            // Keep angle stable at boundaries (avoid -pi -> +pi flicker).
            if (yawRad < -Math.PI) yawRad += Math.PI * 2;
            if (yawRad > Math.PI) yawRad -= Math.PI * 2;

            const d = toFixedAngle();
            this.basePoseInputs.yaw.value = toDisplayAngle(yawRad).toFixed(d);
            const angleStep = this.angleUnit === 'deg' ? '0.1' : '0.01';
            this.basePoseInputs.yaw.step = angleStep;
        } finally {
            this._basePoseSyncing = false;
        }
    }

    applyBasePoseFromInputs(model) {
        if (!model?.threeObject || !this.basePoseInputs) return;
        this._basePoseSyncing = true;

        try {
            const x = parseFloat(this.basePoseInputs.x.value);
            // UI "Y" is world Z, UI "Z" is world Y (swapped)
            const uiY = parseFloat(this.basePoseInputs.y.value);
            const uiZ = parseFloat(this.basePoseInputs.z.value);

            const yawRaw = parseFloat(this.basePoseInputs.yaw.value);

            const toRad = (v) => this.angleUnit === 'deg' ? (v * Math.PI / 180) : v;
            const yaw = toRad(yawRaw);

            const targetWorldPos = new THREE.Vector3(x, uiZ, uiY);
            // Replace only the world-Y yaw component, while preserving the current roll/pitch (tilt).
            const obj = model.threeObject;
            const worldQuatCurrent = obj.getWorldQuaternion(new THREE.Quaternion());

            const worldUp = new THREE.Vector3(0, 1, 0);
            const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(worldQuatCurrent);
            let yawCurrent = Math.atan2(forward.x, forward.z);
            if (yawCurrent < -Math.PI) yawCurrent += Math.PI * 2;
            if (yawCurrent > Math.PI) yawCurrent -= Math.PI * 2;

            const yawQuatCurrent = new THREE.Quaternion().setFromAxisAngle(worldUp, yawCurrent);
            const restQuat = yawQuatCurrent.clone().invert().multiply(worldQuatCurrent);

            const yawQuatTarget = new THREE.Quaternion().setFromAxisAngle(worldUp, yaw);
            const targetWorldQuat = yawQuatTarget.multiply(restQuat);

            const parent = obj.parent || this.sceneManager.scene;

            const localPos = targetWorldPos.clone();
            parent.worldToLocal(localPos);

            const parentWorldQuat = parent.getWorldQuaternion(new THREE.Quaternion());
            const localQuat = parentWorldQuat.clone().invert().multiply(targetWorldQuat);

            obj.position.copy(localPos);
            obj.quaternion.copy(localQuat);
            obj.updateMatrixWorld(true);

            if (this.sceneManager.constraintManager && model.constraints && model.constraints.size > 0) {
                this.sceneManager.constraintManager.applyConstraints(model, null);
            }

            this.sceneManager.updateEnvironment();
            this.sceneManager.redraw();
            this.sceneManager.render();
        } finally {
            this._basePoseSyncing = false;
        }

        this.syncBasePose(model);
    }

    /**
     * Create joint control element
     */
    createJointControl(joint, model) {
        const div = document.createElement('div');
        div.className = 'joint-control';

        // First row: name + value
        const header = document.createElement('div');
        header.className = 'joint-header';

        const name = document.createElement('div');
        name.className = 'joint-name';
        name.textContent = joint.name;
        name.title = joint.name;

        header.appendChild(name);

        // Second row: editable limit labels + slider
        const sliderRow = document.createElement('div');
        sliderRow.className = 'joint-slider-row';

        const limits = joint.limits || {};
        let lower = limits.lower !== undefined ? limits.lower : -Math.PI;
        let upper = limits.upper !== undefined ? limits.upper : Math.PI;

        if (joint.type === 'continuous') {
            lower = -Math.PI;
            upper = Math.PI;
        }

        const slider = document.createElement('input');
        slider.type = 'range';
        slider.className = 'joint-slider';
        slider.setAttribute('data-joint', joint.name);
        slider.min = lower;
        slider.max = upper;

        let initialValue = joint.currentValue !== undefined ? joint.currentValue : (lower + upper) / 2;
        slider.value = initialValue;
        slider.step = (upper - lower) / 1000;

        // Editable lower limit label
        const minLabel = document.createElement('input');
        minLabel.type = 'number';
        minLabel.className = 'joint-limit-min editable-limit';
        minLabel.step = '0.01';
        minLabel.title = window.i18n.t('clickToEditMin');

        // Editable upper limit label
        const maxLabel = document.createElement('input');
        maxLabel.type = 'number';
        maxLabel.className = 'joint-limit-max editable-limit';
        maxLabel.step = '0.01';
        maxLabel.title = window.i18n.t('clickToEditMax');

        // Predefine valueInput and valueUnit (for updateValueInput function)
        const valueInput = document.createElement('input');
        valueInput.type = 'number';
        valueInput.className = 'joint-value-input';
        valueInput.setAttribute('data-joint-input', joint.name);
        valueInput.step = '0.01';

        const valueUnit = document.createElement('span');
        valueUnit.className = 'joint-value-unit';
        valueUnit.textContent = this.angleUnit === 'deg' ? '°' : 'rad';

        const updateLabels = () => {
            const currentMin = parseFloat(slider.min);
            const currentMax = parseFloat(slider.max);

            if (this.angleUnit === 'deg') {
                minLabel.value = (currentMin * 180 / Math.PI).toFixed(1);
                maxLabel.value = (currentMax * 180 / Math.PI).toFixed(1);
            } else {
                minLabel.value = currentMin.toFixed(2);
                maxLabel.value = currentMax.toFixed(2);
            }
        };

        const updateValueInput = () => {
            const value = parseFloat(slider.value);
            valueInput.value = this.angleUnit === 'deg' ?
                (value * 180 / Math.PI).toFixed(1) :
                value.toFixed(2);
        };

        updateLabels();
        updateValueInput();

        // Lower limit edit event
        minLabel.addEventListener('change', () => {
            let inputValue = parseFloat(minLabel.value);
            if (isNaN(inputValue)) {
                updateLabels();
                return;
            }

            let valueInRad = this.angleUnit === 'deg' ?
                inputValue * Math.PI / 180 :
                inputValue;

            const currentMax = parseFloat(slider.max);
            if (valueInRad >= currentMax) {
                updateLabels();
                return;
            }

            slider.min = valueInRad;
            slider.step = (slider.max - slider.min) / 1000;

            // Update limits in model
            if (joint.limits) {
                joint.limits.lower = valueInRad;
            }

            // If current value exceeds new limit, adjust to within limit
            const currentValue = parseFloat(slider.value);
            if (currentValue < valueInRad) {
                slider.value = valueInRad;
                ModelLoaderFactory.setJointAngle(model, joint.name, valueInRad);
                joint.currentValue = valueInRad;
                updateValueInput();
                this.sceneManager.redraw();
                this.sceneManager.render();

                // Trigger measurement update
                if (this.sceneManager.onMeasurementUpdate) {
                    this.sceneManager.onMeasurementUpdate();
                }
            }

            updateLabels();
        });

        // Upper limit edit event
        maxLabel.addEventListener('change', () => {
            let inputValue = parseFloat(maxLabel.value);
            if (isNaN(inputValue)) {
                updateLabels();
                return;
            }

            let valueInRad = this.angleUnit === 'deg' ?
                inputValue * Math.PI / 180 :
                inputValue;

            const currentMin = parseFloat(slider.min);
            if (valueInRad <= currentMin) {
                updateLabels();
                return;
            }

            slider.max = valueInRad;
            slider.step = (slider.max - slider.min) / 1000;

            // Update limits in model
            if (joint.limits) {
                joint.limits.upper = valueInRad;
            }

            // If current value exceeds new limit, adjust to within limit
            const currentValue = parseFloat(slider.value);
            if (currentValue > valueInRad) {
                slider.value = valueInRad;
                ModelLoaderFactory.setJointAngle(model, joint.name, valueInRad);
                joint.currentValue = valueInRad;
                updateValueInput();
                this.sceneManager.redraw();
                this.sceneManager.render();

                // Trigger measurement update
                if (this.sceneManager.onMeasurementUpdate) {
                    this.sceneManager.onMeasurementUpdate();
                }
            }

            updateLabels();
        });

        const sliderContainer = document.createElement('div');
        sliderContainer.className = 'joint-slider-container';
        sliderContainer.appendChild(slider);

        // Value input container (placed after slider)
        const valueInputContainer = document.createElement('div');
        valueInputContainer.className = 'joint-value-input-container';
        valueInputContainer.appendChild(valueInput);
        valueInputContainer.appendChild(valueUnit);

        sliderRow.appendChild(minLabel);
        sliderRow.appendChild(sliderContainer);
        sliderRow.appendChild(maxLabel);
        sliderRow.appendChild(valueInputContainer);

        // Determine model type (URDF only shows effort and velocity)
        const modelType = model.threeObject?.userData?.type || 'urdf';
        const showEffortVelocity = modelType === 'urdf';

        // Effort control (only shown in URDF)
        if (showEffortVelocity) {
            const effortContainer = document.createElement('div');
            effortContainer.className = 'joint-extra-field';

            const effortLabel = document.createElement('label');
            effortLabel.textContent = 'τ:';
            effortLabel.className = 'joint-extra-label';
            effortLabel.title = 'Effort (max force/torque)';

            const effortInput = document.createElement('input');
            effortInput.type = 'number';
            effortInput.className = 'joint-extra-input';
            effortInput.step = '0.1';
            // Read actual value from model, show empty string if not available
            const effortValue = limits.effort !== null && limits.effort !== undefined ? limits.effort : '';
            effortInput.value = effortValue;
            effortInput.placeholder = '-';
            effortInput.title = 'Effort (max force/torque)';

            effortContainer.appendChild(effortLabel);
            effortContainer.appendChild(effortInput);

            // Velocity control
            const velocityContainer = document.createElement('div');
            velocityContainer.className = 'joint-extra-field';

            const velocityLabel = document.createElement('label');
            velocityLabel.textContent = 'v:';
            velocityLabel.className = 'joint-extra-label';
            velocityLabel.title = 'Velocity (max speed)';

            const velocityInput = document.createElement('input');
            velocityInput.type = 'number';
            velocityInput.className = 'joint-extra-input';
            velocityInput.step = '0.1';
            // Read actual value from model, show empty string if not available
            const velocityValue = limits.velocity !== null && limits.velocity !== undefined ? limits.velocity : '';
            velocityInput.value = velocityValue;
            velocityInput.placeholder = '-';
            velocityInput.title = 'Velocity (max speed)';

            velocityContainer.appendChild(velocityLabel);
            velocityContainer.appendChild(velocityInput);

            // Add Effort and Velocity to first row
            header.appendChild(effortContainer);
            header.appendChild(velocityContainer);

            // Effort input event
            effortInput.addEventListener('change', () => {
                let inputValue = parseFloat(effortInput.value);
                if (isNaN(inputValue) || effortInput.value === '') {
                    // If input is empty or invalid, set to null
                    if (!joint.limits) {
                        joint.limits = {
                            lower: lower,
                            upper: upper,
                            effort: null,
                            velocity: limits.velocity
                        };
                    } else {
                        joint.limits.effort = null;
                    }
                    return;
                }

                if (!joint.limits) {
                    joint.limits = {
                        lower: lower,
                        upper: upper,
                        effort: inputValue,
                        velocity: limits.velocity
                    };
                } else {
                    joint.limits.effort = inputValue;
                }
            });

            // Velocity input event
            velocityInput.addEventListener('change', () => {
                let inputValue = parseFloat(velocityInput.value);
                if (isNaN(inputValue) || velocityInput.value === '') {
                    // If input is empty or invalid, set to null
                    if (!joint.limits) {
                        joint.limits = {
                            lower: lower,
                            upper: upper,
                            effort: limits.effort,
                            velocity: null
                        };
                    } else {
                        joint.limits.velocity = null;
                    }
                    return;
                }

                if (!joint.limits) {
                    joint.limits = {
                        lower: lower,
                        upper: upper,
                        effort: limits.effort,
                        velocity: inputValue
                    };
                } else {
                    joint.limits.velocity = inputValue;
                }
            });
        }

        // Slider events
        slider.addEventListener('mousedown', () => {
            this.sceneManager.axesManager.showOnlyJointAxis(joint);
        });

        slider.addEventListener('mouseup', () => {
            this.sceneManager.axesManager.restoreAllJointAxes();
        });

        div.appendChild(header);
        div.appendChild(sliderRow);

        slider.addEventListener('input', () => {
            const value = parseFloat(slider.value);
            ModelLoaderFactory.setJointAngle(model, joint.name, value);
            joint.currentValue = value;
            updateValueInput();

            // Apply parallel mechanism constraints
            if (this.sceneManager.constraintManager) {
                this.sceneManager.constraintManager.applyConstraints(model, joint);
            }

            if (!slider._pendingRender) {
                slider._pendingRender = true;
                requestAnimationFrame(() => {
                    this.sceneManager.redraw();
                    this.sceneManager.render();

                    // Trigger measurement update
                    if (this.sceneManager.onMeasurementUpdate) {
                        this.sceneManager.onMeasurementUpdate();
                    }

                    slider._pendingRender = false;
                });
            }
        });

        // Manual input event
        valueInput.addEventListener('change', () => {
            let inputValue = parseFloat(valueInput.value);
            if (isNaN(inputValue)) {
                updateValueInput();
                return;
            }

            let valueInRad = this.angleUnit === 'deg' ?
                inputValue * Math.PI / 180 :
                inputValue;

            const currentMin = parseFloat(slider.min);
            const currentMax = parseFloat(slider.max);
            valueInRad = Math.max(currentMin, Math.min(currentMax, valueInRad));

            slider.value = valueInRad;
            ModelLoaderFactory.setJointAngle(model, joint.name, valueInRad);
            joint.currentValue = valueInRad;

            // Apply parallel mechanism constraints
            if (this.sceneManager.constraintManager) {
                this.sceneManager.constraintManager.applyConstraints(model, joint);
            }

            updateValueInput();
            this.sceneManager.redraw();
            this.sceneManager.render();

            // Trigger measurement update
            if (this.sceneManager.onMeasurementUpdate) {
                this.sceneManager.onMeasurementUpdate();
            }
        });

        // Save update function
        div._updateDisplay = () => {
            updateValueInput();
            updateLabels();
            valueUnit.textContent = this.angleUnit === 'deg' ? '°' : 'rad';
        };

        return div;
    }

    /**
     * Set angle unit
     */
    setAngleUnit(unit) {
        this.angleUnit = unit;
        const controls = document.querySelectorAll('.joint-control');
        controls.forEach(control => {
            if (control._updateDisplay) {
                control._updateDisplay();
            }
        });
        if (this.basePoseInputs && this.sceneManager?.currentModel) {
            this.syncBasePose(this.sceneManager.currentModel);
        }
    }

    /**
     * Reset all joints to initial positions when model loaded
     */
    resetAllJoints(model) {
        if (!model || !model.joints) return;

        model.joints.forEach((joint, name) => {
            if (joint.type !== 'fixed') {
                // Use saved initial value, if not saved use middle value
                let initialValue = this.initialJointValues.get(name);

                if (initialValue === undefined && model?.userData?.initialJointValues) {
                    const v = model.userData.initialJointValues[name];
                    if (v !== undefined) initialValue = v;
                }

                if (initialValue === undefined) {
                    const limits = joint.limits || {};
                    const lower = limits.lower !== undefined ? limits.lower : -Math.PI;
                    const upper = limits.upper !== undefined ? limits.upper : Math.PI;
                    initialValue = joint.currentValue !== undefined ? joint.currentValue : (lower + upper) / 2;
                }

                // Set joint angle, ignore limit constraints because initial position may exceed current limits
                ModelLoaderFactory.setJointAngle(model, name, initialValue, true);

                joint.currentValue = initialValue;

                const slider = document.querySelector(`input[data-joint="${name}"]`);
                if (slider) {
                    slider.value = initialValue;
                    const control = slider.closest('.joint-control');
                    if (control && control._updateDisplay) {
                        control._updateDisplay();
                    }
                }
            }
        });

        this.sceneManager.render();

        // Trigger measurement update
        if (this.sceneManager.onMeasurementUpdate) {
            this.sceneManager.onMeasurementUpdate();
        }
    }

    /**
     * Update limits for all sliders
     */
    updateAllSliderLimits(model, ignoreLimits) {
        if (!model) return;

        document.querySelectorAll('.joint-slider').forEach(slider => {
            const jointName = slider.getAttribute('data-joint');
            const joint = model.joints.get(jointName);

            if (joint && joint.type !== 'fixed') {
                if (ignoreLimits) {
                    slider.min = -Math.PI * 2;
                    slider.max = Math.PI * 2;
                    slider.step = 0.01;
                } else {
                    const limits = joint.limits || {};
                    const lower = limits.lower !== undefined ? limits.lower : -Math.PI;
                    const upper = limits.upper !== undefined ? limits.upper : Math.PI;

                    if (joint.type === 'continuous') {
                        slider.min = -Math.PI;
                        slider.max = Math.PI;
                    } else {
                        slider.min = lower;
                        slider.max = upper;
                    }
                    slider.step = (slider.max - slider.min) / 1000;
                }

                const control = slider.closest('.joint-control');
                if (control && control._updateDisplay) {
                    control._updateDisplay();
                }
            }
        });
    }
}
