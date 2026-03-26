/**
 * FileTreeView - File tree view
 * Responsible for displaying and managing file tree structure
 */

export class FileTreeView {
    constructor() {
        this.availableModels = [];
        this.onFileClick = null;
        this.onLoadedModelClick = null;
    }

    /**
     * Update file tree
     */
    updateFileTree(files, fileMap, preserveState = false, loadedModels = [], activeModelId = null) {
        this.availableModels = files;
        const listContainer = document.getElementById('model-list');
        if (!listContainer) return;

        // Save expanded state
        const expandedPaths = preserveState ? this.saveTreeState() : [];

        listContainer.innerHTML = '';

        if (loadedModels && loadedModels.length > 0) {
            this.buildLoadedModelsSection(listContainer, loadedModels, activeModelId);
            
            // Add a small divider before the files tree
            const divider = document.createElement('div');
            divider.style.height = '1px';
            divider.style.background = 'var(--glass-border)';
            divider.style.margin = '12px 0';
            listContainer.appendChild(divider);
        }

        if (files.length === 0 && (!loadedModels || loadedModels.length === 0)) {
            this.showLoadButton(listContainer);
            return;
        } else if (files.length > 0) {
            // "Workspace Files" section header
            const wsHeader = document.createElement('div');
            wsHeader.style.fontSize = '12px';
            wsHeader.style.fontWeight = '600';
            wsHeader.style.color = 'var(--text-secondary)';
            wsHeader.style.padding = '4px 12px';
            wsHeader.style.marginBottom = '4px';
            wsHeader.textContent = window.i18n?.t('workspaceFiles') || 'Workspace Files';
            listContainer.appendChild(wsHeader);

            this.buildFileTree(listContainer, files, fileMap);
        }

        // Restore expanded state
        if (preserveState && expandedPaths.length > 0) {
            setTimeout(() => this.restoreTreeState(expandedPaths), 0);
        }
    }

