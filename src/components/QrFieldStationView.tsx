import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Camera,
  QrCode,
  Search,
  RefreshCw,
  ArrowRight,
  ArrowLeft,
  ListChecks,
  Clock,
  AlertTriangle,
  ClipboardCheck,
  Truck,
  CheckCircle2,
  XCircle,
  ExternalLink,
  Plus,
  Check,
  Save,
  RotateCcw,
  TrendingUp,
} from 'lucide-react';
import {
  Employee,
  InspectionRequest,
  OrgSettings,
  ProblemReport,
  Project,
  TimesheetEntry,
  User,
  WireLog,
} from '../types';
import { can } from '../utils/permissions';
import { getLocalDateStr } from '../utils/pureHelpers';
import {
  getCategoriesForPosition,
  getDefaultCategoryForPosition,
} from '../utils/timesheetCategories';
import {
  QR_RECENT_STORAGE_KEY,
  filterStationProjects,
  getProjectStationSnapshot,
  pushRecentProjectId,
  resolveScannedProject,
} from '../utils/qrStationUtils';
import { SpotlightDispatchTab } from './spotlight/SpotlightDispatchTab';
import { showToast } from './Toast';

type StationTab = 'progress' | 'timesheet' | 'problems' | 'qc' | 'dispatch';

export interface QrFieldStationViewProps {
  projects: Project[];
  employees: Employee[];
  timesheets: TimesheetEntry[];
  wireLogs: WireLog[];
  problemReports: ProblemReport[];
  inspections: InspectionRequest[];
  currentUser: User | null;
  orgSettings?: OrgSettings;
  onUpdateProject: (
    updatedProj: Project,
    logParams?: {
      type: string;
      action: string;
      asmName?: string;
      task?: string;
      oldP?: number;
      newP?: number;
    }
  ) => void;
  onSaveTimesheet: (entry: Partial<TimesheetEntry>) => Promise<void> | void;
  onAddProblemReport: (report: Omit<ProblemReport, 'id' | 'date'>) => Promise<void> | void;
  onUpdateProblemStatus: (
    id: string,
    status: 'Open' | 'Resolved',
    resolutionNote?: string
  ) => Promise<void> | void;
  onAddInspection: (ins: Omit<InspectionRequest, 'id' | 'rfiNo'>) => Promise<void> | void;
  onUpdateInspectionStatus: (
    id: string,
    status: InspectionRequest['status'],
    comments?: string,
    assignedInspector?: string,
    punchList?: string
  ) => Promise<void> | void;
  openSpotlight: (projectId: string) => void;
  onOpenQuickProgress?: (projectId: string, assemblyId?: string) => void;
}

const DEFAULT_ISSUE_CATEGORIES = [
  'Facility Issue',
  'Drawing Issue',
  'Safety Issue',
  'Material Issue',
  'Equipment Issue',
  'Other',
];

const DEFAULT_INSPECTION_TYPES = [
  'Fit-up',
  'Welding Visual',
  'Dimensional Check',
  'NDT',
  'Painting / Blasting',
  'Final Inspection',
  'FAT',
  'Other',
];

const DEFAULT_ASSIGNED_POSITIONS = [
  'Welder',
  'Fitter',
  'Grinder',
  'Quality Control',
  'Supervisor',
  'Safety',
  'Maintenance',
];

function loadRecentIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(QR_RECENT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export default function QrFieldStationView({
  projects,
  employees,
  timesheets,
  wireLogs,
  problemReports,
  inspections,
  currentUser,
  orgSettings,
  onUpdateProject,
  onSaveTimesheet,
  onAddProblemReport,
  onUpdateProblemStatus,
  onAddInspection,
  onUpdateInspectionStatus,
  openSpotlight,
  onOpenQuickProgress,
}: QrFieldStationViewProps) {
  const todayStr = getLocalDateStr();

  // Selection & scanner state
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<StationTab>('progress');
  const [searchQuery, setSearchQuery] = useState('');
  const [recentIds, setRecentIds] = useState<string[]>(() => loadRecentIds());

  // Camera state
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Progress editor state
  const [selectedAsmId, setSelectedAsmId] = useState<string>('all');
  const [taskDrafts, setTaskDrafts] = useState<Record<string, number>>({});
  const [isSavingProgress, setIsSavingProgress] = useState(false);

  // Timesheet quick form state
  const [tsEmpId, setTsEmpId] = useState('');
  const [tsAsmId, setTsAsmId] = useState('');
  const [tsTaskId, setTsTaskId] = useState('');
  const [tsCategory, setTsCategory] = useState('');
  const [tsHours, setTsHours] = useState('8');
  const [tsDesc, setTsDesc] = useState('');
  const [isSavingTs, setIsSavingTs] = useState(false);

  // Problem report form state
  const issueCategories =
    orgSettings?.issueCategories?.length ? orgSettings.issueCategories : DEFAULT_ISSUE_CATEGORIES;
  const [probCategory, setProbCategory] = useState(issueCategories[0] || 'Other');
  const [probPosition, setProbPosition] = useState('Fitter');
  const [probDesc, setProbDesc] = useState('');
  const [isSavingProb, setIsSavingProb] = useState(false);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [resolveNote, setResolveNote] = useState('');

  // QC / RFI form state
  const inspectionTypes =
    orgSettings?.inspectionTypes?.length ? orgSettings.inspectionTypes : DEFAULT_INSPECTION_TYPES;
  const [rfiAsmId, setRfiAsmId] = useState('');
  const [rfiType, setRfiType] = useState(inspectionTypes[0] || 'Welding Visual');
  const [rfiTargetDate, setRfiTargetDate] = useState(todayStr);
  const [rfiRemarks, setRfiRemarks] = useState('');
  const [isSavingRfi, setIsSavingRfi] = useState(false);
  const [punchlistId, setPunchlistId] = useState<string | null>(null);
  const [punchlistText, setPunchlistText] = useState('');

  // Permissions
  const isViewer = currentUser?.role === 'viewer';
  const canUpdateTask = can(currentUser, 'updateTask');
  const canManageTimesheet = can(currentUser, 'manageTimesheet');
  const canRequestInspection = can(currentUser, 'requestInspection');
  const canApproveInspection = can(currentUser, 'approveInspection');
  const canEditDispatch =
    can(currentUser, 'editProject') ||
    can(currentUser, 'editProjectParams') ||
    can(currentUser, 'updateTask');

  const stopCamera = () => {
    if (scanTimerRef.current) {
      window.clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setCameraStarting(false);
  };

  useEffect(() => {
    return () => stopCamera();
  }, []);

  const selectProject = (proj: Project) => {
    stopCamera();
    setSelectedProjectId(proj.id);
    setSelectedAsmId('all');
    setTaskDrafts({});
    setResolvingId(null);
    setPunchlistId(null);
    setRfiAsmId(proj.assemblies?.[0]?.id || '');

    // Choose the most useful default tab based on role
    if (currentUser?.role === 'quality control') {
      setActiveTab('qc');
    } else if (canUpdateTask) {
      setActiveTab('progress');
    } else {
      setActiveTab('problems');
    }

    const nextRecent = pushRecentProjectId(recentIds, proj.id, 6);
    setRecentIds(nextRecent);
    try {
      localStorage.setItem(QR_RECENT_STORAGE_KEY, JSON.stringify(nextRecent));
    } catch {
      // Ignore storage errors
    }
  };

  const handleScanNext = () => {
    setSelectedProjectId(null);
    setSearchQuery('');
    setTaskDrafts({});
    window.setTimeout(() => searchInputRef.current?.focus(), 60);
  };

  const startCamera = async () => {
    stopCamera();
    setCameraError(null);
    setCameraStarting(true);

    if (typeof window === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraError('Browser does not support camera scanning. Use manual WO / GA search.');
      setCameraStarting(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      });
      streamRef.current = stream;
      setCameraActive(true);
      setCameraStarting(false);

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }

      if ('BarcodeDetector' in window) {
        try {
          const detector = new (window as any).BarcodeDetector({
            formats: ['qr_code'],
          });
          scanTimerRef.current = window.setInterval(async () => {
            if (!videoRef.current || videoRef.current.readyState < 2) return;
            try {
              const codes = await detector.detect(videoRef.current);
              const raw = codes?.[0]?.rawValue;
              if (raw) {
                const matched = resolveScannedProject(raw, projects);
                if (matched) {
                  showToast(`Opened ${matched.client || matched.name}`, 'success');
                  selectProject(matched);
                } else {
                  showToast(`No Work Order matched: ${raw}`, 'warning');
                }
              }
            } catch {
              // Ignore per-frame decode failures
            }
          }, 300);
        } catch {
          setCameraError('Auto-detect unavailable in this browser. Use manual WO / GA search.');
        }
      } else {
        setCameraError('Camera active, but automatic QR reading is not supported by this browser. Use manual search.');
      }
    } catch (err: any) {
      setCameraStarting(false);
      setCameraActive(false);
      const denied = err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError';
      setCameraError(
        denied
          ? 'Camera permission denied. Allow access in browser settings or use manual WO / GA search.'
          : 'Camera unavailable on this device or sandbox. Use manual WO / GA search.'
      );
    }
  };

  const selectedProject = useMemo(
    () => (selectedProjectId ? projects.find((p) => p.id === selectedProjectId) || null : null),
    [projects, selectedProjectId]
  );

  // Sync task drafts whenever selected project changes
  useEffect(() => {
    if (!selectedProject) {
      setTaskDrafts({});
      return;
    }
    const next: Record<string, number> = {};
    (selectedProject.assemblies || []).forEach((asm) => {
      (asm.tasks || []).forEach((t) => {
        next[t.id] = t.pct ?? 0;
      });
    });
    setTaskDrafts(next);
  }, [selectedProject?.id, selectedProject?.assemblies]);

  const snapshot = useMemo(() => {
    if (!selectedProject) return null;
    return getProjectStationSnapshot(selectedProject, {
      timesheets,
      inspections,
      problemReports,
      wireLogs,
      todayStr,
    });
  }, [selectedProject, timesheets, inspections, problemReports, wireLogs, todayStr]);

  const filteredProjects = useMemo(
    () => filterStationProjects(projects, searchQuery, 14),
    [projects, searchQuery]
  );

  const recentProjects = useMemo(() => {
    return recentIds
      .map((id) => projects.find((p) => p.id === id))
      .filter((p): p is Project => Boolean(p && !p.isArchived));
  }, [recentIds, projects]);

  const activeEmployees = useMemo(
    () =>
      employees
        .filter((e) => !e.isExEmployee)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [employees]
  );

  const selectedEmployee = useMemo(
    () => activeEmployees.find((e) => e.id === tsEmpId) || null,
    [activeEmployees, tsEmpId]
  );

  const todayProjectLogs = useMemo(() => {
    if (!selectedProject) return [];
    const woNorm = (selectedProject.client || '').trim().toLowerCase();
    return timesheets.filter((ts) => {
      if (ts.date !== todayStr) return false;
      if (ts.projectId && ts.projectId === selectedProject.id) return true;
      return woNorm.length > 0 && (ts.workOrder || '').trim().toLowerCase() === woNorm;
    });
  }, [timesheets, selectedProject, todayStr]);

  // Dirty task updates count
  const dirtyTaskUpdates = useMemo(() => {
    if (!selectedProject) return [];
    const changes: Array<{
      asmId: string;
      asmName: string;
      taskId: string;
      taskName: string;
      oldPct: number;
      newPct: number;
    }> = [];
    (selectedProject.assemblies || []).forEach((asm) => {
      (asm.tasks || []).forEach((t) => {
        const oldPct = t.pct ?? 0;
        const newPct = taskDrafts[t.id] ?? oldPct;
        if (newPct !== oldPct) {
          changes.push({
            asmId: asm.id,
            asmName: asm.name,
            taskId: t.id,
            taskName: t.name,
            oldPct,
            newPct,
          });
        }
      });
    });
    return changes;
  }, [selectedProject, taskDrafts]);

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    const match = resolveScannedProject(searchQuery, projects);
    if (match) {
      selectProject(match);
    } else {
      showToast(`No Work Order matched "${searchQuery.trim()}"`, 'warning');
    }
  };

  const handleSaveProgress = () => {
    if (!selectedProject || dirtyTaskUpdates.length === 0 || !canUpdateTask) return;
    setIsSavingProgress(true);
    try {
      const updatedAssemblies = (selectedProject.assemblies || []).map((asm) => ({
        ...asm,
        tasks: (asm.tasks || []).map((t) => {
          const nextPct = taskDrafts[t.id];
          if (nextPct === undefined || nextPct === (t.pct ?? 0)) return t;
          const clamped = Math.max(0, Math.min(100, Math.round(nextPct)));
          return {
            ...t,
            pct: clamped,
            done: clamped >= 100,
          };
        }),
      }));

      const summaryAction =
        dirtyTaskUpdates.length === 1
          ? `QR Station: ${dirtyTaskUpdates[0].taskName} ${dirtyTaskUpdates[0].oldPct}% -> ${dirtyTaskUpdates[0].newPct}%`
          : `QR Station: updated ${dirtyTaskUpdates.length} task(s)`;

      onUpdateProject(
        {
          ...selectedProject,
          assemblies: updatedAssemblies,
        },
        {
          type: 'task_progress',
          action: summaryAction,
          asmName: dirtyTaskUpdates.length === 1 ? dirtyTaskUpdates[0].asmName : undefined,
          task: dirtyTaskUpdates.length === 1 ? dirtyTaskUpdates[0].taskName : undefined,
          oldP: dirtyTaskUpdates.length === 1 ? dirtyTaskUpdates[0].oldPct : undefined,
          newP: dirtyTaskUpdates.length === 1 ? dirtyTaskUpdates[0].newPct : undefined,
        }
      );
      showToast(`Saved ${dirtyTaskUpdates.length} task update(s)`, 'success');
    } finally {
      setIsSavingProgress(false);
    }
  };

  const handleSaveQuickTimesheet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProject || !selectedEmployee || !canManageTimesheet) return;
    const hoursNum = Number(tsHours);
    if (!Number.isFinite(hoursNum) || hoursNum <= 0) {
      showToast('Enter valid hours greater than 0', 'warning');
      return;
    }

    const asm = (selectedProject.assemblies || []).find((a) => a.id === tsAsmId);
    const task = (asm?.tasks || []).find((t) => t.id === tsTaskId);

    setIsSavingTs(true);
    try {
      await onSaveTimesheet({
        date: todayStr,
        empId: selectedEmployee.id,
        empName: selectedEmployee.name,
        position: selectedEmployee.position || '',
        projectId: selectedProject.id,
        workOrder: selectedProject.client || selectedProject.name,
        assemblyId: asm?.id || '',
        assemblyName: asm?.name || '',
        taskId: task?.id || '',
        taskName: task?.name || '',
        category: tsCategory || getDefaultCategoryForPosition(selectedEmployee.position),
        totalHours: hoursNum,
        status: 'present',
        desc: tsDesc.trim() || `Logged via QR Field Station`,
      });
      setTsDesc('');
      setTsHours('8');
      showToast(`Logged ${hoursNum}h for ${selectedEmployee.name}`, 'success');
    } finally {
      setIsSavingTs(false);
    }
  };

  const handleSubmitProblem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProject || isViewer || !probDesc.trim()) return;
    setIsSavingProb(true);
    try {
      await onAddProblemReport({
        projectId: selectedProject.id,
        projectName: selectedProject.name,
        category: probCategory,
        assignedPosition: probPosition,
        description: probDesc.trim(),
        reportedBy: currentUser?.name || 'Operator',
        status: 'Open',
      });
      setProbDesc('');
      showToast('Problem report logged for this Work Order', 'success');
    } finally {
      setIsSavingProb(false);
    }
  };

  const handleResolveProblem = async (id: string) => {
    await onUpdateProblemStatus(
      id,
      'Resolved',
      resolveNote.trim() || 'Resolved via QR Field Station'
    );
    setResolvingId(null);
    setResolveNote('');
    showToast('Problem marked resolved', 'success');
  };

  const handleSubmitRfi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProject || !canRequestInspection) return;
    const asm = (selectedProject.assemblies || []).find((a) => a.id === rfiAsmId);
    setIsSavingRfi(true);
    try {
      await onAddInspection({
        projectId: selectedProject.id,
        projectName: selectedProject.name,
        assemblyId: asm?.id,
        assemblyName: asm?.name,
        inspectionType: rfiType,
        status: 'Requested',
        requestedBy: currentUser?.name || 'Coordinator',
        requestedById: currentUser?.id || '',
        requestedDate: todayStr,
        targetDate: rfiTargetDate || todayStr,
        rcomments: rfiRemarks.trim() || undefined,
      });
      setRfiRemarks('');
      showToast('QC Inspection (RFI) submitted', 'success');
    } finally {
      setIsSavingRfi(false);
    }
  };

  const handleRejectRfi = async (id: string) => {
    if (!punchlistText.trim()) {
      showToast('Add punchlist details before rejecting', 'warning');
      return;
    }
    await onUpdateInspectionStatus(
      id,
      'Rejected / Punchlist',
      punchlistText.trim(),
      currentUser?.name || 'QC Inspector',
      punchlistText.trim()
    );
    setPunchlistId(null);
    setPunchlistText('');
    showToast('Punchlist recorded', 'success');
  };

  // =========================================================================
  // SCANNER / LOOKUP LANDING VIEW
  // =========================================================================
  if (!selectedProject || !snapshot) {
    return (
      <div className="space-y-5">
        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h1 className="font-condensed font-black text-2xl sm:text-3xl text-base-text tracking-tight uppercase">
              QR Field Station
            </h1>
            <p className="text-xs sm:text-sm text-base-muted mt-0.5">
              Scan a unit QR tag or look up a Work Order to update progress, log hours, report floor issues, request QC, or clear dispatch
            </p>
          </div>
        </div>

        {/* Scanner & Search Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Camera Scanner Card */}
          <div className="lg:col-span-5 bg-base-surface border border-base-border rounded-xl overflow-hidden flex flex-col">
            <div className="px-4 py-3 border-b border-base-border flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Camera className="h-4 w-4 text-base-accent" />
                <span className="font-condensed font-bold uppercase tracking-wider text-xs text-base-text">
                  Camera Scanner
                </span>
              </div>
              {cameraActive ? (
                <button
                  type="button"
                  onClick={stopCamera}
                  className="text-xs font-semibold text-base-muted hover:text-base-text cursor-pointer"
                >
                  Stop
                </button>
              ) : (
                <button
                  type="button"
                  onClick={startCamera}
                  disabled={cameraStarting}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-condensed font-bold uppercase tracking-wider bg-base-accent text-base-accent-fg hover:bg-base-accent2 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <QrCode className="h-3.5 w-3.5" />
                  <span>{cameraStarting ? 'Starting...' : 'Start Camera'}</span>
                </button>
              )}
            </div>

            <div className="relative bg-neutral-950 aspect-4/3 flex items-center justify-center overflow-hidden">
              <video
                ref={videoRef}
                className={`w-full h-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
                playsInline
                muted
                autoPlay
              />

              {cameraActive ? (
                <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                  <div className="w-44 h-44 border border-base-accent/60 rounded-2xl relative">
                    <div className="absolute -top-0.5 -left-0.5 w-6 h-6 border-t-2 border-l-2 border-base-accent rounded-tl-lg" />
                    <div className="absolute -top-0.5 -right-0.5 w-6 h-6 border-t-2 border-r-2 border-base-accent rounded-tr-lg" />
                    <div className="absolute -bottom-0.5 -left-0.5 w-6 h-6 border-b-2 border-l-2 border-base-accent rounded-bl-lg" />
                    <div className="absolute -bottom-0.5 -right-0.5 w-6 h-6 border-b-2 border-r-2 border-base-accent rounded-br-lg" />
                  </div>
                </div>
              ) : (
                <div className="p-6 text-center space-y-3 max-w-xs">
                  <div className="w-12 h-12 rounded-xl bg-white/10 text-white/80 flex items-center justify-center mx-auto">
                    <QrCode className="h-6 w-6" />
                  </div>
                  <p className="text-xs text-neutral-300 leading-relaxed">
                    {cameraError ||
                      'Tap Start Camera to scan a printed QR traveler tag attached to a drawing or bay unit.'}
                  </p>
                  {cameraError && (
                    <button
                      type="button"
                      onClick={startCamera}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-base-accent hover:underline cursor-pointer"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>Retry Camera</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {cameraActive && cameraError && (
              <div className="px-4 py-2.5 bg-base-surface2 border-t border-base-border text-xs text-amber-600 dark:text-amber-400">
                {cameraError}
              </div>
            )}
          </div>

          {/* Search & Quick Pick Card */}
          <div className="lg:col-span-7 bg-base-surface border border-base-border rounded-xl p-4 sm:p-5 space-y-4 flex flex-col">
            <form onSubmit={handleManualSubmit} className="space-y-2">
              <label
                htmlFor="qr-station-search"
                className="font-condensed font-bold uppercase tracking-wider text-xs text-base-text block"
              >
                Lookup Work Order, GA Number, Bay, or Paste QR Link
              </label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="h-4 w-4 text-base-muted absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="qr-station-search"
                    ref={searchInputRef}
                    type="text"
                    autoFocus
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="e.g. WO-1001, GA-793, Bay A1, Ultima..."
                    className="w-full pl-9 pr-3 py-2.5 rounded-lg bg-base-bg border border-base-border2 text-sm text-base-text placeholder:text-base-muted focus:outline-none focus:border-base-accent"
                  />
                </div>
                <button
                  type="submit"
                  disabled={!searchQuery.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg font-condensed font-bold uppercase tracking-wider text-xs bg-base-accent text-base-accent-fg hover:bg-base-accent2 disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer shrink-0"
                >
                  <span>Open</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </form>

            {/* Recently Scanned */}
            {recentProjects.length > 0 && !searchQuery.trim() && (
              <div className="space-y-2">
                <div className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted">
                  Recently Opened
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {recentProjects.slice(0, 4).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => selectProject(p)}
                      className="text-left px-3 py-2.5 rounded-lg bg-base-surface2 hover:bg-base-surface3 border border-base-border transition-colors cursor-pointer flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-base-text truncate">
                          {p.name}
                        </div>
                        <div className="text-[11px] text-base-muted font-mono tabular-nums truncate">
                          {[p.client ? `WO ${p.client}` : null, p.bay ? `Bay ${p.bay}` : null]
                            .filter(Boolean)
                            .join(' · ') || p.id}
                        </div>
                      </div>
                      <ArrowRight className="h-3.5 w-3.5 text-base-muted shrink-0" />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Live Project Directory */}
            <div className="space-y-2 flex-1 min-h-0">
              <div className="flex items-center justify-between text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted">
                <span>{searchQuery.trim() ? 'Matching Work Orders' : 'Active Workshop Units'}</span>
                <span className="font-mono tabular-nums">{filteredProjects.length}</span>
              </div>

              <div className="border border-base-border rounded-xl divide-y divide-base-border max-h-[380px] overflow-y-auto">
                {filteredProjects.length === 0 ? (
                  <div className="p-6 text-center text-xs text-base-muted">
                    No Work Orders match "{searchQuery.trim()}".
                  </div>
                ) : (
                  filteredProjects.map((p) => {
                    const snap = getProjectStationSnapshot(p, {
                      timesheets,
                      inspections,
                      problemReports,
                      wireLogs,
                      todayStr,
                    });
                    const attentionCount = snap.openProblems.length + snap.openPunchlists.length;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => selectProject(p)}
                        className="w-full text-left px-3.5 py-3 hover:bg-base-surface2 transition-colors flex items-center justify-between gap-3 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-bold text-base-text truncate">
                              {p.name}
                            </span>
                            {p.bay && (
                              <span className="text-[11px] font-mono text-base-accent font-semibold">
                                Bay {p.bay}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-base-muted mt-0.5 font-mono tabular-nums truncate">
                            {[
                              p.client ? `WO ${p.client}` : null,
                              p.customer || null,
                              `${snap.pct}%`,
                              attentionCount > 0 ? `${attentionCount} open issue${attentionCount > 1 ? 's' : ''}` : null,
                              `Dispatch ${snap.dispatch.passedAutoCount}/${snap.dispatch.totalAutoCount}`,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        </div>
                        <ArrowRight className="h-4 w-4 text-base-muted shrink-0" />
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // SELECTED WORK ORDER ACTION WORKBENCH
  // =========================================================================
  const assemblies = selectedProject.assemblies || [];
  const visibleAssemblies =
    selectedAsmId === 'all'
      ? assemblies
      : assemblies.filter((a) => a.id === selectedAsmId);

  const selectedTsAsm = assemblies.find((a) => a.id === tsAsmId);
  const tsPositionCategories = getCategoriesForPosition(selectedEmployee?.position);
  const attentionTotal = snapshot.openProblems.length + snapshot.openPunchlists.length;

  const tabs: Array<{ id: StationTab; label: string; icon: React.ComponentType<any>; meta?: string }> = [
    { id: 'progress', label: 'Progress', icon: ListChecks, meta: `${snapshot.doneTasks}/${snapshot.totalTasks}` },
    { id: 'timesheet', label: 'Timesheet', icon: Clock, meta: snapshot.todayHours > 0 ? `${snapshot.todayHours}h` : undefined },
    { id: 'problems', label: 'Problems', icon: AlertTriangle, meta: snapshot.openProblems.length > 0 ? `${snapshot.openProblems.length}` : undefined },
    { id: 'qc', label: 'QC / RFI', icon: ClipboardCheck, meta: snapshot.projectInspections.length > 0 ? `${snapshot.projectInspections.length}` : undefined },
    { id: 'dispatch', label: 'Dispatch', icon: Truck, meta: `${snapshot.dispatch.passedAutoCount}/${snapshot.dispatch.totalAutoCount}` },
  ];

  return (
    <div className="space-y-4">
      {/* Header Band */}
      <div className="bg-base-surface border border-base-border rounded-xl overflow-hidden">
        <div className="p-4 sm:p-5 flex flex-col md:flex-row md:items-start md:justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={handleScanNext}
                className="inline-flex items-center gap-1 text-xs font-semibold text-base-accent hover:underline cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Scan Next Unit</span>
              </button>
              <span className="text-base-muted text-xs">·</span>
              <span className="text-xs font-semibold uppercase tracking-wider text-base-muted">
                {selectedProject.status}
              </span>
            </div>

            <h1 className="font-condensed font-black text-xl sm:text-2xl text-base-text leading-tight">
              {selectedProject.name}
            </h1>
            <p className="text-xs text-base-muted font-mono tabular-nums">
              {[
                selectedProject.client ? `WO ${selectedProject.client}` : null,
                selectedProject.customer || null,
                selectedProject.gaNumber ? `GA ${selectedProject.gaNumber}` : null,
                selectedProject.bay ? `Bay ${selectedProject.bay}` : null,
                selectedProject.due ? `Due ${selectedProject.due}` : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onOpenQuickProgress && (
              <button
                type="button"
                onClick={() => onOpenQuickProgress(selectedProject.id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-condensed font-bold uppercase tracking-wider bg-base-accent-dim hover:bg-base-accent text-base-accent hover:text-base-accent-fg border border-base-accent/25 transition-colors cursor-pointer whitespace-nowrap"
              >
                <TrendingUp className="h-3.5 w-3.5" />
                <span>Quick Progress</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => openSpotlight(selectedProject.id)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-condensed font-bold uppercase tracking-wider bg-base-surface2 hover:bg-base-surface3 text-base-text border border-base-border transition-colors cursor-pointer whitespace-nowrap"
            >
              <ExternalLink className="h-3.5 w-3.5 text-base-accent" />
              <span>Full Spotlight</span>
            </button>
          </div>
        </div>

        {/* Metrics Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 divide-x divide-y sm:divide-y-0 divide-base-border border-t border-base-border bg-base-surface2">
          <div className="px-4 py-3">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-base-muted">
                Progress
              </span>
              <span className="font-mono font-bold tabular-nums text-base text-base-accent">
                {snapshot.pct}%
              </span>
            </div>
            <div className="h-1.5 bg-base-surface3 rounded-full overflow-hidden mt-1.5">
              <div
                className="h-full rounded-full bg-base-accent transition-all duration-300"
                style={{ width: `${snapshot.pct}%` }}
              />
            </div>
          </div>
          <div className="px-4 py-3 text-center">
            <div className="font-mono font-bold tabular-nums text-base text-base-text">
              {snapshot.doneTasks}/{snapshot.totalTasks}
            </div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-base-muted mt-0.5">
              Tasks Done
            </div>
          </div>
          <div className="px-4 py-3 text-center">
            <div
              className={`font-mono font-bold tabular-nums text-base ${
                attentionTotal > 0 ? 'text-red-600 dark:text-red-400' : 'text-base-text'
              }`}
            >
              {attentionTotal}
            </div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-base-muted mt-0.5">
              Open Issues & Punchlist
            </div>
          </div>
          <div className="px-4 py-3 text-center">
            <div
              className={`font-mono font-bold tabular-nums text-base ${
                snapshot.dispatch.isReadyToShip
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-base-text'
              }`}
            >
              {snapshot.dispatch.passedAutoCount}/{snapshot.dispatch.totalAutoCount}
            </div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-base-muted mt-0.5">
              {snapshot.dispatch.isReadyToShip ? 'Dispatch Ready' : 'Dispatch Gates'}
            </div>
          </div>
        </div>

        {/* Action Tab Bar */}
        <div className="flex overflow-x-auto border-t border-base-border px-3 py-2 gap-1 bg-base-surface">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3.5 py-2 rounded-lg font-condensed font-bold uppercase text-xs tracking-wider transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
                  active
                    ? 'bg-base-accent text-base-accent-fg'
                    : 'text-base-muted hover:text-base-text hover:bg-base-surface2'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
                {tab.meta && (
                  <span
                    className={`font-mono tabular-nums text-[11px] ${
                      active ? 'opacity-90' : 'text-base-muted'
                    }`}
                  >
                    ({tab.meta})
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* ================================================================= */}
      {/* TAB 1: QUICK PROGRESS                                             */}
      {/* ================================================================= */}
      {activeTab === 'progress' && (
        <div className="bg-base-surface border border-base-border rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-base-border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 bg-base-surface2">
            <div className="flex items-center gap-2 overflow-x-auto">
              <button
                type="button"
                onClick={() => setSelectedAsmId('all')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer ${
                  selectedAsmId === 'all'
                    ? 'bg-base-accent text-base-accent-fg'
                    : 'text-base-muted hover:text-base-text hover:bg-base-surface3'
                }`}
              >
                All Assemblies ({assemblies.length})
              </button>
              {assemblies.map((asm) => (
                <button
                  key={asm.id}
                  type="button"
                  onClick={() => setSelectedAsmId(asm.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer ${
                    selectedAsmId === asm.id
                      ? 'bg-base-accent text-base-accent-fg'
                      : 'text-base-muted hover:text-base-text hover:bg-base-surface3'
                  }`}
                >
                  {asm.name}
                </button>
              ))}
            </div>

            {canUpdateTask && dirtyTaskUpdates.length > 0 && (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const reset: Record<string, number> = {};
                    assemblies.forEach((a) =>
                      (a.tasks || []).forEach((t) => {
                        reset[t.id] = t.pct ?? 0;
                      })
                    );
                    setTaskDrafts(reset);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-base-muted hover:text-base-text border border-base-border cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset</span>
                </button>
                <button
                  type="button"
                  onClick={handleSaveProgress}
                  disabled={isSavingProgress}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-condensed font-bold uppercase tracking-wider text-xs bg-base-accent text-base-accent-fg hover:bg-base-accent2 cursor-pointer"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>Save {dirtyTaskUpdates.length} Update{dirtyTaskUpdates.length > 1 ? 's' : ''}</span>
                </button>
              </div>
            )}
          </div>

          <div className="divide-y divide-base-border">
            {visibleAssemblies.length === 0 ? (
              <div className="p-8 text-center text-xs text-base-muted">
                No sub-assemblies defined for this Work Order yet.
              </div>
            ) : (
              visibleAssemblies.map((asm) => (
                <div key={asm.id}>
                  <div className="px-4 py-2 bg-base-surface2/60 border-b border-base-border text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted">
                    {asm.name} · {(asm.tasks || []).length} tasks
                  </div>
                  <div className="divide-y divide-base-border">
                    {(asm.tasks || []).length === 0 ? (
                      <div className="px-4 py-3 text-xs text-base-muted">No tasks in this assembly.</div>
                    ) : (
                      (asm.tasks || []).map((t) => {
                        const val = taskDrafts[t.id] ?? t.pct ?? 0;
                        const changed = val !== (t.pct ?? 0);
                        return (
                          <div
                            key={t.id}
                            className={`px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-3 ${
                              changed ? 'bg-base-accent-dim/40' : ''
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-semibold text-base-text">{t.name}</div>
                              <div className="text-[11px] text-base-muted font-mono tabular-nums">
                                {[
                                  t.finishDate ? `Target ${t.finishDate}` : null,
                                  changed ? `Was ${t.pct ?? 0}%` : null,
                                ]
                                  .filter(Boolean)
                                  .join(' · ') || 'No target date'}
                              </div>
                            </div>

                            <div className="flex items-center gap-2 sm:w-80 shrink-0">
                              <input
                                type="range"
                                min={0}
                                max={100}
                                step={5}
                                value={val}
                                disabled={!canUpdateTask}
                                onChange={(e) =>
                                  setTaskDrafts((prev) => ({
                                    ...prev,
                                    [t.id]: Number(e.target.value),
                                  }))
                                }
                                className="flex-1 accent-[var(--accent)] cursor-pointer disabled:cursor-not-allowed"
                              />
                              <span className="w-11 text-right font-mono font-bold tabular-nums text-xs text-base-text">
                                {val}%
                              </span>
                              {canUpdateTask && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setTaskDrafts((prev) => ({
                                      ...prev,
                                      [t.id]: val >= 100 ? 0 : 100,
                                    }))
                                  }
                                  className={`px-2 py-1 rounded-md text-[11px] font-condensed font-bold uppercase tracking-wider border cursor-pointer shrink-0 ${
                                    val >= 100
                                      ? 'bg-emerald-600 border-emerald-600 text-white'
                                      : 'border-base-border text-base-muted2 hover:text-base-text hover:bg-base-surface2'
                                  }`}
                                >
                                  {val >= 100 ? 'Done' : '100%'}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: QUICK TIMESHEET                                            */}
      {/* ================================================================= */}
      {activeTab === 'timesheet' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-6 bg-base-surface border border-base-border rounded-xl p-4 sm:p-5 space-y-4">
            <h2 className="font-condensed font-bold uppercase tracking-wider text-xs text-base-text">
              Log Manpower Hours · {todayStr}
            </h2>

            {!canManageTimesheet ? (
              <p className="text-xs text-base-muted">
                Your role can view today's logged crew for this Work Order, but does not have timesheet logging permission.
              </p>
            ) : (
              <form onSubmit={handleSaveQuickTimesheet} className="space-y-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted">
                    Employee
                  </label>
                  <select
                    required
                    value={tsEmpId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setTsEmpId(nextId);
                      const emp = activeEmployees.find((x) => x.id === nextId);
                      if (emp) {
                        setTsCategory(getDefaultCategoryForPosition(emp.position));
                      }
                    }}
                    className="select-field"
                  >
                    <option value="">Select personnel...</option>
                    {activeEmployees.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.name} {e.position ? `(${e.position})` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted">
                      Sub-Assembly
                    </label>
                    <select
                      value={tsAsmId}
                      onChange={(e) => {
                        setTsAsmId(e.target.value);
                        setTsTaskId('');
                      }}
                      className="select-field"
                    >
                      <option value="">General / All</option>
                      {assemblies.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted">
                      Task (Optional)
                    </label>
                    <select
                      value={tsTaskId}
                      onChange={(e) => setTsTaskId(e.target.value)}
                      disabled={!selectedTsAsm}
                      className="select-field disabled:opacity-50"
                    >
                      <option value="">All tasks</option>
                      {(selectedTsAsm?.tasks || []).map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted">
                      Job Category
                    </label>
                    <select
                      value={tsCategory}
                      onChange={(e) => setTsCategory(e.target.value)}
                      className="select-field"
                    >
                      {tsPositionCategories.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted">
                      Hours
                    </label>
                    <input
                      type="number"
                      min="0.5"
                      max="24"
                      step="0.5"
                      required
                      value={tsHours}
                      onChange={(e) => setTsHours(e.target.value)}
                      className="input-field font-mono tabular-nums"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted">
                    Notes (Optional)
                  </label>
                  <input
                    type="text"
                    value={tsDesc}
                    onChange={(e) => setTsDesc(e.target.value)}
                    placeholder="Work performed..."
                    className="input-field"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isSavingTs || !tsEmpId}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg font-condensed font-bold uppercase tracking-wider text-xs bg-base-accent text-base-accent-fg hover:bg-base-accent2 disabled:opacity-45 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{isSavingTs ? 'Saving...' : 'Log Hours'}</span>
                </button>
              </form>
            )}
          </div>

          <div className="lg:col-span-6 bg-base-surface border border-base-border rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-base-border bg-base-surface2 flex items-center justify-between">
              <span className="font-condensed font-bold uppercase tracking-wider text-xs text-base-text">
                Today's Crew on This WO
              </span>
              <span className="font-mono tabular-nums text-xs text-base-muted">
                {snapshot.todayPersonnelCount} personnel · {snapshot.todayHours}h
              </span>
            </div>

            <div className="divide-y divide-base-border max-h-[380px] overflow-y-auto">
              {todayProjectLogs.length === 0 ? (
                <div className="p-6 text-center text-xs text-base-muted">
                  No hours logged on this Work Order today.
                </div>
              ) : (
                todayProjectLogs.map((log) => (
                  <div key={log.id} className="px-4 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-base-text truncate">
                        {log.empName}
                      </div>
                      <div className="text-[11px] text-base-muted truncate">
                        {[log.position, log.category, log.assemblyName].filter(Boolean).join(' · ') || 'General'}
                      </div>
                    </div>
                    <span className="font-mono font-bold tabular-nums text-xs text-base-text shrink-0">
                      {log.totalHours}h
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 3: FLOOR PROBLEM REPORTS                                      */}
      {/* ================================================================= */}
      {activeTab === 'problems' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-5 bg-base-surface border border-base-border rounded-xl p-4 sm:p-5 space-y-4">
            <h2 className="font-condensed font-bold uppercase tracking-wider text-xs text-base-text">
              Report Floor Problem
            </h2>
            {isViewer ? (
              <p className="text-xs text-base-muted">
                View-only accounts cannot submit new floor problem reports.
              </p>
            ) : (
              <form onSubmit={handleSubmitProblem} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted">
                      Category
                    </label>
                    <select
                      value={probCategory}
                      onChange={(e) => setProbCategory(e.target.value)}
                      className="select-field"
                    >
                      {issueCategories.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted">
                      Assigned To
                    </label>
                    <select
                      value={probPosition}
                      onChange={(e) => setProbPosition(e.target.value)}
                      className="select-field"
                    >
                      {DEFAULT_ASSIGNED_POSITIONS.map((pos) => (
                        <option key={pos} value={pos}>
                          {pos}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted">
                    Description
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={probDesc}
                    onChange={(e) => setProbDesc(e.target.value)}
                    placeholder="Describe defect, drawing mismatch, material shortage, or safety hazard..."
                    className="textarea-field"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isSavingProb || !probDesc.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg font-condensed font-bold uppercase tracking-wider text-xs bg-base-accent text-base-accent-fg hover:bg-base-accent2 disabled:opacity-45 cursor-pointer"
                >
                  <AlertTriangle className="h-3.5 w-3.5" />
                  <span>{isSavingProb ? 'Submitting...' : 'Submit Problem Report'}</span>
                </button>
              </form>
            )}
          </div>

          <div className="lg:col-span-7 bg-base-surface border border-base-border rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-base-border bg-base-surface2 flex items-center justify-between">
              <span className="font-condensed font-bold uppercase tracking-wider text-xs text-base-text">
                Problem Reports for This WO
              </span>
              <span className="font-mono tabular-nums text-xs text-base-muted">
                {snapshot.openProblems.length} open · {snapshot.resolvedProblems.length} resolved
              </span>
            </div>

            <div className="divide-y divide-base-border max-h-[440px] overflow-y-auto">
              {snapshot.openProblems.length === 0 && snapshot.resolvedProblems.length === 0 ? (
                <div className="p-6 text-center text-xs text-base-muted">
                  No floor problems recorded for this Work Order.
                </div>
              ) : (
                [...snapshot.openProblems, ...snapshot.resolvedProblems].map((rep) => {
                  const isOpen = rep.status === 'Open';
                  return (
                    <div key={rep.id} className="p-4 space-y-2">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            {isOpen ? (
                              <XCircle className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0" />
                            ) : (
                              <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                            )}
                            <span className="text-xs font-bold text-base-text">{rep.category}</span>
                            <span className="text-[11px] text-base-muted font-mono tabular-nums">
                              · {rep.assignedPosition} · {rep.date}
                            </span>
                          </div>
                          <p className="text-xs text-base-text mt-1 leading-relaxed">
                            {rep.description}
                          </p>
                          {rep.resolutionNote && (
                            <p className="text-[11px] text-emerald-600 dark:text-emerald-400 mt-1">
                              Resolved: {rep.resolutionNote}
                            </p>
                          )}
                        </div>

                        {!isViewer && isOpen && resolvingId !== rep.id && (
                          <button
                            type="button"
                            onClick={() => {
                              setResolvingId(rep.id);
                              setResolveNote('');
                            }}
                            className="px-2.5 py-1 rounded-md text-[11px] font-semibold border border-base-border text-base-text hover:bg-base-surface2 shrink-0 cursor-pointer"
                          >
                            Resolve
                          </button>
                        )}
                      </div>

                      {resolvingId === rep.id && (
                        <div className="flex flex-col sm:flex-row gap-2 pt-1">
                          <input
                            type="text"
                            value={resolveNote}
                            onChange={(e) => setResolveNote(e.target.value)}
                            placeholder="Resolution note (optional)..."
                            className="flex-1 input-field"
                          />
                          <div className="flex gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => setResolvingId(null)}
                              className="px-2.5 py-1.5 rounded-lg text-xs text-base-muted border border-base-border cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => handleResolveProblem(rep.id)}
                              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                            >
                              Confirm Resolved
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 4: QC INSPECTION (RFI)                                        */}
      {/* ================================================================= */}
      {activeTab === 'qc' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-5 bg-base-surface border border-base-border rounded-xl p-4 sm:p-5 space-y-4">
            <h2 className="font-condensed font-bold uppercase tracking-wider text-xs text-base-text">
              Request QC Inspection (RFI)
            </h2>
            {!canRequestInspection ? (
              <p className="text-xs text-base-muted">
                Your role can inspect and review RFIs on the right panel, or check status without submitting new requests.
              </p>
            ) : (
              <form onSubmit={handleSubmitRfi} className="space-y-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted">
                    Sub-Assembly
                  </label>
                  <select
                    value={rfiAsmId}
                    onChange={(e) => setRfiAsmId(e.target.value)}
                    className="select-field"
                  >
                    <option value="">Entire Work Order</option>
                    {assemblies.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted">
                      Inspection Type
                    </label>
                    <select
                      value={rfiType}
                      onChange={(e) => setRfiType(e.target.value)}
                      className="select-field"
                    >
                      {inspectionTypes.map((type) => (
                        <option key={type} value={type}>
                          {type}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted">
                      Target Date
                    </label>
                    <input
                      type="date"
                      value={rfiTargetDate}
                      onChange={(e) => setRfiTargetDate(e.target.value)}
                      className="input-field font-mono"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted">
                    Remarks (Optional)
                  </label>
                  <textarea
                    rows={2}
                    value={rfiRemarks}
                    onChange={(e) => setRfiRemarks(e.target.value)}
                    placeholder="Drawing ref, weld joint, or area ready for QC..."
                    className="textarea-field"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isSavingRfi}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg font-condensed font-bold uppercase tracking-wider text-xs bg-base-accent text-base-accent-fg hover:bg-base-accent2 disabled:opacity-45 cursor-pointer"
                >
                  <ClipboardCheck className="h-3.5 w-3.5" />
                  <span>{isSavingRfi ? 'Submitting...' : 'Submit RFI'}</span>
                </button>
              </form>
            )}
          </div>

          <div className="lg:col-span-7 bg-base-surface border border-base-border rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-base-border bg-base-surface2 flex items-center justify-between">
              <span className="font-condensed font-bold uppercase tracking-wider text-xs text-base-text">
                QC Inspection Log
              </span>
              <span className="font-mono tabular-nums text-xs text-base-muted">
                {snapshot.requestedRfis.length} pending · {snapshot.openPunchlists.length} punchlist
              </span>
            </div>

            <div className="divide-y divide-base-border max-h-[440px] overflow-y-auto">
              {snapshot.projectInspections.length === 0 ? (
                <div className="p-6 text-center text-xs text-base-muted">
                  No QC inspections logged for this Work Order yet.
                </div>
              ) : (
                snapshot.projectInspections.map((ins) => {
                  const statusTone =
                    ins.status === 'Approved'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : ins.status === 'Rejected / Punchlist'
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-amber-600 dark:text-amber-400';
                  return (
                    <div key={ins.id} className="p-4 space-y-2">
                      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono font-bold text-xs text-base-text">
                              {ins.rfiNo}
                            </span>
                            <span className="text-xs font-semibold text-base-text">
                              {ins.inspectionType}
                            </span>
                            <span className={`text-[11px] font-semibold ${statusTone}`}>
                              · {ins.status}
                            </span>
                          </div>
                          <div className="text-[11px] text-base-muted mt-0.5 font-mono tabular-nums">
                            {[ins.assemblyName || 'Full WO', `Target ${ins.targetDate}`].join(' · ')}
                          </div>
                          {ins.punchList && (
                            <p className="text-xs text-red-600 dark:text-red-400 mt-1">
                              Punchlist: {ins.punchList}
                            </p>
                          )}
                          {!ins.punchList && ins.rcomments && (
                            <p className="text-xs text-base-muted mt-1">{ins.rcomments}</p>
                          )}
                        </div>

                        {canApproveInspection && ins.status !== 'Approved' && punchlistId !== ins.id && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                onUpdateInspectionStatus(
                                  ins.id,
                                  'Approved',
                                  'Approved via QR Field Station',
                                  currentUser?.name || 'QC Inspector'
                                );
                                showToast(`${ins.rfiNo} approved`, 'success');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                            >
                              <Check className="h-3 w-3" />
                              <span>Approve</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setPunchlistId(ins.id);
                                setPunchlistText(ins.punchList || '');
                              }}
                              className="px-2.5 py-1 rounded-md text-[11px] font-semibold border border-base-border text-red-600 dark:text-red-400 hover:bg-base-surface2 cursor-pointer"
                            >
                              Punchlist
                            </button>
                          </div>
                        )}
                      </div>

                      {punchlistId === ins.id && (
                        <div className="flex flex-col sm:flex-row gap-2 pt-1">
                          <input
                            type="text"
                            value={punchlistText}
                            onChange={(e) => setPunchlistText(e.target.value)}
                            placeholder="Describe punchlist / rework items..."
                            className="flex-1 input-field"
                          />
                          <div className="flex gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => setPunchlistId(null)}
                              className="px-2.5 py-1.5 rounded-lg text-xs text-base-muted border border-base-border cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRejectRfi(ins.id)}
                              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-red-600 hover:bg-red-700 text-white cursor-pointer"
                            >
                              Save Punchlist
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 5: DISPATCH GATE (REUSES SpotlightDispatchTab)                */}
      {/* ================================================================= */}
      {activeTab === 'dispatch' && (
        <div className="bg-base-surface border border-base-border rounded-xl overflow-hidden">
          <SpotlightDispatchTab
            project={selectedProject}
            inspections={inspections}
            problemReports={problemReports}
            currentUser={currentUser}
            canEdit={canEditDispatch}
            onUpdateProject={onUpdateProject}
            onNavigateGate={(target) => {
              if (target === 'assemblies') setActiveTab('progress');
              else if (target === 'processing') openSpotlight(selectedProject.id);
              else if (target === 'inspections') setActiveTab('qc');
              else if (target === 'problems') setActiveTab('problems');
            }}
          />
        </div>
      )}
    </div>
  );
}
