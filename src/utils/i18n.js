/**
 * 国际化工具 - 支持中文和英文
 */

// 获取版本号（构建时会替换为实际版本号）
const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0';

export const translations = {
    'zh-CN': {
        // 顶部控制栏
        'visual': '视觉',
        'collision': '碰撞',
        'com': '质心',
        'inertia': '惯量',
        'axes': '坐标轴',
        'jointAxes': '关节轴',
        'moveAlongAxis': '沿坐标轴移动',
        'shadow': '阴影',
        'lighting': '光照',
        'showTcpPath': 'TCP 轨迹',
        'visualOptions': '显示选项',
        'files': '文件',
        'joints': '关节',
        'structure': '结构',
        'edit': '编辑',
        'help': '帮助',
        'theme': '主题',
        'language': '语言',
        'playback': '回放',

        // 面板标题
        'projectList': '项目',
        'property': '属性',
        'modelStructure': '结构',
        'loadedRobots': '已加载机器人',
        'workspaceFiles': '工作区文件',

        // 关节控制
        'radian': '弧度',
        'degree': '角度',
        'reset': '重置',
        'resetJoints': '重置关节',
        'resetBaseTransform': '重置 Base',
        'resetScopeJoints': '当前重置：关节',
        'resetScopeBaseTransform': '当前重置：Base',
        'resetScopeTeachA': '当前重置：教点 A',
        'resetScopeTeachB': '当前重置：教点 B',
        'resetScopeTeachW': '当前重置：教点 W',
        'limits': '解除限制',
        'savePos': 'MOVE_J',
        'replay': '回放',
        'stopReplay': '停止回放',
        'pauseReplay': '暂停',
        'resumeReplay': '继续',
        'loopReplay': '循环',
        'replaySegStatus': '当前回放段',
        'stepReplay': '逐段',
        'undo': '撤销',
        'redo': '重做',
        'clearPos': '清空',
        'play': '播放',
        'clearTrajectory': '清理轨迹',
        'tcpResetA': '重置 A',
        'tcpResetB': '重置 B',
        'tcpResetW': '重置 W',
        'noPositionsSaved': '暂无保存的位置',
        'position': '位置',
        'editWaypoint': '编辑',
        'dragWaypoint': '拖动排序',
        'playbackSpeed': '回放速度',
        'tcpPathShort': 'MOVE_L',
        'tcpPathShortC': 'MOVE_C',
        'tcpModeL': 'MOVE_L',
        'tcpModeC': 'MOVE_C',
        'tcpPathTitle': 'TCP 运动（基坐标系）',
        'tcpPathFlow': '① MOVE_L：起点 A=当前 TCP，终点 B→保存。② MOVE_C：A→途经点 W→终点 B（二次贝塞尔）。③ 与 MOVE_J 同列表。',
        'tcpSavePath': '保存',
        'tcpPathItem': 'MOVE_L',
        'tcpCurveItem': 'MOVE_C',
        'tcpPathPointA': '起点 A（当前）',
        'tcpPathPointW': '途经点 W',
        'tcpPathPointB': '终点 B',
        'tcpPathCaptureHere': '抓取当前',
        'tcpPathLink': '末端连杆',
        'tcpRoll': 'Roll',
        'tcpPitch': 'Pitch',
        'tcpYaw': 'Yaw',
        'tcpSpeed': '速度 (m/s)',
        'tcpSpeedUsesPlayback': 'TCP 段速度与顶栏回放滑条（百分比）一致，保存时写入。',
        'tcpIkReachable': '笛卡尔可达',
        'tcpIkUnreachableB': '终点 B 不可达',
        'tcpIkUnreachableW': '途经点 W 不可达',
        'tcpIkNoChain': '无关节链（跳过 IK）',
        'tcpIkSaveBlocked': 'IK 未收敛，无法保存',
        'tcpPathDistance': '直线距',
        'tcpPathSwap': '交换 A/B',
        'tcpPathNote': '起点 A 只读，随当前 TCP 更新。终点 B 可编辑并实时 IK。顶栏「清空」清除列表。',
        'tcpTeachReset': '重置教点',

        'exportProgram': '导出程序',
        'exportProgramXml': '导出 XML',

        // MuJoCo 仿真
        'mujocoReset': '重置',
        'mujocoSimulate': '仿真',
        'mujocoPause': '暂停',

        // 代码编辑器
        'reload': '重新加载',
        'download': '下载',
        'saved': '已保存',
        'unsaved': '未保存',
        'noFileOpen': '未打开文件',

        // 帮助对话框
        'helpTitle': `Robot Viewer v${APP_VERSION}`,
        'about': '关于',
        'aboutContent': 'Robot Viewer 是一个基于 Three.js 的网页端机器人模型 3D 查看器，提供直观的可视化界面，帮助您在浏览器中查看和分析机器人的结构、关节和物理属性，无需安装任何软件。<br><br>格式支持：URDF、Xacro、MJCF、USD（部分支持）<br>机器人类型：串联机器人结构（暂不支持并联机器人）<br><br>由 <strong>范子琦</strong> 开发。',
        'projectHome': '项目主页',
        'email': '邮箱',
        'myGithub': '我的GitHub',
        'operations': '操作指南',
        'leftDrag': '左键拖动',
        'rotateView': '旋转视角',
        'rightDrag': '右键拖动',
        'panView': '平移视角',
        'scroll': '滚轮',
        'zoom': '缩放视图',
        'clickModel': '点击模型',
        'controlJoint': '控制关节（可拖动）',
        'dragFile': '拖拽文件',
        'loadModel': '加载机器人模型',
        'contact': '联系方式',
        'support': '支持',

        // 其他
        'noFolder': '未加载文件夹',
        'noModel': '未加载模型',
        'load': '加载',
        'loadFiles': '加载文件',
        'loadFolder': '加载文件夹',
        'orClickButton': '或点击下面的按钮加载',
        'noControllableJoints': '未找到可控制关节',
        'clickToEditMin': '点击编辑下限',
        'clickToEditMax': '点击编辑上限',
        'dropHint': '拖拽机器人模型文件或文件夹到页面任意位置',
        'dropHintSub': '支持 URDF, Xacro, MJCF 格式<br>支持拖拽文件夹以加载mesh文件',
        'graphHint': '拖动: 移动 | 滚轮: 缩放 | 右键: 隐藏/显示 | Ctrl+左键: 测量',
        'copyright': '© 2025 范子琦 版权所有。',

        // 模型信息
        'type': '类型',
        'links': 'Links',
        'joints': '关节',
        'controllable': '可控',
        'rootLink': '根Link',

        // 悬浮信息
        'linkName': 'Link名称',
        'jointName': '关节',
        'mass': '质量',
        'mergedLinks': '合并的Links',

        // 文件类型
        'model': '模型',
        'mesh': '网格',
        'link': '链接',

        // 单位
        'kg': 'kg',
        'rad': 'rad',
        'deg': 'deg',
        'm': 'm',

        // 状态消息
        'loading': '正在加载',
        'unsupportedFormat': '不支持的文件格式',
        'loadFailed': '加载失败',
        'noSupportedFiles': '未找到支持的文件（URDF, Xacro, MJCF, DAE, STL, OBJ）',
        'loadSuccess': '模型加载成功',
        'cannotLoadMesh': '无法加载 mesh 文件',

        // 编辑器消息
        'unsavedChanges': '您有未保存的更改，确定要关闭吗？',
        'newFile': '新文件.xml',
        'noFileToReload': '没有可重新加载的文件',
        'saveFirst': '请先保存为文件后再加载',
        'reloadingModel': '正在重新加载模型...',
        'modelReloaded': '模型已重新加载（未保存）',
        'reloadFailed': '重新加载失败',
        'downloadFailed': '下载失败',
        'fileDownloaded': '文件已下载',
        'emptyContent': '编辑器内容为空，无法加载',
        'fileType': '文件类型'
    },
    'en-US': {
        // Top control bar
        'visual': 'Visual',
        'collision': 'Collision',
        'com': 'COM',
        'inertia': 'Inertia',
        'axes': 'Axes',
        'jointAxes': 'Joint Axes',
        'moveAlongAxis': 'Move along axis',
        'shadow': 'Shadow',
        'lighting': 'Lighting',
        'showTcpPath': 'TCP paths',
        'visualOptions': 'Display',
        'files': 'Files',
        'joints': 'Joints',
        'structure': 'Structure',
        'edit': 'Edit',
        'help': 'Help',
        'theme': 'Theme',
        'language': 'Language',
        'playback': 'Playback',

        // Panel titles
        'projectList': 'Projects',
        'property': 'Property',
        'modelStructure': 'Structure',
        'loadedRobots': 'Loaded Robots',
        'workspaceFiles': 'Workspace Files',

        // Joint control
        'radian': 'Radian',
        'degree': 'Degree',
        'reset': 'Reset',
        'resetJoints': 'Reset Joints',
        'resetBaseTransform': 'Reset Base',
        'resetScopeJoints': 'Reset scope: Joints',
        'resetScopeBaseTransform': 'Reset scope: Base',
        'resetScopeTeachA': 'Reset scope: Teach A',
        'resetScopeTeachB': 'Reset scope: Teach B',
        'resetScopeTeachW': 'Reset scope: Teach W',
        'limits': 'Limits',
        'savePos': 'MOVE_J',
        'replay': 'Replay',
        'stopReplay': 'Stop',
        'pauseReplay': 'Pause',
        'resumeReplay': 'Resume',
        'loopReplay': 'Loop',
        'replaySegStatus': 'Current replay segment',
        'stepReplay': 'Step',
        'undo': 'Undo',
        'redo': 'Redo',
        'clearPos': 'Clear',
        'play': 'Play',
        'clearTrajectory': 'Clear trajectory',
        'tcpResetA': 'Reset A',
        'tcpResetB': 'Reset B',
        'tcpResetW': 'Reset W',
        'noPositionsSaved': 'No saved positions',
        'position': 'Pos',
        'editWaypoint': 'Edit',
        'dragWaypoint': 'Drag to reorder',
        'playbackSpeed': 'Speed',
        'tcpPathShort': 'MOVE_L',
        'tcpPathShortC': 'MOVE_C',
        'tcpModeL': 'MOVE_L',
        'tcpModeC': 'MOVE_C',
        'tcpPathTitle': 'TCP motion (base frame)',
        'tcpPathFlow': '① MOVE_L: A=current TCP, goal B → Save. ② MOVE_C: A→via W→B (quadratic Bezier). ③ Same list as MOVE_J.',
        'tcpSavePath': 'Save',
        'tcpPathItem': 'MOVE_L',
        'tcpCurveItem': 'MOVE_C',
        'tcpPathPointA': 'Start A (current)',
        'tcpPathPointW': 'Via W',
        'tcpPathPointB': 'Goal B',
        'tcpPathCaptureHere': 'Capture',
        'tcpPathLink': 'TCP link',
        'tcpRoll': 'Roll',
        'tcpPitch': 'Pitch',
        'tcpYaw': 'Yaw',
        'tcpSpeed': 'Speed (m/s)',
        'tcpSpeedUsesPlayback': 'TCP segment speed matches the top playback slider (%); saved with the waypoint.',
        'tcpIkReachable': 'Cartesian reachable',
        'tcpIkUnreachableB': 'Goal B unreachable',
        'tcpIkUnreachableW': 'Via point W unreachable',
        'tcpIkNoChain': 'No joint chain (IK skipped)',
        'tcpIkSaveBlocked': 'IK not converged — cannot save',
        'tcpPathDistance': 'Span',
        'tcpPathSwap': 'Swap A/B',
        'tcpPathNote': 'Start A is read-only (current TCP). Goal B is editable with live IK. Clear removes the list.',
        'tcpTeachReset': 'Reset Teach',

        'exportProgram': 'Export program',
        'exportProgramXml': 'Export XML',

        // MuJoCo simulation
        'mujocoReset': 'Reset',
        'mujocoSimulate': 'Simulate',
        'mujocoPause': 'Pause',

        'unsaved': 'Unsaved',
        'noFileOpen': 'No File Open',

        // Help dialog
        'helpTitle': `Robot Viewer v${APP_VERSION}`,
        'about': 'About',
        'aboutContent': 'Robot Viewer is a web-based 3D viewer for robot models and scenes. Built on top of Three.js, it provides an intuitive interface for visualizing, editing, and simulating robots directly in the browser without any installation required. This tool helps you visualize and analyze robot structures, joints, and physical properties.<br><br>Format Support: URDF, Xacro, MJCF, USD (partial support)<br>Robot Types: Serial robot structures (parallel robots not currently supported)<br><br>Developed by <strong>Ziqi Fan</strong>.',
        'projectHome': 'Project Home',
        'email': 'Email',
        'myGithub': 'My GitHub',
        'operations': 'Operations',
        'leftDrag': 'Left Drag',
        'rotateView': 'Rotate View',
        'rightDrag': 'Right Drag',
        'panView': 'Pan View',
        'scroll': 'Scroll',
        'zoom': 'Zoom',
        'clickModel': 'Click Model',
        'controlJoint': 'Control Joint (Draggable)',
        'dragFile': 'Drag File',
        'loadModel': 'Load Robot Model',
        'contact': 'Contact',
        'support': 'Support',

        // Others
        'noFolder': 'No Folder Loaded',
        'noModel': 'No Model Loaded',
        'load': 'Load',
        'loadFiles': 'Load Files',
        'loadFolder': 'Load Folder',
        'orClickButton': 'or click the button below to load',
        'noControllableJoints': 'No Controllable Joints Found',
        'clickToEditMin': 'Click to edit minimum',
        'clickToEditMax': 'Click to edit maximum',
        'dropHint': 'Drag and drop robot model files or folders anywhere',
        'dropHintSub': 'Supports URDF, Xacro, MJCF formats<br>Supports folder dragging to load mesh files',
        'graphHint': 'Drag: Move | Scroll: Zoom | Right-click: Hide/Show | Ctrl+Click: Measure',
        'copyright': '© 2025 Ziqi Fan. All rights reserved.',

        // Model info
        'type': 'Type',
        'links': 'Links',
        'joints': 'Joints',
        'controllable': 'Controllable',
        'rootLink': 'Root Link',

        // Hover info
        'linkName': 'Link Name',
        'jointName': 'Joint',
        'mass': 'Mass',
        'mergedLinks': 'Merged Links',

        // File types
        'model': 'Model',
        'mesh': 'Mesh',
        'link': 'Link',

        // Units
        'kg': 'kg',
        'rad': 'rad',
        'deg': 'deg',
        'm': 'm',

        // Status messages
        'loading': 'Loading',
        'unsupportedFormat': 'Unsupported file format',
        'loadFailed': 'Load failed',
        'noSupportedFiles': 'No supported files found (URDF, Xacro, MJCF, DAE, STL, OBJ)',
        'loadSuccess': 'Model loaded successfully',
        'cannotLoadMesh': 'Cannot load mesh file',

        'fileType': 'File Type'
    }
};