    buildLoadedModelsSection(container, loadedModels, activeModelId) {
        const header = document.createElement('div');
        header.style.fontSize = '12px';
        header.style.fontWeight = '600';
        header.style.color = 'var(--text-secondary)';
        header.style.padding = '4px 12px';
        header.style.marginBottom = '4px';
        header.textContent = window.i18n?.t('loadedRobots') || 'Loaded Robots';
        container.appendChild(header);

        loadedModels.forEach(model => {
            const item = document.createElement('div');
            item.className = 'tree-item file-item';
            if (model.uuid === activeModelId) {
                item.classList.add('selected');
            }

            // Robot icon
            const icon = document.createElement('span');
            icon.className = 'tree-icon file-icon';
            icon.textContent = '🤖';

            // Robot name
            const text = document.createElement('span');
            text.className = 'tree-text';
            text.textContent = model.displayName || model.name || 'Robot';

            item.appendChild(icon);
            item.appendChild(text);

            item.addEventListener('click', (e) => {
                e.stopPropagation();
                // Remove active class from all
                container.querySelectorAll('.file-item').forEach(el => el.classList.remove('selected'));
                item.classList.add('selected');
                if (this.onLoadedModelClick) {
                    this.onLoadedModelClick(model);
                }
            });

            container.appendChild(item);

            // Render waypoints sub-tree
            if (model.savedPositions && model.savedPositions.length > 0) {
                const subTree = document.createElement('div');
                subTree.style.paddingLeft = '20px';
                let jointIdx = 0;
                let tcpIdx = 0;

                model.savedPositions.forEach((pos, index) => {
                    const isTcp = pos.type === 'tcpLine' || pos.type === 'tcpCurve';
                    const wpItem = document.createElement('div');
                    wpItem.className = 'tree-item waypoint-row-waypoint';
                    wpItem.style.display = 'flex';
                    wpItem.style.alignItems = 'center';
                    wpItem.style.cursor = 'default';
                    wpItem.style.paddingRight = '4px';
                    wpItem.dataset.waypointIndex = String(index);
                    wpItem.dataset.modelUuid = model.uuid;

                    const dragHandle = document.createElement('span');
                    dragHandle.className = 'waypoint-drag-handle';
                    dragHandle.textContent = '⋮⋮';
                    dragHandle.draggable = true;
                    dragHandle.title = window.i18n?.t('dragWaypoint') || 'Reorder';
                    dragHandle.setAttribute('data-i18n-title', 'dragWaypoint');

                    const wpLeft = document.createElement('div');
                    wpLeft.style.display = 'flex';
                    wpLeft.style.alignItems = 'center';
                    wpLeft.style.flex = '1';
                    wpLeft.style.minWidth = '0';

                    const wpIcon = document.createElement('span');
                    wpIcon.className = 'tree-icon';
                    wpIcon.textContent = isTcp ? '📐' : '📍';

                    const wpText = document.createElement('span');
                    wpText.className = 'tree-text';
                    wpText.style.flex = '1';
                    if (isTcp) {
                        tcpIdx += 1;
                        wpText.textContent =
                            pos.type === 'tcpCurve'
                                ? `${window.i18n?.t('tcpCurveItem') || 'MOVE_C'} ${tcpIdx}`
                                : `${window.i18n?.t('tcpPathItem') || 'MOVE_L'} ${tcpIdx}`;
                    } else {
                        jointIdx += 1;
                        wpText.textContent = `${window.i18n?.t('position') || 'Pos'} ${jointIdx}`;
                    }

                    const wpSpeed = document.createElement('span');
                    wpSpeed.style.fontSize = '10px';
                    wpSpeed.style.color = 'var(--text-secondary)';
                    wpSpeed.style.marginLeft = '6px';
                    wpSpeed.style.flexShrink = '0';
                    if (isTcp) {
                        const sp =
                            pos.speed ??
                            pos.playbackSpeed ??
                            (pos.linearSpeed != null ? 100 : null);
                        wpSpeed.textContent = sp != null ? `${sp}%` : '';
                    } else {
                        wpSpeed.textContent = pos.speed ? `${pos.speed}%` : '100%';
                    }

                    wpLeft.appendChild(wpIcon);
                    wpLeft.appendChild(wpText);
                    wpLeft.appendChild(wpSpeed);

                    const wpEdit = document.createElement('button');
                    wpEdit.type = 'button';
                    wpEdit.className = 'waypoint-edit-btn';
                    wpEdit.textContent = '✎';
                    wpEdit.title = window.i18n?.t('editWaypoint') || 'Edit';
                    wpEdit.setAttribute('data-i18n-title', 'editWaypoint');
                    wpEdit.addEventListener('click', (e) => {
                        e.stopPropagation();
                        if (window.editWaypoint) window.editWaypoint(model.uuid, index);
                    });

                    const wpDel = document.createElement('button');
                    wpDel.className = 'card-action-btn';
                    wpDel.innerHTML = '✕';
                    wpDel.style.color = '#ff6b6b';
                    wpDel.style.background = 'transparent';
                    wpDel.style.border = 'none';
                    wpDel.style.cursor = 'pointer';
                    wpDel.style.display = 'flex';
                    wpDel.style.alignItems = 'center';
                    wpDel.style.justifyContent = 'center';
                    wpDel.style.width = '24px';
                    wpDel.style.height = '24px';
                    wpDel.style.borderRadius = '4px';

                    wpDel.addEventListener('mouseenter', () => {
                        wpDel.style.background = 'rgba(255, 107, 107, 0.1)';
                    });
                    wpDel.addEventListener('mouseleave', () => {
                        wpDel.style.background = 'transparent';
                    });

                    wpDel.addEventListener('click', (e) => {
                        e.stopPropagation();
                        if (window.removeWaypoint) {
                            window.removeWaypoint(model.uuid, index);
                        }
                    });

                    dragHandle.addEventListener('dragstart', (e) => {
                        e.stopPropagation();
                        window.__robotViewerWaypointDrag = true;
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData(
                            'application/x-robot-viewer-waypoint',
                            JSON.stringify({ uuid: model.uuid, index })
                        );
                        wpItem.style.opacity = '0.45';
                    });
                    dragHandle.addEventListener('dragend', () => {
                        window.__robotViewerWaypointDrag = false;
                        wpItem.style.opacity = '1';
                        document.querySelectorAll('.waypoint-drag-over').forEach((el) => {
                            el.classList.remove('waypoint-drag-over');
                        });
                    });

                    wpItem.addEventListener('dragover', (e) => {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                    });
                    wpItem.addEventListener('dragenter', (e) => {
                        e.preventDefault();
                        wpItem.classList.add('waypoint-drag-over');
                    });
                    wpItem.addEventListener('dragleave', (e) => {
                        if (!wpItem.contains(e.relatedTarget)) {
                            wpItem.classList.remove('waypoint-drag-over');
                        }
                    });
                    wpItem.addEventListener('drop', (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        wpItem.classList.remove('waypoint-drag-over');
                        let payload = null;
                        try {
                            payload = JSON.parse(
                                e.dataTransfer.getData('application/x-robot-viewer-waypoint') || '{}'
                            );
                        } catch {
                            payload = null;
                        }
                        if (!payload || payload.uuid !== model.uuid || window.reorderWaypoint == null) {
                            return;
                        }
                        const fromIdx = Number(payload.index);
                        const toIdx = index;
                        if (Number.isFinite(fromIdx) && Number.isFinite(toIdx)) {
                            window.reorderWaypoint(model.uuid, fromIdx, toIdx);
                        }
                    });

                    wpItem.appendChild(dragHandle);
                    wpItem.appendChild(wpLeft);
                    wpItem.appendChild(wpEdit);
                    wpItem.appendChild(wpDel);
                    subTree.appendChild(wpItem);
                });
                
                container.appendChild(subTree);
            }
        });
    }

    /**
     * Show load file/folder button when no files are loaded
     */
    showLoadButton(container) {
        const emptyContainer = document.createElement('div');
        emptyContainer.className = 'file-tree-empty-container';
        emptyContainer.style.cssText = `
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            height: 100%;
            min-height: 200px;
            padding: 20px;
            gap: 12px;
        `;

        const emptyText = document.createElement('div');
        emptyText.className = 'empty-state';
        emptyText.style.cssText = 'margin: 0; padding: 0; text-align: center; line-height: 1.6;';

        // First line: drag and drop hint
        const line1 = document.createElement('div');
        line1.textContent = window.i18n?.t('dropHint') || 'Drag and drop robot model files or folders anywhere';
        line1.setAttribute('data-i18n', 'dropHint');

        // Second line: or click button
        const line2 = document.createElement('div');
        line2.textContent = window.i18n?.t('orClickButton') || 'or click button to load';
        line2.setAttribute('data-i18n', 'orClickButton');
        line2.style.marginTop = '4px';

        emptyText.appendChild(line1);
        emptyText.appendChild(line2);

        // Create button container for two buttons
        const buttonContainer = document.createElement('div');
        buttonContainer.style.cssText = `
            display: flex;
            gap: 8px;
            margin-top: 8px;
        `;

        // Load Files Button
        const loadFilesButton = document.createElement('button');
        loadFilesButton.className = 'control-button load-files-btn';
        const loadFilesSpan = document.createElement('span');
        loadFilesSpan.textContent = window.i18n?.t('loadFiles') || 'Load Files';
        loadFilesSpan.setAttribute('data-i18n', 'loadFiles');
        loadFilesButton.appendChild(loadFilesSpan);
        loadFilesButton.style.cssText = `
            padding: 8px 16px;
            font-size: 13px;
            flex: 1;
        `;
        loadFilesButton.title = '选择单个或多个文件';
        loadFilesButton.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.triggerFileLoad(false);
        });

        // Load Folder Button
        const loadFolderButton = document.createElement('button');
        loadFolderButton.className = 'control-button load-folder-btn';
        const loadFolderSpan = document.createElement('span');
        loadFolderSpan.textContent = window.i18n?.t('loadFolder') || 'Load Folder';
        loadFolderSpan.setAttribute('data-i18n', 'loadFolder');
        loadFolderButton.appendChild(loadFolderSpan);
        loadFolderButton.style.cssText = `
            padding: 8px 16px;
            font-size: 13px;
            flex: 1;
        `;
        loadFolderButton.title = '选择整个文件夹';
        loadFolderButton.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.triggerFileLoad(true);
        });

        buttonContainer.appendChild(loadFilesButton);
        buttonContainer.appendChild(loadFolderButton);

        emptyContainer.appendChild(emptyText);
        emptyContainer.appendChild(buttonContainer);
        container.appendChild(emptyContainer);
    }

    /**
     * Trigger file/folder loading dialog
     */
    triggerFileLoad(isFolder = false) {
        // Create a temporary file input to allow file selection
        const input = document.createElement('input');
        input.type = 'file';
        input.multiple = true;
        input.webkitdirectory = isFolder;
        input.style.display = 'none';

        if (!isFolder) {
            input.setAttribute('accept', '.urdf,.xacro,.xml,.dae,.stl,.obj,.collada,.usd,.usda,.usdc,.usdz');
        }

        input.addEventListener('change', (e) => {
            const files = Array.from(e.target.files);
            if (files && files.length > 0) {
                // Create a drag event and dispatch it
                const dt = new DataTransfer();
                files.forEach(file => dt.items.add(file));

                const dropEvent = new DragEvent('drop', {
                    bubbles: true,
                    cancelable: true,
                    dataTransfer: dt
                });

                document.body.dispatchEvent(dropEvent);
            }
            // Clean up
            document.body.removeChild(input);
        });

        // Add to DOM temporarily and trigger click
        document.body.appendChild(input);
        input.click();
    }

    /**
     * Save file tree state
     */
    saveTreeState() {
        const expandedPaths = [];
        document.querySelectorAll('.tree-item.folder:not(.collapsed)').forEach(folder => {
            const nameSpan = folder.querySelector('.name');
            if (nameSpan) {
                expandedPaths.push(nameSpan.textContent);
            }
        });
        return expandedPaths;
    }

    /**
     * Restore file tree state
     */
    restoreTreeState(expandedPaths) {
        if (!expandedPaths || expandedPaths.length === 0) return;

        document.querySelectorAll('.tree-item.folder').forEach(folder => {
            const nameSpan = folder.querySelector('.name');
            if (nameSpan && expandedPaths.includes(nameSpan.textContent)) {
                folder.classList.remove('collapsed');
            }
        });
    }

    /**
     * Mark current active file
     */
    markActiveFile(file) {
        document.querySelectorAll('.tree-item.selected').forEach(item => {
            item.classList.remove('selected');
        });

        const allTreeItems = document.querySelectorAll('#model-list .tree-item');
        allTreeItems.forEach(item => {
            const nameSpan = item.querySelector('.name');
            if (nameSpan && nameSpan.textContent === file.name) {
                item.classList.add('selected');
                item.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
        });
    }

    /**
     * Expand folder containing file and scroll to file position
     */
    expandAndScrollToFile(file, fileMap) {
        if (!file) return;

        // Find file's full path in fileMap
        let filePath = null;
        fileMap.forEach((f, path) => {
            if (f === file) {
                filePath = path;
            }
        });

        if (!filePath) {
            return;
        }

        // Get all folders in path
        const pathParts = filePath.split('/').filter(p => p);
        const folderPaths = [];

        // Build folder paths for each level
        for (let i = 0; i < pathParts.length - 1; i++) {
            folderPaths.push(pathParts[i]);
        }


        // Expand all parent folders
        const allFolders = document.querySelectorAll('#model-list .tree-item.folder');
        allFolders.forEach(folder => {
            const nameSpan = folder.querySelector('.name');
            if (nameSpan && folderPaths.includes(nameSpan.textContent)) {
                folder.classList.remove('collapsed');
            }
        });

        // Delay scrolling to ensure DOM is updated
        setTimeout(() => {
            const allTreeItems = document.querySelectorAll('#model-list .tree-item');
            let targetItem = null;

            allTreeItems.forEach(item => {
                const nameSpan = item.querySelector('.name');
                if (nameSpan && nameSpan.textContent === file.name) {
                    const parent = item.parentElement;
                    if (parent) {
                        targetItem = item;
                    }
                }
            });

            if (targetItem) {
                targetItem.classList.add('selected');
                targetItem.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
        }, 100);
    }

    /**
     * Check if XML file is a model file (URDF/MJCF)
     */
    isModelXML(fileName) {
        const lowerName = fileName.toLowerCase();
        // Exclude common non-model XML files
        const excludePatterns = ['package', 'launch', 'config', 'scene', 'ros'];
        return !excludePatterns.some(pattern => lowerName.includes(pattern));
    }

    /**
     * Build file tree
     */
    buildFileTree(container, files, fileMap) {
        const fileStructure = {};

        fileMap.forEach((file, path) => {
            const ext = file.name.split('.').pop().toLowerCase();
            // Workspace Files: only show URDF
            const supportedExtensions = ['urdf'];

            if (!supportedExtensions.includes(ext)) return;

            const parts = path.split('/').filter(p => p);
            let current = fileStructure;

            parts.forEach((part, index) => {
                if (index === parts.length - 1) {
                    if (!current.__files) current.__files = [];
                    current.__files.push({
                        name: part,
                        file: file,
                        path: path,
                        ext: ext
                    });
                } else {
                    if (!current[part]) current[part] = {};
                    current = current[part];
                }
            });
        });

        this.renderFileTreeStructure(fileStructure, container);
    }

    /**
     * Render file tree structure
     */
    renderFileTreeStructure(structure, container) {
        const folders = [];
        const files = [];

        Object.keys(structure).forEach(key => {
            if (key === '__files') {
                files.push(...structure[key]);
            } else {
                folders.push(key);
            }
        });

        folders.sort().forEach(folderName => {
            const folder = this.createTreeFolder(folderName);
            const folderChildren = folder.querySelector('.tree-children');
            this.renderFileTreeStructure(structure[folderName], folderChildren);
            container.appendChild(folder);
        });

        if (files.length > 0) {
            this.renderFiles(files, container);
        }
    }

    /**
     * Create folder node
     */
    createTreeFolder(name) {
        const folder = document.createElement('div');
        folder.className = 'tree-item folder collapsed';

        const header = document.createElement('div');
        header.className = 'tree-item-header';

        const leftContent = document.createElement('div');
        leftContent.className = 'tree-item-left';

        const arrow = document.createElement('span');
        arrow.className = 'tree-arrow';

        const icon = document.createElement('span');
        icon.className = 'icon';

        const nameSpan = document.createElement('span');
        nameSpan.className = 'name';
        nameSpan.textContent = name;

        leftContent.appendChild(arrow);
        leftContent.appendChild(icon);
        leftContent.appendChild(nameSpan);
        header.appendChild(leftContent);

        const children = document.createElement('div');
        children.className = 'tree-children';

        folder.appendChild(header);
        folder.appendChild(children);

        header.addEventListener('click', (e) => {
            e.stopPropagation();
            folder.classList.toggle('collapsed');
        });

        return folder;
    }

    /**
     * Render file list
     */
    renderFiles(files, container) {
        files.sort((a, b) => {
            return a.name.localeCompare(b.name);
        });

        files.forEach(fileInfo => {
            const item = this.createTreeItem(fileInfo.name, fileInfo.ext);
            item.addEventListener('click', (e) => {
                e.stopPropagation();
                document.querySelectorAll('.tree-item.selected').forEach(elem => {
                    elem.classList.remove('selected');
                });
                item.classList.add('selected');
            });

            item.addEventListener('dblclick', (e) => {
                e.stopPropagation();
                if (fileInfo.ext === 'urdf') {
                    this.onFileClick?.(fileInfo);
                }
            });

            container.appendChild(item);
        });
    }

    /**
     * Create file node
     */
    createTreeItem(name, ext) {
        const item = document.createElement('div');
        item.className = 'tree-item';

        const header = document.createElement('div');
        header.className = 'tree-item-header';

        const leftContent = document.createElement('div');
        leftContent.className = 'tree-item-left';

        const icon = document.createElement('span');
        icon.className = 'icon';

        const nameSpan = document.createElement('span');
        nameSpan.className = 'name';
        nameSpan.textContent = name;

        leftContent.appendChild(icon);
        leftContent.appendChild(nameSpan);
        header.appendChild(leftContent);

        // Add type label (e.g., URDF, XACRO, STL, etc.)
        if (name && name.includes('.')) {
            const extUpper = name.split('.').pop().toUpperCase();
            const displayExtensions = ['URDF', 'XACRO', 'XML', 'DAE', 'STL', 'OBJ', 'USD', 'USDA', 'USDC', 'USDZ'];
            if (displayExtensions.includes(extUpper)) {
                const badge = document.createElement('span');
                badge.className = 'type-badge';
                badge.textContent = extUpper;
            header.appendChild(badge);
            }
        }

        item.appendChild(header);

        return item;
    }
}