class I18n {
    constructor() {
        // 检测浏览器语言
        const browserLang = this.detectBrowserLanguage();
        // 从localStorage读取语言设置，如果没有则使用浏览器语言
        this.currentLang = localStorage.getItem('language') || browserLang;
    }

    /**
     * 检测浏览器语言
     */
    detectBrowserLanguage() {
        const lang = navigator.language || navigator.userLanguage;
        // 如果浏览器语言是中文（包括zh, zh-CN, zh-TW等），返回zh-CN
        if (lang.toLowerCase().startsWith('zh')) {
            return 'zh-CN';
        }
        // 否则默认返回英文
        return 'en-US';
    }

    /**
     * 获取翻译文本
     */
    t(key) {
        const lang = translations[this.currentLang] || translations['zh-CN'];
        return lang[key] || key;
    }

    /**
     * 切换语言
     */
    setLanguage(lang) {
        if (translations[lang]) {
            this.currentLang = lang;
            localStorage.setItem('language', lang);
            this.updatePageLanguage();
        }
    }

    /**
     * 获取当前语言
     */
    getCurrentLanguage() {
        return this.currentLang;
    }

    /**
     * 更新页面上所有带有data-i18n属性的元素
     */
    updatePageLanguage() {
        // 更新所有带有data-i18n属性的元素
        document.querySelectorAll('[data-i18n]').forEach(element => {
            const key = element.getAttribute('data-i18n');
            const text = this.t(key);

            // 如果是input或textarea，更新placeholder
            if (element.tagName === 'INPUT' || element.tagName === 'TEXTAREA') {
                element.placeholder = text;
            } else {
                // 如果包含HTML标签（如<br>），使用innerHTML
                if (text.includes('<br>') || text.includes('<strong>')) {
                    element.innerHTML = text;
                } else {
                    element.textContent = text;
                }
            }
        });

        // 更新HTML lang属性
        document.documentElement.lang = this.currentLang;
    }

    /**
     * 初始化页面语言
     */
    init() {
        this.updatePageLanguage();
    }
}

// 创建全局实例
export const i18n = new I18n();


