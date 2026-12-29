import React, { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { User, Project, Employee, TimesheetEntry, ActivityLog, ProblemReport, InspectionRequest, WireLog, MaterialItem, MaterialRequest, MaterialConsumptionLog, MaterialProcessing, ProcessingStageKey, ProcessingStage, MaterialUnit, MaterialCategory, Assembly, DrawingRevision, BomTemplate, BomItem } from './types';
import { DEFAULT_USERS, DEFAULT_PROJECTS, DEFAULT_EMPLOYEES, DEFAULT_TIMESHEETS, DEFAULT_ACTIVITIES, DEFAULT_PROBLEM_REPORTS, DEFAULT_INSPECTION_REQUESTS, DEFAULT_WIRE_LOGS } from './mockData';
import { exportProjectsCSV } from './utils/projectUtils';
import { can as canUtil, PERMISSIONS, getDefaultLandingTabForRole } from './utils/permissions';
import { uid, cleanFirestoreData, handleFirestoreError, OperationType, sha256, getLocalDateStr, getLocalMonthStr } from './utils/helpers';
import {
  buildSyncedMaterialProcessingUpdate,
  resolveRawDeductionOnProcessingStart,
  resolveStockRollbackOnProcessingDelete,
  resolveStockTransitionOnProcessingUpdate,
} from './utils/materialPipelineUtils';
import {
  computeAtomicProjectPatch,
  buildAppendAssembliesPatch,
} from './utils/projectAtomicPatch';

// Firebase imports
import { db, auth } from './services/firebase';
import { collection, doc, setDoc, getDoc, onSnapshot, runTransaction, query, orderBy, limit, CollectionReference, Query } from 'firebase/firestore';
import {
  applyLiveHeadSnapshot,
  removeOlderCachedDoc,
  resetAllPagination,
} from './services/collectionPagination';

// Custom Hooks & Subcomponents
import { AuthProvider, useAuth, useProjects, useEmployees, useTimesheets, useFirestore, useMasterData, useOrgSettings } from './hooks';
import { useUserPreferences } from './hooks/useUserPreferences';
import { useAppStore, useUIStore } from './store';
import ThemeToggle from './components/ThemeToggle';
import FormsAndModals from './components/FormsAndModals';
import SpotlightModal from './components/SpotlightModal';
import QrProjectPanel from './components/QrProjectPanel';
import { GaAutoMatchModal } from './components/GaAutoMatchModal';
import { QuickMaterialOrderModal } from './components/QuickMaterialOrderModal';
import { MyProfileModal } from './components/MyProfileModal';
import { IndustryTemplatePicker } from './components/IndustryTemplatePicker';
import { ToastContainer } from './components/Toast';
import { ErrorBoundary } from './components/ErrorBoundary';

// Layout Components
import { AppSidebar } from './components/layout/AppSidebar';
import { AppMobileMenu } from './components/layout/AppMobileMenu';
import { AppTopBar } from './components/layout/AppTopBar';
import { FullscreenChrome } from './components/layout/FullscreenToggle';
import BottomNav from './components/layout/BottomNav';
import InstallPrompt from './components/layout/InstallPrompt';

// Fallback loader
import { PageLoadingFallback } from './components/layout/PageLoadingFallback';

// Modals, Custom Pages (Eager import LoginPage only)
import { LoginPage } from './pages';

// Lazy imports for views/pages
const DashboardHub = lazy(() => import('./pages/DashboardHub'));
const ShopFloorHub = lazy(() => import('./pages/ShopFloorHub'));
const ProjectsPage = lazy(() => import('./pages/ProjectsPage').then(m => ({ default: m.ProjectsPage })));
const ManpowerTimesheetHub = lazy(() => import('./pages/ManpowerTimesheetHub'));
const InspectionView = lazy(() => import('./components/InspectionView'));
const WarehouseConsumablesHub = lazy(() => import('./pages/WarehouseConsumablesHub'));
const EmployeesView = lazy(() => import('./components/EmployeesView'));
const ProjectSchedulePage = lazy(() => import('./pages/ProjectSchedulePage').then(m => ({ default: m.ProjectSchedulePage })));
const MaterialProcessingView = lazy(() => import('./components/MaterialProcessingView'));
const SystemSettingsHub = lazy(() => import('./pages/SystemSettingsHub'));
const DrawingRegisterView = lazy(() => import('./components/DrawingRegisterView'));
const BomView = lazy(() => import('./components/BomView'));
const BriefingCenterView = lazy(() => import('./components/BriefingCenterView'));

// Lucide Icons
import {
  Download, LogOut, Key, Menu, X, ChevronLeft, ChevronRight,
  LayoutGrid, AlertTriangle, Folder, Clock, CheckCircle, Archive, ClipboardCheck, ClipboardList, Flame, FileText, FileBadge, ListTree, Users, ShieldCheck, BarChart2, Package, Layers, ListChecks, Database, Trophy, Calendar, TrendingUp, Settings, Factory, QrCode
} from 'lucide-react';

const IconMap: Record<string, React.ComponentType<any>> = {
  LayoutGrid,
  AlertTriangle,
  Folder,
  Clock,
  CheckCircle,
  Archive,
  ClipboardCheck,
  Flame,
  FileText,
  FileBadge,
  ListTree,
  Users,
  ShieldCheck,
  BarChart2,
  Package,
  Layers,
  ListChecks,
  Database,
  Trophy,
  Calendar,
  TrendingUp,
  Settings,
  Factory,
  ClipboardList,
  QrCode
};

const sectionGroups = [
  {
    title: 'Overview',
    items: ['dash', 'projects', 'schedule']
  },
  {
    title: 'Shop Floor',
    items: ['shopfloor', 'timesheet', 'matprocessing', 'materials', 'inspections']
  },
  {
    title: 'Engineering',
    items: ['drawings', 'bom']
  },
  {
    title: 'Admin & Reports',
    items: ['briefing', 'employees', 'orgsettings']
  }
];

function DefaultErrorPage({ tab }: { tab: string }) {
  return (
    <div className="flex-1 flex flex-col items-center justify-center p-12 gap-4 text-center bg-base-surface border border-base-border rounded-xl my-6">
      <div className="text-5xl">⚠️</div>
      <h2 className="font-condensed font-extrabold text-red-500 text-xl uppercase tracking-wider">
        Failed to Load Page
      </h2>
      <p className="text-sm text-neutral-500 max-w-md">
        An unexpected error occurred while loading the {tab} module. This may be caused by invalid data or an interrupted connection.
      </p>
      <button
        onClick={() => window.location.reload()}
        className="px-5 py-2.5 bg-neutral-800 text-white font-bold rounded-lg uppercase tracking-wider text-xs hover:bg-neutral-700 transition-all cursor-pointer"
      >
        Reload Application
      </button>
    </div>
  );
}

export function App() {
  return (
    <AuthProvider>
      <AppContent />
      <ToastContainer />
    </AuthProvider>
  );
}

function AppContent() {
  const authHook = useAuth();
  const { currentUser, fbUser, users, setUsers, isAuthLoading, setCurrentUser } = authHook;
  const { prefs, setPref } = useUserPreferences(currentUser);

  // Single source of truth: read collections directly from Zustand store
  const activities = useAppStore((s) => s.activities);
  const setActivities = useAppStore((s) => s.setActivities);
  const problemReports = useAppStore((s) => s.problemReports);
  const setProblemReports = useAppStore((s) => s.setProblemReports);
  const inspections = useAppStore((s) => s.inspections);
  const setInspections = useAppStore((s) => s.setInspections);
  const wireLogs = useAppStore((s) => s.wireLogs);
  const setWireLogs = useAppStore((s) => s.setWireLogs);
  const materials = useAppStore((s) => s.materials);
  const setMaterials = useAppStore((s) => s.setMaterials);
  const materialRequests = useAppStore((s) => s.materialRequests);
  const setMaterialRequests = useAppStore((s) => s.setMaterialRequests);
  const consumptionLogs = useAppStore((s) => s.consumptionLogs);
  const setConsumptionLogs = useAppStore((s) => s.setConsumptionLogs);
  const drawings = useAppStore((s) => s.drawings);
  const setDrawings = useAppStore((s) => s.setDrawings);
  const bomTemplates = useAppStore((s) => s.bomTemplates);
  const setBomTemplates = useAppStore((s) => s.setBomTemplates);

  // Toggle states for sidebar and navigation
  const sidebarCollapsed = prefs.sidebarCollapsed ?? false;
  const toggleSidebar = () => {
    if (useUIStore.getState().shopFloorMode) {
      useUIStore.getState().setShopFloorMode(false);
      setPref('sidebarCollapsed', false);
      return;
    }
    setPref('sidebarCollapsed', !sidebarCollapsed);
  };
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);

  // Local states for custom search filters
  const [projectSearchQuery, setProjectSearchQuery] = useState<string>('');
  const [currentTabMonthFilter, setCurrentTabMonthFilter] = useState<string>('');

  const [activeTab, setActiveTab] = useState<string>('dash');
  const [selectedMonth, setSelectedMonth] = useState<string>(() => getLocalMonthStr());
  const [reportDate, setReportDate] = useState<string>(() => getLocalDateStr());

  const [isChanged, setIsChanged] = useState<boolean>(false);
  const [lastSavedLabel, setLastSavedLabel] = useState<string>('All synced');
  const [isOffline, setIsOffline] = useState<boolean>(!navigator.onLine);

  const [deleteConfirm, setDeleteConfirm] = useState({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {}
  });

  const verifyMarkChanged = () => setIsChanged(true);

  // Monitor network status
  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Update synchronization label dynamically
  useEffect(() => {
    if (isOffline) {
      setLastSavedLabel('OFFLINE MODE (Cached)');
    } else {
      setLastSavedLabel('All synced online');
    }
    useAppStore.setState({ isOffline, lastSavedLabel: isOffline ? 'OFFLINE MODE (Cached)' : 'All synced online' });
  }, [isOffline]);

  // Flag ref to ensure default landing tab per role is only set once per user session (doesn't override manual navigation)
  const defaultTabSetForUserRef = useRef<string | null>(null);

  // Sync Current User with Zustand App Store
  useEffect(() => {
    useAppStore.setState({ currentUser, users });
  }, [currentUser, users]);

  // Sub-tab states for unified hubs
  const [dashSubTab, setDashSubTab] = useState<'pulse' | 'cockpit' | 'dailyreport'>('pulse');
  const [shopFloorSubTab, setShopFloorSubTab] = useState<'hub' | 'qr' | 'progress'>('hub');
  const [manpowerSubTab, setManpowerSubTab] = useState<'timesheet' | 'manpower' | 'reports'>('timesheet');
  const [warehouseSubTab, setWarehouseSubTab] = useState<'materials' | 'consumable' | 'kpi'>('materials');
  const [scheduleSubTab, setScheduleSubTab] = useState<'gantt' | 'risk'>('gantt');
  const [settingsSubTab, setSettingsSubTab] = useState<'organization' | 'masterdata' | 'users'>('organization');

  // Helper to remap legacy & deep-link tab names to unified hubs
  const getMappedTab = (tab: string) => {
    switch (tab) {
      case 'dailyreport':
        return 'dash';
      case 'focus':
      case 'focus24':
      case 'progress':
      case 'qrstation':
        return 'shopfloor';
      case 'manpower':
        return 'timesheet';
      case 'consumable':
      case 'kpi':
        return 'materials';
      case 'scheduling-risk':
      case 'risk':
      case 'timeline':
      case 'gantt':
        return 'schedule';
      case 'masterdata':
      case 'users':
      case 'settings':
      case 'orgsettings':
        return 'orgsettings';
      default:
        return tab;
    }
  };

  const applySubTabForRoute = (rawTab: string) => {
    switch (rawTab) {
      case 'dailyreport':
        setDashSubTab('dailyreport');
        break;
      case 'dash':
        setDashSubTab('pulse');
        break;
      case 'focus':
      case 'focus24':
      case 'shopfloor':
        setShopFloorSubTab('hub');
        break;
      case 'qrstation':
        setShopFloorSubTab('qr');
        break;
      case 'progress':
        setShopFloorSubTab('progress');
        break;
      case 'manpower':
        setManpowerSubTab('manpower');
        break;
      case 'timesheet':
        setManpowerSubTab('timesheet');
        break;
      case 'consumable':
        setWarehouseSubTab('consumable');
        break;
      case 'kpi':
        setWarehouseSubTab('kpi');
        break;
      case 'materials':
        setWarehouseSubTab('materials');
        break;
      case 'scheduling-risk':
      case 'risk':
        setScheduleSubTab('risk');
        break;
      case 'timeline':
      case 'schedule':
      case 'gantt':
        setScheduleSubTab('gantt');
        break;
      case 'masterdata':
        setSettingsSubTab('masterdata');
        break;
      case 'users':
        setSettingsSubTab('users');
        break;
      case 'orgsettings':
      case 'settings':
        setSettingsSubTab('organization');
        break;
    }
  };

  const isQuickOrderOpen = useUIStore((s) => s.isQuickOrderOpen);
  const quickOrderOptions = useUIStore((s) => s.quickOrderOptions);
  const closeQuickOrder = useUIStore((s) => s.closeQuickOrder);
  const isProfileModalOpen = useUIStore((s) => s.isProfileModalOpen);
  const setProfileModalOpen = useUIStore((s) => s.setProfileModalOpen);

  // Central Navigation Handler (single source of truth for tab switches)
  const navigateTo = (tab: string) => {
    applySubTabForRoute(tab);
    const mapped = getMappedTab(tab);
    setActiveTab(mapped);
    useUIStore.setState({ activeTab: mapped });
  };

  // Set default landing tab per user session once
  useEffect(() => {
    if (currentUser?.id) {
      if (defaultTabSetForUserRef.current !== currentUser.id) {
        defaultTabSetForUserRef.current = currentUser.id;
        const initialRoleTab = getDefaultLandingTabForRole(currentUser.role, currentUser.allowedFeatures);
        navigateTo(initialRoleTab);
      }
    } else {
      defaultTabSetForUserRef.current = null;
    }
  }, [currentUser?.id, currentUser?.role]);

  // UI Store Navigation Sync (Store -> Local state)
  const storeActiveTab = useUIStore((s) => s.activeTab);
  const pendingDeepLink = useUIStore((s) => s.pendingDeepLink);
  const clearDeepLink = useUIStore((s) => s.clearDeepLink);
  const shopFloorMode = useUIStore((s) => s.shopFloorMode);
  const focusMode = useUIStore((s) => s.focusMode);
  const setShopFloorMode = useUIStore((s) => s.setShopFloorMode);
  const backgroundImage = useUIStore((s) => s.backgroundImage);
  const backgroundOpacity = useUIStore((s) => s.backgroundOpacity);

  useEffect(() => {
    if (storeActiveTab) {
      applySubTabForRoute(storeActiveTab);
      const mappedTab = getMappedTab(storeActiveTab);
      if (mappedTab !== activeTab) {
        setActiveTab(mappedTab);
      }
      if (mappedTab !== storeActiveTab) {
        useUIStore.setState({ activeTab: mappedTab });
      }
    }
  }, [storeActiveTab]);

  useEffect(() => {
    if (!pendingDeepLink) return;

    // Ensure local useProjects spotlight / QR overlays close when jumping to another module
    if (pendingDeepLink.tab !== 'projects' || !pendingDeepLink.openSpotlightProjectId) {
      projectsHook.setSpotlightOpen(false);
    }
    setQrProjectId(null);
    storeCloseQrPanel();

    if (pendingDeepLink.tab === 'materials' && pendingDeepLink.subTab) {
      setWarehouseSubTab(pendingDeepLink.subTab);
    }

    if (pendingDeepLink.tab === 'projects') {
      if (pendingDeepLink.searchQuery !== undefined) {
        setProjectSearchQuery(pendingDeepLink.searchQuery);
      }
      if (pendingDeepLink.openSpotlightProjectId) {
        projectsHook.setSpotlightProjectId(pendingDeepLink.openSpotlightProjectId);
        projectsHook.setSpotlightOpen(true);
      }
      clearDeepLink();
    }
  }, [pendingDeepLink, clearDeepLink]);

  // Sync other UI state variables to useUIStore (without touching activeTab to prevent race conditions)
  useEffect(() => {
    useUIStore.setState({
      mobileMenuOpen,
      selectedMonth,
      reportDate,
      projectSearchQuery,
      currentTabMonthFilter
    });
  }, [mobileMenuOpen, selectedMonth, reportDate, projectSearchQuery, currentTabMonthFilter]);

  const {
    saveItem,
    removeItem,
    saveBatch,
    adjustMaterialStocksAtomic,
    updateMaterialStockAtomic,
    updateProjectAtomic,
  } = useFirestore();

  // Activity Logger
  const logActivity = (type: any, action: string, projId?: string, projName?: string, asmName?: string, task?: string, oldP?: number, newP?: number, details?: string) => {
    if (!currentUser) return;
    const now = new Date();
    const newAct: ActivityLog = {
      id: uid(),
      ts: now.toISOString(),
      date: getLocalDateStr(now),
      time: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      userId: currentUser.id,
      userName: currentUser.name,
      userRole: currentUser.role,
      type,
      action,
      projectId: projId,
      projectName: projName,
      assemblyName: asmName,
      taskName: task,
      oldPct: oldP,
      newPct: newP,
      detail: details
    };
    setActivities(prev => {
      const next = [newAct, ...prev];
      if (next.length > 3000) next.pop();
      return next;
    });
    saveItem('activities', newAct);
    verifyMarkChanged();
  };

  const can = (userOrPerm: any, maybePerm?: keyof typeof PERMISSIONS.admin): boolean => {
    if (maybePerm) {
      return canUtil(userOrPerm, maybePerm);
    }
    const perm = userOrPerm as keyof typeof PERMISSIONS.admin;
    if (!currentUser) return false;
    if (currentUser.allowedPermissions && currentUser.allowedPermissions[perm] !== undefined) {
      return !!currentUser.allowedPermissions[perm];
    }
    return !!PERMISSIONS[currentUser.role]?.[perm];
  };

  const handleUpdateProject = (
    updatedProj: Project,
    logParams?: {
      type: string;
      action: string;
      asmName?: string;
      task?: string;
      oldP?: number;
      newP?: number;
    }
  ) => {
    const prevProj = useAppStore.getState().projects.find(p => p.id === updatedProj.id);
    setProjects(prev => prev.map(p => p.id === updatedProj.id ? updatedProj : p));
    if (prevProj) {
      void updateProjectAtomic(
        updatedProj.id,
        (latest) => computeAtomicProjectPatch(prevProj, updatedProj, latest),
        prevProj
      );
    } else {
      saveItem('projects', updatedProj);
    }
    verifyMarkChanged();
    if (logParams) {
      logActivity(
        logParams.type as any,
        logParams.action,
        updatedProj.id,
        updatedProj.name,
        logParams.asmName,
        logParams.task,
        logParams.oldP,
        logParams.newP
      );
    }
  };

  const masterData = useMasterData(!!fbUser && !!currentUser && !!auth.currentUser);
  const orgSettingsHook = useOrgSettings(!!fbUser && !!currentUser && !!auth.currentUser);
  const { orgSettings, saveSettings, applyTemplate } = orgSettingsHook;

  useEffect(() => {
    useAppStore.getState().setOrgSettings(orgSettings);
    if (orgSettings?.accentPreset) {
      useUIStore.getState().setAccentPreset(orgSettings.accentPreset);
    }
    if (orgSettings?.companyName) {
      document.title = `${orgSettings.companyName} - Project Tracking Console`;
    }
  }, [orgSettings]);

  // Setup sub-hooks and project contexts
  const projectsHook = useProjects(logActivity, verifyMarkChanged, setDeleteConfirm, masterData.ensureEntry, bomTemplates);
  const { projects, setProjects } = projectsHook;

  const employeesHook = useEmployees(verifyMarkChanged, setDeleteConfirm);
  const { employees, setEmployees } = employeesHook;

  const [gaBackfillDone, setGaBackfillDone] = useState(false);

  useEffect(() => {
    // Only run GA backfill after Firebase Auth is fully initialized to avoid unauthenticated permission-denied errors
    if (gaBackfillDone || projects.length === 0 || !masterData.entries || !fbUser || !currentUser || !auth.currentUser) return;
    const existingGaValues = new Set(
      masterData.entries
        .filter(e => e.category === 'gaNumber')
        .map(e => e.value.toUpperCase())
    );
    const uniqueGaNumbers = new Set<string>(
      projects
        .map(p => p.gaNumber?.trim().toUpperCase())
        .filter((g): g is string => !!g && !existingGaValues.has(g))
    );
    if (uniqueGaNumbers.size > 0) {
      Promise.all(
        Array.from(uniqueGaNumbers).map(ga =>
          masterData.ensureEntry('gaNumber', ga).catch(() => {})
        )
      ).then(() => setGaBackfillDone(true));
    } else {
      setGaBackfillDone(true);
    }
  }, [projects, masterData.entries, gaBackfillDone, fbUser, currentUser]);

  const handleMarkExEmployee = async (id: string, resignDate: string, resignReason: string) => {
    setEmployees(prev => prev.map(e => {
      if (e.id === id) {
        return { ...e, isExEmployee: true, resignDate, resignReason };
      }
      return e;
    }));
    await saveItem('employees', { id, isExEmployee: true, resignDate, resignReason });
    verifyMarkChanged();
  };

  const handleReinstateEmployee = async (id: string) => {
    setEmployees(prev => prev.map(e => {
      if (e.id === id) {
        const copy = { ...e };
        copy.isExEmployee = false;
        copy.resignDate = '';
        copy.resignReason = '';
        return copy;
      }
      return e;
    }));
    await saveItem('employees', { id, isExEmployee: false, resignDate: '', resignReason: '' });
    verifyMarkChanged();
  };

  const handleBulkUpdateEmployees = async (ids: string[], updates: Partial<Employee>) => {
    const idSet = new Set(ids);
    const updatedList: Employee[] = employees
      .filter(e => idSet.has(e.id))
      .map(e => ({ ...e, ...updates }));

    setEmployees(prev => prev.map(e => idSet.has(e.id) ? { ...e, ...updates } : e));

    if (updatedList.length > 0) {
      await saveBatch('employees', updatedList);
    }
    verifyMarkChanged();
    logActivity(
      'project_edit',
      `Performed bulk update for ${ids.length} personnel: ${Object.keys(updates).map(k => `${k}=${(updates as any)[k]}`).join(', ')}`
    );
  };

  const timesheetsHook = useTimesheets(verifyMarkChanged, setDeleteConfirm);
  const { timesheets, setTimesheets } = timesheetsHook;

  // Global quick-action event listeners (e.g. from Command Palette)
  useEffect(() => {
    const onOpenBulkTimesheet = () => {
      timesheetsHook.openTimesheetBulkAdd();
    };
    const onOpenNewProject = () => {
      projectsHook.openAddProject();
    };
    window.addEventListener('open-bulk-timesheet', onOpenBulkTimesheet);
    window.addEventListener('open-new-project', onOpenNewProject);
    return () => {
      window.removeEventListener('open-bulk-timesheet', onOpenBulkTimesheet);
      window.removeEventListener('open-new-project', onOpenNewProject);
    };
  }, [timesheetsHook.openTimesheetBulkAdd, projectsHook.openAddProject]);

  // QR Deep Link State & Handlers
  const [qrProjectId, setQrProjectId] = useState<string | null>(null);
  const storeQrProjectId = useUIStore((s) => s.qrProjectId);
  const storeCloseQrPanel = useUIStore((s) => s.closeQrPanel);
  const activeQrProjectId = qrProjectId || storeQrProjectId;

  // 1. Immediately cache deep link to sessionStorage if present in URL (survives login redirect/session establishment)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const params = new URLSearchParams(window.location.search);
      const pid = params.get('projectId');
      const mode = params.get('mode');
      if (pid && mode === 'qr') {
        sessionStorage.setItem('pending_qr_projectId', pid);
      }
    } catch {}
  }, []);

  // 2. When currentUser is ready and projects are loaded, process pending QR deep link
  useEffect(() => {
    if (!currentUser || projects.length === 0) return;

    let targetId: string | null = null;
    const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const urlPid = params?.get('projectId');
    const urlMode = params?.get('mode');

    if (urlPid && urlMode === 'qr') {
      targetId = urlPid;
    } else if (typeof window !== 'undefined') {
      try {
        targetId = sessionStorage.getItem('pending_qr_projectId');
      } catch {}
    }

    if (!targetId) return;

    const targetIdClean = targetId.trim().toLowerCase();
    const matchedProject = projects.find(
      (p) => p.id.toLowerCase() === targetIdClean || (p.client && p.client.toLowerCase() === targetIdClean)
    );

    if (matchedProject) {
      setQrProjectId(matchedProject.id);
      try {
        sessionStorage.removeItem('pending_qr_projectId');
      } catch {}

      // Clean query parameters to avoid loop on refresh
      if (typeof window !== 'undefined' && window.history?.replaceState) {
        const url = new URL(window.location.href);
        url.searchParams.delete('projectId');
        url.searchParams.delete('mode');
        window.history.replaceState({}, document.title, url.pathname + (url.search ? url.search : ''));
      }
    }
  }, [currentUser, projects]);

  const handleSaveTimesheetEntry = async (entry: Partial<TimesheetEntry>) => {
    const today = entry.date || getLocalDateStr();
    const targetWo = (entry.workOrder || '').trim().toLowerCase();
    const targetTaskId = (entry.taskId || '').trim();

    // Honor multi-WO & Task: check if entry already exists for date + empId + workOrder + taskId
    const existing = timesheets.find(
      (x) =>
        x.date === today &&
        x.empId === entry.empId &&
        (x.workOrder || '').trim().toLowerCase() === targetWo &&
        (targetTaskId ? (x.taskId || '').trim() === targetTaskId : (!x.taskId || x.taskId.trim() === ''))
    );

    const finalEntry: TimesheetEntry = {
      id: entry.id || (existing ? existing.id : uid()),
      date: today,
      empId: entry.empId!,
      empName: entry.empName || '',
      position: entry.position || '',
      workOrder: entry.workOrder || '',
      category: entry.category || '',
      totalHours: Number(entry.totalHours) || 8,
      status: (entry.status as any) || 'present',
      desc: entry.desc || '',
      assemblyId: entry.assemblyId,
      assemblyName: entry.assemblyName,
      taskId: entry.taskId,
      taskName: entry.taskName,
      projectId: entry.projectId
    };

    setTimesheets((prev) => {
      const idx = prev.findIndex((x) => x.id === finalEntry.id);
      if (idx > -1) {
        const copy = [...prev];
        copy[idx] = finalEntry;
        return copy;
      }
      return [finalEntry, ...prev];
    });

    await saveItem('timesheets', finalEntry);
    verifyMarkChanged();
    logActivity(
      'project_edit',
      `Timesheet logged via QR for ${finalEntry.empName} (${finalEntry.totalHours}h) on WO ${finalEntry.workOrder}`
    );
  };

  // Track active Firestore subscriptions per user session (core + lazy on-demand)
  const listenerUnsubsRef = useRef<Map<string, () => void>>(new Map());
  const sessionSyncKeyRef = useRef<string | null>(null);

  const subscribeCollection = (
    colName: string,
    storeSetter: (data: any[]) => void,
    queryFn?: (colRef: CollectionReference) => Query
  ) => {
    if (listenerUnsubsRef.current.has(colName)) return;
    const colRef = collection(db, colName);
    const q = queryFn ? queryFn(colRef) : colRef;
    const unsub = onSnapshot(q, (snapshot) => {
      const list: any[] = [];
      const seenIds = new Set<string>();
      snapshot.forEach((d) => {
        const data = d.data();
        // Filter out UID mapping documents from the users collection
        if (colName === 'users' && d.id !== data.id) {
          return;
        }
        const itemId = data.id || d.id;
        if (itemId && seenIds.has(itemId)) {
          return;
        }
        if (itemId) {
          seenIds.add(itemId);
        }
        list.push(data);
      });
      // Guard against temporary empty snapshot wiping live projects cache
      if (colName === 'projects' && list.length === 0) {
        const currentProjs = useAppStore.getState().projects;
        if (currentProjs && currentProjs.length > 0) {
          return;
        }
      }
      // Merge live head with any older paginated/date-range records already loaded
      const finalList = applyLiveHeadSnapshot(colName, list, snapshot.docs);
      storeSetter(finalList);
    }, (error) => {
      console.error(`Firestore real-time error on ${colName}:`, error);
      handleFirestoreError(error, OperationType.LIST, colName);
    });
    listenerUnsubsRef.current.set(colName, unsub);
  };

  // Clear legacy heavy localStorage collection caches once (IndexedDB handles offline persistence)
  useEffect(() => {
    try {
      [
        'epc_projects_cache_v1',
        'epc_employees_cache_v1',
        'epc_timesheets_cache_v1',
        'epc_materials_cache_v1',
        'austin_projects_cache_v1',
        'austin_employees_cache_v1',
        'austin_timesheets_cache_v1',
      ].forEach((k) => localStorage.removeItem(k));
    } catch {}
  }, []);

  // Core Firestore Real-time Syncer — bound to primitive IDs/role so profile updates never re-subscribe all collections
  const currentUserId = currentUser?.id || '';
  const currentUserRole = currentUser?.role || '';
  const fbUserUid = fbUser?.uid || '';

  useEffect(() => {
    let active = true;

    const teardownAll = () => {
      listenerUnsubsRef.current.forEach((unsub) => unsub());
      listenerUnsubsRef.current.clear();
      sessionSyncKeyRef.current = null;
      resetAllPagination();
    };

    if (!fbUserUid || !currentUserId || !auth.currentUser) {
      teardownAll();
      return;
    }

    const nextKey = `${fbUserUid}:${currentUserId}:${currentUserRole}`;
    if (sessionSyncKeyRef.current && sessionSyncKeyRef.current !== nextKey) {
      teardownAll();
    }
    sessionSyncKeyRef.current = nextKey;

    const setupCoreSync = async () => {
      const isOnline = typeof window !== 'undefined' ? window.navigator.onLine : true;

      try {
        let isSeeded = true;
        if (isOnline) {
          const initDocRef = doc(db, 'system_config', 'status');
          let initDocSnap: any = null;
          try {
            initDocSnap = await getDoc(initDocRef);
          } catch (error) {
            console.warn('Could not read system_config/status:', error);
          }

          isSeeded = Boolean(initDocSnap && initDocSnap.exists() && initDocSnap.data()?.seeded);
          if (!active) return;

          if (!isSeeded && currentUserRole === 'admin') {
            const defUsers = await DEFAULT_USERS();
            const seedPromises = [
              ...DEFAULT_PROJECTS.map(item => setDoc(doc(db, 'projects', item.id), item)),
              ...DEFAULT_EMPLOYEES.map(item => setDoc(doc(db, 'employees', item.id), item)),
              ...DEFAULT_TIMESHEETS.map(item => setDoc(doc(db, 'timesheets', item.id), item)),
              ...DEFAULT_ACTIVITIES.map(item => setDoc(doc(db, 'activities', item.id), item)),
              ...DEFAULT_PROBLEM_REPORTS.map(item => setDoc(doc(db, 'problemReports', item.id), item)),
              ...DEFAULT_INSPECTION_REQUESTS.map(item => setDoc(doc(db, 'inspections', item.id), item)),
              ...DEFAULT_WIRE_LOGS.map(item => setDoc(doc(db, 'wireLogs', item.id), item)),
              ...defUsers.map(item => setDoc(doc(db, 'users', item.id), item)),
            ];
            try {
              await Promise.all(seedPromises);
              await setDoc(initDocRef, { seeded: true });
            } catch (error) {
              handleFirestoreError(error, OperationType.WRITE, 'bootstrap_seeding');
            }
          }
        }

        if (!active) return;

        const store = useAppStore.getState();
        subscribeCollection('projects', store.setProjects);
        subscribeCollection('employees', store.setEmployees);
        subscribeCollection('timesheets', store.setTimesheets, (colRef) =>
          query(colRef, orderBy('date', 'desc'), limit(600))
        );
        subscribeCollection('activities', store.setActivities, (colRef) =>
          query(colRef, orderBy('ts', 'desc'), limit(60))
        );
        if (currentUserRole === 'admin') {
          subscribeCollection('users', setUsers);
        }
      } catch (err) {
        console.error('Firestore core setup sync error:', err);
      }
    };

    void setupCoreSync();

    return () => {
      active = false;
      teardownAll();
    };
  }, [currentUserId, currentUserRole, fbUserUid]);

  // Lazy On-Demand Collection Subscriptions: only fetch secondary collections when a tab that uses them is opened.
  // Once subscribed, each listener stays active in Zustand for the session so returning to the tab is instant.
  useEffect(() => {
    if (!fbUserUid || !currentUserId || !auth.currentUser) return;
    const store = useAppStore.getState();
    const tab = activeTab;

    const needsProblemReports = [
      'dash', 'dailyreport', 'focus', 'focus24', 'shopfloor', 'qrstation',
      'progress', 'projects', 'schedule', 'gantt', 'timeline', 'risk', 'scheduling-risk', 'ai'
    ].includes(tab);
    const needsInspections = [
      'dash', 'dailyreport', 'inspections', 'qc', 'shopfloor', 'qrstation',
      'progress', 'projects', 'schedule', 'gantt', 'timeline', 'ai'
    ].includes(tab);
    const needsMaterials = [
      'dash', 'dailyreport', 'materials', 'warehouse', 'consumable', 'kpi',
      'matprocessing', 'matkiosk', 'processing', 'bom', 'engineering',
      'shopfloor', 'qrstation', 'projects', 'ai'
    ].includes(tab);
    const needsMaterialRequests = [
      'dash', 'dailyreport', 'materials', 'warehouse', 'consumable', 'kpi',
      'matprocessing', 'matkiosk', 'processing', 'bom', 'engineering',
      'shopfloor', 'inspections', 'ai'
    ].includes(tab);
    const needsConsumptionLogs = [
      'dash', 'dailyreport', 'materials', 'warehouse', 'consumable', 'kpi',
      'matprocessing', 'matkiosk', 'processing', 'manpower', 'timesheet', 'reports', 'ai'
    ].includes(tab);
    const needsWireLogs = [
      'dash', 'dailyreport', 'materials', 'warehouse', 'consumable', 'kpi',
      'manpower', 'timesheet', 'reports', 'ai'
    ].includes(tab);
    const needsDrawings = [
      'drawings', 'bom', 'engineering', 'matprocessing', 'matkiosk',
      'processing', 'inspections', 'qc', 'projects', 'shopfloor', 'qrstation'
    ].includes(tab);
    const needsBomTemplates = [
      'bom', 'engineering', 'drawings', 'matprocessing', 'matkiosk',
      'processing', 'projects', 'schedule', 'gantt', 'timeline'
    ].includes(tab);

    if (needsProblemReports) {
      subscribeCollection('problemReports', store.setProblemReports, (colRef) =>
        query(colRef, orderBy('date', 'desc'), limit(150))
      );
    }
    if (needsInspections) {
      subscribeCollection('inspections', store.setInspections, (colRef) =>
        query(colRef, orderBy('requestedDate', 'desc'), limit(350))
      );
    }
    if (needsMaterials) {
      subscribeCollection('materials', store.setMaterials);
    }
    if (needsMaterialRequests) {
      subscribeCollection('materialRequests', store.setMaterialRequests, (colRef) =>
        query(colRef, orderBy('requestedDate', 'desc'), limit(350))
      );
    }
    if (needsConsumptionLogs) {
      subscribeCollection('consumptionLogs', store.setConsumptionLogs, (colRef) =>
        query(colRef, orderBy('date', 'desc'), limit(250))
      );
    }
    if (needsWireLogs) {
      subscribeCollection('wireLogs', store.setWireLogs, (colRef) =>
        query(colRef, orderBy('date', 'desc'), limit(200))
      );
    }
    if (needsDrawings) {
      subscribeCollection('drawings', store.setDrawings);
    }
    if (needsBomTemplates) {
      subscribeCollection('bomTemplates', store.setBomTemplates);
    }
  }, [activeTab, currentUserId, currentUserRole, fbUserUid]);

  // Synchronize currentUser details when roles or permissions change dynamically
  useEffect(() => {
    if (currentUser && users.length > 0) {
      const match = users.find(u => u.id === currentUser.id);
      if (match) {
        const hasRoleChanged = currentUser.role !== match.role;
        const hasPermissionsChanged = JSON.stringify(currentUser.allowedPermissions || {}) !== JSON.stringify(match.allowedPermissions || {});
        const hasFeaturesChanged = JSON.stringify(currentUser.allowedFeatures || []) !== JSON.stringify(match.allowedFeatures || []);
        const hasNameChanged = currentUser.name !== match.name;

        if (hasRoleChanged || hasPermissionsChanged || hasFeaturesChanged || hasNameChanged) {
          const updated = {
            ...currentUser,
            name: match.name,
            role: match.role,
            allowedPermissions: match.allowedPermissions || {},
            allowedFeatures: match.allowedFeatures || []
          };
          setCurrentUser(updated);
          try {
            sessionStorage.setItem('w2proj_session_v1', JSON.stringify(updated));
          } catch {}

          // Also update the /users/{firebaseUser.uid} mapping in Firestore in real time if online and authenticated
          const isOnline = typeof window !== 'undefined' ? window.navigator.onLine : true;
          if (fbUser && auth.currentUser && auth.currentUser.uid === fbUser.uid && isOnline && fbUser.uid !== currentUser.id) {
            const uidDocRef = doc(db, 'users', fbUser.uid);
            setDoc(uidDocRef, cleanFirestoreData({
              ...updated,
              id: currentUser.id,
              uid: fbUser.uid
            })).catch(e => console.warn("Failed to sync real-time UID document:", e));
          }
        }
      }
    }
  }, [users, currentUser, fbUser, setCurrentUser]);

  // Handlers for Focus24, Inspections, and WireLogs
  const handleAddProblemReport = async (report: Omit<ProblemReport, 'id' | 'date'>) => {
    const newReport: ProblemReport = { ...report, id: 'rep_' + uid(), date: getLocalDateStr() };
    setProblemReports(prev => [newReport, ...prev]);
    verifyMarkChanged();
    logActivity('task_add', `Reported floor impediment: ${report.category}`, report.projectId, report.projectName, undefined, undefined, undefined, undefined, `Department: ${report.assignedPosition}. Desc: ${report.description}`);
    
    await saveItem('problemReports', newReport);
  };

  const handleUpdateProblemStatus = async (id: string, status: 'Open' | 'Resolved', resolutionNote?: string) => {
    const target = problemReports.find(r => r.id === id);
    if (!target) return;

    const updatedReport: ProblemReport = {
      ...target,
      status,
      resolutionNote: status === 'Resolved' ? resolutionNote : undefined,
      resolvedAt: status === 'Resolved' ? getLocalDateStr() : undefined,
      resolvedBy: status === 'Resolved' ? (currentUser?.name || 'System') : undefined
    };

    setProblemReports(prev => prev.map(r => (r.id === id ? updatedReport : r)));
    verifyMarkChanged();
    logActivity(
      'task_toggle',
      `Changed problem status to ${status}`,
      target.projectId,
      target.projectName,
      undefined,
      undefined,
      undefined,
      undefined,
      status === 'Resolved' ? `Resolution: ${resolutionNote}` : 'Re-opened case'
    );

    await saveItem('problemReports', updatedReport);
  };

  const handleDeleteProblemReport = async (id: string) => {
    const target = problemReports.find(x => x.id === id);
    setProblemReports(prev => prev.filter(r => r.id !== id));
    verifyMarkChanged();
    if (target) {
      logActivity('task_delete', `Deleted problem report: ${target.category}`, target.projectId, target.projectName, undefined, undefined, undefined, undefined, target.description);
    }

    await removeItem('problemReports', id);
  };

  const handleAddInspection = async (ins: Omit<InspectionRequest, 'id' | 'rfiNo'>) => {
    try {
      const counterDocRef = doc(db, 'system_config', 'counters');
      const newInsId = 'ins_' + uid();
      const yrCode = new Date().getFullYear();

      const rfiNo = await runTransaction(db, async (transaction) => {
        const counterSnap = await transaction.get(counterDocRef);
        let nextCount = 1;

        if (counterSnap.exists()) {
          const data = counterSnap.data();
          if (typeof data?.rfiCounter === 'number') {
            nextCount = data.rfiCounter + 1;
          } else {
            nextCount = inspections.length + 1;
          }
        } else {
          nextCount = inspections.length + 1;
        }

        const calculatedRfiNo = `RFI-${yrCode}-${String(nextCount).padStart(3, '0')}`;
        const newIns: InspectionRequest = { ...ins, id: newInsId, rfiNo: calculatedRfiNo };

        // 1. Update counter
        transaction.set(counterDocRef, { rfiCounter: nextCount }, { merge: true });

        // 2. Write new inspection
        transaction.set(doc(db, 'inspections', newInsId), newIns);

        return calculatedRfiNo;
      });

      const finalIns: InspectionRequest = { ...ins, id: newInsId, rfiNo };
      setInspections(prev => [finalIns, ...prev]);
      verifyMarkChanged();
      logActivity('assembly_add', `Submitted inspection request ${finalIns.rfiNo} (${finalIns.inspectionType})`, finalIns.projectId, finalIns.projectName, finalIns.assemblyName, undefined, undefined, undefined, `Requested target date is ${finalIns.targetDate}. Remarks: ${finalIns.rcomments || 'None'}`);

    } catch (err) {
      console.error("Failed to add inspection with transaction:", err);
    }
  };

  const handleUpdateInspectionStatus = async (id: string, status: InspectionRequest['status'], comments?: string, assignedInspector?: string, punchList?: string) => {
    const targetIns = inspections.find(ins => ins.id === id);
    if (!targetIns) return;

    const updatedIns: InspectionRequest = {
      ...targetIns,
      status,
      comments: comments || targetIns.comments,
      assignedInspector: assignedInspector || targetIns.assignedInspector,
      punchList: punchList !== undefined ? punchList : targetIns.punchList,
      inspectedDate: getLocalDateStr(),
      inspectedBy: assignedInspector || currentUser?.name || 'QC Inspector'
    };

    setInspections(prev => prev.map(ins => (ins.id === id ? updatedIns : ins)));
    verifyMarkChanged();
    const isApprove = status === 'Approved';
    logActivity(
      'assembly_edit',
      isApprove
        ? `Approved inspection request ${targetIns.rfiNo} (${targetIns.inspectionType})`
        : `Issued rework punchlist for ${targetIns.rfiNo} (${targetIns.inspectionType})`,
      targetIns.projectId,
      targetIns.projectName,
      targetIns.assemblyName,
      undefined,
      undefined,
      undefined,
      comments
    );

    await saveItem('inspections', updatedIns);
  };

  const handleDeleteInspection = async (id: string) => {
    const target = inspections.find(ins => ins.id === id);
    setInspections(prev => prev.filter(ins => ins.id !== id));
    removeOlderCachedDoc('inspections', id);
    verifyMarkChanged();
    if (target) {
      logActivity('assembly_delete', `Deleted inspection request record ${target.rfiNo}`, target.projectId, target.projectName, target.assemblyName, undefined, undefined, undefined);
    }

    await removeItem('inspections', id);
  };

  const handleAddWireLog = async (log: Omit<WireLog, 'id'>) => {
    const newLog: WireLog = { ...log, id: 'wl_' + uid() };
    setWireLogs(prev => [newLog, ...prev]);
    verifyMarkChanged();
    logActivity('assembly_progress', `Logged daily wire taken: ${newLog.amountKg} kg for ${newLog.welderName}`, newLog.projectId, newLog.projectName, newLog.assemblyName, undefined, undefined, undefined, newLog.notes || `Daily wire consumables logged.`);

    await saveItem('wireLogs', newLog);
  };

  const handleDeleteWireLog = async (id: string) => {
    const target = wireLogs.find(l => l.id === id);
    if (!target) return;
    setWireLogs(prev => prev.filter(l => l.id !== id));
    verifyMarkChanged();
    logActivity('assembly_progress', `Deleted wire log entry: ${target.amountKg} kg taken by ${target.welderName}`, target.projectId, target.projectName, target.assemblyName, undefined, undefined, undefined, `Logs historical revision by user: ${currentUser?.name || 'Authorized user'}`);

    await removeItem('wireLogs', id);
  };

  const handleAddMaterial = async (item: Omit<MaterialItem, 'id' | 'createdAt' | 'updatedAt'>) => {
    const now = new Date().toISOString();
    const newItem: MaterialItem = { ...item, id: 'mat_' + uid(), createdAt: now, updatedAt: now };
    setMaterials(prev => [newItem, ...prev]);
    verifyMarkChanged();
    await saveItem('materials', newItem);
  };

  const handleUpdateMaterialStock = async (id: string, newStock: number) => {
    await handleUpdateMaterial(id, { currentStock: newStock });
  };

  const handleUpdateMaterial = async (id: string, updates: Partial<MaterialItem>) => {
    const now = new Date().toISOString();
    setMaterials(prev => prev.map(m => m.id === id ? { ...m, ...updates, updatedAt: now } : m));
    verifyMarkChanged();
    await saveItem('materials', { id, ...updates, updatedAt: now });
  };

  const handleDeleteMaterial = async (id: string) => {
    setMaterials(prev => prev.filter(m => m.id !== id));
    verifyMarkChanged();
    await removeItem('materials', id);
  };

  const handleAddMaterialRequest = async (mr: Omit<MaterialRequest, 'id' | 'mrNo'>) => {
    try {
      const counterDocRef = doc(db, 'system_config', 'counters');
      const newMrId = 'mr_' + uid();
      const yrCode = new Date().getFullYear();
      const mrNo = await runTransaction(db, async (transaction) => {
        const snap = await transaction.get(counterDocRef);
        const data = snap.exists() ? snap.data() : {};
        const next = (data.mrCounter || 0) + 1;
        transaction.set(counterDocRef, { ...data, mrCounter: next }, { merge: true });
        return `MR-${yrCode}-${String(next).padStart(3, '0')}`;
      });
      const newMr: MaterialRequest = { ...mr, id: newMrId, mrNo };
      setMaterialRequests(prev => [newMr, ...prev]);
      verifyMarkChanged();
      await saveItem('materialRequests', newMr);
    } catch (err) {
      console.error('Failed to create MR:', err);
    }
  };

  const handleUpdateMaterialRequestStatus = async (
    id: string,
    status: 'Draft' | 'Submitted' | 'Approved' | 'Issued' | 'Rejected',
    extra?: { approvedBy?: string; rejectedReason?: string; issuedBy?: string }
  ) => {
    const now = getLocalDateStr();
    const existingMr = materialRequests.find(r => r.id === id);
    const alreadyIssued = existingMr?.status === 'Issued';

    // Auto-reduce stock and create consumption log entries only on the first transition to Issued
    if (status === 'Issued' && existingMr && !alreadyIssued) {
      const matIdSet = new Set(materials.map(m => m.id));
      const fallbackStockMap = new Map(materials.map(m => [m.id, m.currentStock]));
      const deltaMap = new Map<string, number>();

      for (const item of existingMr.items) {
        const qtyToIssue = item.qtyIssued ?? item.qtyRequested;
        if (item.materialId && item.materialId !== 'wire' && matIdSet.has(item.materialId)) {
          deltaMap.set(item.materialId, (deltaMap.get(item.materialId) || 0) - qtyToIssue);
        }

        if (item.isWire === true || item.materialId === 'wire') {
          const newWireLog: WireLog = {
            id: 'wl_' + uid(),
            date: now,
            welderId: existingMr.forEmployeeId || existingMr.requestedById,
            welderName: existingMr.forEmployeeName || existingMr.requestedBy,
            welderPosition: existingMr.forEmployeePosition,
            projectId: existingMr.projectId,
            projectName: existingMr.projectName,
            assemblyId: existingMr.assemblyId || '',
            assemblyName: existingMr.assemblyName || '',
            amountKg: qtyToIssue,
            notes: `Issued from ${existingMr.mrNo}`,
          };
          setWireLogs(prev => [newWireLog, ...prev]);
          await saveItem('wireLogs', newWireLog);
        } else {
          const mat = materials.find(m => m.id === item.materialId);
          const newLog: MaterialConsumptionLog = {
            id: 'cl_' + uid(),
            date: now,
            materialId: item.materialId,
            materialName: item.materialName,
            unit: item.unit,
            qtyUsed: qtyToIssue,
            projectId: existingMr.projectId,
            projectName: existingMr.projectName,
            assemblyId: existingMr.assemblyId || '',
            assemblyName: existingMr.assemblyName || '',
            employeeId: existingMr.forEmployeeId || existingMr.requestedById,
            employeeName: existingMr.forEmployeeName || existingMr.requestedBy,
            employeePosition: existingMr.forEmployeePosition,
            category: (item as any).category || mat?.category || 'Welding Consumable',
            issuedBy: extra?.issuedBy || currentUser?.name || 'System',
            mrId: existingMr.id,
            mrNo: existingMr.mrNo,
            notes: `Auto-issued from MR: ${existingMr.mrNo}`,
          };
          setConsumptionLogs(prev => [newLog, ...prev]);
          await saveItem('consumptionLogs', newLog);
        }
      }

      if (deltaMap.size > 0) {
        const adjustments = Array.from(deltaMap.entries()).map(([materialId, delta]) => ({
          materialId,
          delta,
        }));
        const txResults = await adjustMaterialStocksAtomic(adjustments, fallbackStockMap);
        if (txResults.length > 0) {
          const committedMap = new Map(txResults.map(r => [r.materialId, r.nextStock]));
          const nowIso = new Date().toISOString();
          setMaterials(prev =>
            prev.map(m =>
              committedMap.has(m.id)
                ? { ...m, currentStock: committedMap.get(m.id)!, updatedAt: nowIso }
                : m
            )
          );
        }
      }
    }

    setMaterialRequests(prev => prev.map(mr => {
      if (mr.id !== id) return mr;
      return {
        ...mr,
        status,
        approvedBy: extra?.approvedBy || mr.approvedBy,
        approvedDate: status === 'Approved' ? now : mr.approvedDate,
        rejectedReason: extra?.rejectedReason || mr.rejectedReason,
        issuedBy: extra?.issuedBy || mr.issuedBy,
        issuedDate: status === 'Issued' ? (mr.issuedDate || now) : mr.issuedDate,
      };
    }));
    verifyMarkChanged();
    await saveItem(
      'materialRequests',
      cleanFirestoreData({
        id,
        status,
        ...extra,
        ...(status === 'Approved' ? { approvedDate: now } : {}),
        ...(status === 'Issued' ? { issuedDate: existingMr?.issuedDate || now } : {}),
      })
    );
  };

  const handleDeleteMaterialRequest = async (id: string) => {
    setMaterialRequests(prev => prev.filter(mr => mr.id !== id));
    removeOlderCachedDoc('materialRequests', id);
    verifyMarkChanged();
    await removeItem('materialRequests', id);
  };

  const handleAddConsumptionLog = async (log: Omit<MaterialConsumptionLog, 'id'>) => {
    const newLog: MaterialConsumptionLog = { ...log, id: 'cl_' + uid() };
    setConsumptionLogs(prev => [newLog, ...prev]);
    const targetMat = materials.find(m => m.id === log.materialId);
    if (targetMat) {
      const txRes = await updateMaterialStockAtomic(
        log.materialId,
        -log.qtyUsed,
        undefined,
        targetMat.currentStock
      );
      if (txRes) {
        const nowIso = new Date().toISOString();
        setMaterials(prev =>
          prev.map(m =>
            m.id === log.materialId ? { ...m, currentStock: txRes.nextStock, updatedAt: nowIso } : m
          )
        );
      }
    }
    verifyMarkChanged();
    await saveItem('consumptionLogs', newLog);
  };

  const handleDeleteConsumptionLog = async (id: string) => {
    const target = consumptionLogs.find(l => l.id === id);
    if (!target) return;
    setConsumptionLogs(prev => prev.filter(l => l.id !== id));
    verifyMarkChanged();
    logActivity('assembly_progress' as any, `Deleted consumption log entry: ${target.qtyUsed} ${target.unit} of ${target.materialName}`, target.projectId, target.projectName, target.assemblyName, undefined, undefined, undefined, `Logs historical revision by user: ${currentUser?.name || 'Authorized user'}`);
    await removeItem('consumptionLogs', id);
  };

  const handleAddMaterialProcessing = async (
    projectId: string,
    itemOrItems: Omit<MaterialProcessing, 'id' | 'createdAt' | 'updatedAt'> | Omit<MaterialProcessing, 'id' | 'createdAt' | 'updatedAt'>[]
  ) => {
    const rawItems = Array.isArray(itemOrItems) ? itemOrItems : [itemOrItems];
    if (rawItems.length === 0) return;

    let proj = projects.find(p => p.id === projectId);
    if (!proj && rawItems[0]?.projectId) {
      proj = projects.find(p => p.id === rawItems[0].projectId);
    }
    if (!proj && rawItems[0]?.gaNumber) {
      const cleanGa = (rawItems[0].gaNumber || '').trim().toUpperCase();
      proj = projects.find(p => p.gaNumber && (p.gaNumber || '').trim().toUpperCase() === cleanGa);
    }
    if (!proj && projects.length > 0) {
      proj = projects[0];
    }
    if (!proj) return;

    const targetProjectId = proj.id;
    const now = new Date().toISOString();
    let workingMaterials = [...materials];
    const logsToPersist: MaterialConsumptionLog[] = [];
    const createdMatDocs: MaterialItem[] = [];
    const stockDeltaMap = new Map<string, { delta: number; extraUpdates: Record<string, any> }>();
    const fallbackStockMap = new Map(materials.map(m => [m.id, m.currentStock]));

    const addStockDelta = (matId: string, delta: number, extraUpdates?: Record<string, any>) => {
      const existing = stockDeltaMap.get(matId);
      if (existing) {
        existing.delta += delta;
        if (extraUpdates) existing.extraUpdates = { ...existing.extraUpdates, ...extraUpdates };
      } else {
        stockDeltaMap.set(matId, { delta, extraUpdates: extraUpdates ? { ...extraUpdates } : {} });
      }
    };

    const createdItems: MaterialProcessing[] = rawItems.map((item, idx) => {
      let draftItem: MaterialProcessing = {
        ...item,
        id: 'mp_' + uid() + '_' + idx,
        projectId: targetProjectId,
        projectName: proj!.client || proj!.name,
        gaNumber: item.gaNumber || proj!.gaNumber || '',
        createdBy: item.createdBy || currentUser?.name || 'System',
        createdAt: now,
        updatedAt: now,
      };

      // Optional raw plate/bar auto-deduction if added with started stages
      const rawRes = resolveRawDeductionOnProcessingStart(
        draftItem,
        workingMaterials,
        proj,
        currentUser?.name || 'Material Processing'
      );
      if (rawRes.shouldDeduct && rawRes.updatedMaterial) {
        draftItem = rawRes.updatedMp;
        const prevMat = workingMaterials.find(m => m.id === rawRes.updatedMaterial!.id);
        const delta = rawRes.updatedMaterial.currentStock - (prevMat?.currentStock ?? 0);
        workingMaterials = workingMaterials.map(m =>
          m.id === rawRes.updatedMaterial!.id ? rawRes.updatedMaterial! : m
        );
        addStockDelta(rawRes.updatedMaterial.id, delta, { updatedAt: rawRes.updatedMaterial.updatedAt });
        if (rawRes.logEntry) logsToPersist.push(rawRes.logEntry);
      }

      // Scoped warehouse auto-stocking if added at 100% and stockingMode !== 'wip_only'
      const stockRes = resolveStockTransitionOnProcessingUpdate(undefined, draftItem, workingMaterials, proj);
      draftItem = stockRes.updatedMp;
      if (stockRes.materialMutation.type === 'create') {
        const createdMat = stockRes.materialMutation.item;
        workingMaterials = [createdMat, ...workingMaterials];
        createdMatDocs.push(createdMat);
      } else if (stockRes.materialMutation.type === 'update') {
        const mut = stockRes.materialMutation;
        const prevMat = workingMaterials.find(m => m.id === mut.id);
        const delta = mut.nextStock - (prevMat?.currentStock ?? 0);
        workingMaterials = workingMaterials.map(m =>
          m.id === mut.id ? { ...m, currentStock: mut.nextStock, ...mut.updates } : m
        );
        addStockDelta(mut.id, delta, mut.updates);
      }

      return draftItem;
    });

    if (createdMatDocs.length > 0 || stockDeltaMap.size > 0) {
      setMaterials(workingMaterials);
      for (const cm of createdMatDocs) {
        await saveItem('materials', cm);
      }
      if (stockDeltaMap.size > 0) {
        const adjustments = Array.from(stockDeltaMap.entries()).map(([materialId, v]) => ({
          materialId,
          delta: v.delta,
          extraUpdates: v.extraUpdates,
        }));
        const txResults = await adjustMaterialStocksAtomic(adjustments, fallbackStockMap);
        if (txResults.length > 0) {
          const committedMap = new Map(txResults.map(r => [r.materialId, r.nextStock]));
          setMaterials(prev =>
            prev.map(m => (committedMap.has(m.id) ? { ...m, currentStock: committedMap.get(m.id)! } : m))
          );
        }
      }
    }

    if (logsToPersist.length > 0) {
      setConsumptionLogs(prev => [...logsToPersist, ...prev]);
      for (const log of logsToPersist) {
        await saveItem('consumptionLogs', log);
      }
    }

    setProjects(prevProjects =>
      prevProjects.map(p =>
        p.id === targetProjectId
          ? { ...p, materialProcessing: [...createdItems, ...(p.materialProcessing || [])] }
          : p
      )
    );

    const ok = await updateProjectAtomic(
      targetProjectId,
      (latest) => {
        const existingList: MaterialProcessing[] = Array.isArray(latest.materialProcessing)
          ? latest.materialProcessing
          : [];
        const existingIds = new Set(existingList.map(m => m.id));
        const toPrepend = createdItems.filter(c => !existingIds.has(c.id));
        return { materialProcessing: [...toPrepend, ...existingList] };
      },
      proj
    );
    if (ok) {
      logActivity('task_add' as any,
        `Added ${createdItems.length} material processing item(s) → ${proj.client || proj.name}`);
    }

    verifyMarkChanged();
  };

  const handleUpdateProcessingStage = async (
    projectId: string,
    mpId: string,
    stageKey: ProcessingStageKey,
    stageData: Partial<ProcessingStage>
  ) => {
    const now = new Date().toISOString();
    const proj = projects.find(p => p.id === projectId);
    if (!proj) return;
    const currentList = proj.materialProcessing || [];
    const prevItem = currentList.find(mp => mp.id === mpId);
    if (!prevItem) return;

    let updatedMpName = prevItem.materialName || prevItem.description || 'Unnamed Part';
    let updatedItem: MaterialProcessing | null = null;

    const stagedList = currentList.map(mp => {
      if (mp.id !== mpId) return mp;
      const existingStage = mp.stages[stageKey];

      let newPct = stageData.pct ?? existingStage?.pct ?? 0;
      let newStatus = stageData.status ?? existingStage?.status ?? 'pending';

      if (newPct >= 100) {
        newPct = 100;
        if (newStatus !== 'skipped') newStatus = 'done';
      } else if (newStatus === 'done') {
        newPct = 100;
      }

      const updatedStage: ProcessingStage = {
        ...existingStage,
        ...stageData,
        pct: newPct,
        status: newStatus,
      };

      const updatedStages: Partial<Record<ProcessingStageKey, ProcessingStage>> = {
        ...mp.stages,
        [stageKey]: updatedStage
      };

      const rawActiveStages = mp.activeStages && mp.activeStages.length > 0
        ? mp.activeStages
        : (['nesting', 'cnc', 'bending', 'machining'] as ProcessingStageKey[]);

      const expandedActiveStages = Array.from(
        new Set(
          rawActiveStages.flatMap(s => (s as string) === 'nesting_cnc' ? ['nesting', 'cnc'] : [s])
        )
      ) as ProcessingStageKey[];

      if (!expandedActiveStages.includes(stageKey)) {
        expandedActiveStages.push(stageKey);
      }

      const allDone = expandedActiveStages.length > 0 &&
        expandedActiveStages.every(k => {
          const st = updatedStages[k];
          if (!st) return false;
          return st.status === 'done' || st.status === 'skipped' || (st.pct ?? 0) >= 100;
        });

      const activePcts = expandedActiveStages.map(k => {
        const st = updatedStages[k];
        if (!st) return 0;
        if (st.status === 'done' || st.status === 'skipped') return 100;
        return st.pct ?? 0;
      });

      const overallPct = activePcts.length === 0
        ? 0
        : (allDone
            ? 100
            : Math.round(activePcts.reduce((a, b) => a + b, 0) / activePcts.length));

      const isCompleted = overallPct === 100 || allDone;

      const itemAfterStage: MaterialProcessing = {
        ...mp,
        activeStages: expandedActiveStages,
        stages: updatedStages,
        overallPct,
        isCompleted,
        updatedAt: now
      };

      updatedItem = itemAfterStage;
      return itemAfterStage;
    });

    if (!updatedItem) return;
    let workingMaterials = [...materials];
    let itemToSave: MaterialProcessing = updatedItem;

    const stockAdjustments: Array<{ materialId: string; delta: number; extraUpdates?: Record<string, any> }> = [];
    const fallbackStockMap = new Map(materials.map(m => [m.id, m.currentStock]));

    // 1. Optional Raw Material plate deduction when processing starts
    const rawRes = resolveRawDeductionOnProcessingStart(
      itemToSave,
      workingMaterials,
      proj,
      currentUser?.name || stageData.operator || 'Material Processing'
    );
    if (rawRes.shouldDeduct && rawRes.updatedMaterial) {
      itemToSave = rawRes.updatedMp;
      const prevMat = workingMaterials.find(m => m.id === rawRes.updatedMaterial!.id);
      const delta = rawRes.updatedMaterial.currentStock - (prevMat?.currentStock ?? 0);
      workingMaterials = workingMaterials.map(m =>
        m.id === rawRes.updatedMaterial!.id ? rawRes.updatedMaterial! : m
      );
      stockAdjustments.push({
        materialId: rawRes.updatedMaterial.id,
        delta,
        extraUpdates: { updatedAt: rawRes.updatedMaterial.updatedAt },
      });
      if (rawRes.logEntry) {
        setConsumptionLogs(prev => [rawRes.logEntry!, ...prev]);
        await saveItem('consumptionLogs', rawRes.logEntry);
      }
      logActivity(
        'material_edit' as any,
        `Auto-deducted ${rawRes.deductQty} ${rawRes.updatedMaterial.unit} of ${rawRes.updatedMaterial.name} for ${updatedMpName}`
      );
    }

    // 2. Scoped Warehouse Auto-Stocking OR Revert Rollback
    const stockRes = resolveStockTransitionOnProcessingUpdate(prevItem, itemToSave, workingMaterials, proj);
    itemToSave = stockRes.updatedMp;

    if (stockRes.materialMutation.type === 'create') {
      const created = stockRes.materialMutation.item;
      workingMaterials = [created, ...workingMaterials];
      setMaterials(workingMaterials);
      await saveItem('materials', created);
      logActivity(
        'material_add' as any,
        `Created stock item "${created.name}" (${created.currentStock} ${created.unit}) from Material Processing`
      );
    } else if (stockRes.materialMutation.type === 'update') {
      const mut = stockRes.materialMutation;
      const prevMat = workingMaterials.find(m => m.id === mut.id);
      const delta = mut.nextStock - (prevMat?.currentStock ?? 0);
      workingMaterials = workingMaterials.map(m =>
        m.id === mut.id ? { ...m, currentStock: mut.nextStock, ...mut.updates } : m
      );
      setMaterials(workingMaterials);
      stockAdjustments.push({
        materialId: mut.id,
        delta,
        extraUpdates: mut.updates,
      });
      if (!prevItem.isStocked && itemToSave.isStocked) {
        logActivity('material_edit' as any, `Added ${itemToSave.qty} ${itemToSave.unit || 'pcs'} of ${updatedMpName} to Warehouse Stock`);
      } else if (prevItem.isStocked && !itemToSave.isStocked) {
        logActivity('material_edit' as any, `Rolled back Warehouse Stock for reverted item: ${updatedMpName}`);
      }
    } else if (rawRes.shouldDeduct) {
      setMaterials(workingMaterials);
    }

    if (stockAdjustments.length > 0) {
      const txResults = await adjustMaterialStocksAtomic(stockAdjustments, fallbackStockMap);
      if (txResults.length > 0) {
        const committedMap = new Map(txResults.map(r => [r.materialId, r.nextStock]));
        setMaterials(prev =>
          prev.map(m => (committedMap.has(m.id) ? { ...m, currentStock: committedMap.get(m.id)! } : m))
        );
      }
    }

    const finalMPs = stagedList.map(mp => mp.id === mpId ? itemToSave : mp);
    setProjects(prev => prev.map(p => p.id === projectId ? { ...p, materialProcessing: finalMPs } : p));
    verifyMarkChanged();

    const committedMp = itemToSave;
    const ok = await updateProjectAtomic(
      projectId,
      (latest) => {
        const latestList: MaterialProcessing[] = Array.isArray(latest.materialProcessing)
          ? latest.materialProcessing
          : [];
        const exists = latestList.some(mp => mp.id === mpId);
        const nextList = exists
          ? latestList.map(mp => (mp.id === mpId ? committedMp : mp))
          : [committedMp, ...latestList];
        return { materialProcessing: nextList };
      },
      proj
    );
    if (ok) {
      logActivity(
        'task_progress' as any,
        committedMp.isCompleted && !prevItem.isCompleted
          ? `Completed Material Processing: ${updatedMpName} (${committedMp.isStocked ? 'Stocked to Warehouse' : 'WIP Ready'})`
          : `Updated ${stageKey}: ${stageData.pct ?? ''}% — ${updatedMpName}`
      );
    }
  };

  const applyStockRollbackForDeletedMps = async (deletedMps: MaterialProcessing[]) => {
    const adjustments = resolveStockRollbackOnProcessingDelete(deletedMps, materials);
    if (adjustments.length === 0) return;
    const now = new Date().toISOString();
    const fallbackStockMap = new Map(materials.map(m => [m.id, m.currentStock]));
    const adjMap = new Map(adjustments.map(a => [a.materialId, a.nextStock]));
    setMaterials(prev =>
      prev.map(m => adjMap.has(m.id) ? { ...m, currentStock: adjMap.get(m.id)!, updatedAt: now } : m)
    );
    const atomicAdjustments = adjustments.map(adj => ({
      materialId: adj.materialId,
      delta: adj.nextStock - (fallbackStockMap.get(adj.materialId) ?? 0),
    }));
    const txResults = await adjustMaterialStocksAtomic(atomicAdjustments, fallbackStockMap);
    if (txResults.length > 0) {
      const committedMap = new Map(txResults.map(r => [r.materialId, r.nextStock]));
      setMaterials(prev =>
        prev.map(m => (committedMap.has(m.id) ? { ...m, currentStock: committedMap.get(m.id)!, updatedAt: now } : m))
      );
    }
  };

  const handleDeleteMaterialProcessing = async (projectId: string, id: string) => {
    const proj = projects.find(p => p.id === projectId);
    if (!proj) return;
    const currentList = proj.materialProcessing || [];
    const targetMp = currentList.find(m => m.id === id);
    const updatedMPs = currentList.filter(m => m.id !== id);

    setProjects(prev => prev.map(p => p.id === projectId ? { ...p, materialProcessing: updatedMPs } : p));
    verifyMarkChanged();

    if (targetMp) await applyStockRollbackForDeletedMps([targetMp]);
    await updateProjectAtomic(
      projectId,
      (latest) => {
        const latestList: MaterialProcessing[] = Array.isArray(latest.materialProcessing)
          ? latest.materialProcessing
          : [];
        return { materialProcessing: latestList.filter(m => m.id !== id) };
      },
      proj
    );
  };

  const handleDeleteAllMaterialProcessing = async (targetProjectId?: string, itemIdsToDelete?: string[]) => {
    if (itemIdsToDelete && itemIdsToDelete.length > 0) {
      const idSet = new Set(itemIdsToDelete);
      const deletedMps = projects.flatMap(p => (p.materialProcessing || []).filter(mp => idSet.has(mp.id)));
      const updatedProjects = projects.map(p => {
        if (!p.materialProcessing || p.materialProcessing.length === 0) return p;
        const filtered = p.materialProcessing.filter(mp => !idSet.has(mp.id));
        return { ...p, materialProcessing: filtered };
      });
      setProjects(updatedProjects);
      verifyMarkChanged();
      await applyStockRollbackForDeletedMps(deletedMps);
      const changedProjects = updatedProjects.filter((p, idx) => {
        const orig = projects[idx];
        return (orig.materialProcessing?.length || 0) !== (p.materialProcessing?.length || 0);
      });
      for (const p of changedProjects) {
        await updateProjectAtomic(
          p.id,
          (latest) => {
            const latestList: MaterialProcessing[] = Array.isArray(latest.materialProcessing)
              ? latest.materialProcessing
              : [];
            return { materialProcessing: latestList.filter(mp => !idSet.has(mp.id)) };
          },
          projects.find(orig => orig.id === p.id)
        );
      }
      logActivity('task_progress' as any, `Deleted ${itemIdsToDelete.length} Material Processing items`);
    } else if (targetProjectId) {
      const proj = projects.find(p => p.id === targetProjectId);
      if (!proj) return;
      const deletedMps = proj.materialProcessing || [];
      const count = deletedMps.length;
      const updatedProjects = projects.map(p => p.id === targetProjectId ? { ...p, materialProcessing: [] } : p);
      setProjects(updatedProjects);
      verifyMarkChanged();
      try {
        await applyStockRollbackForDeletedMps(deletedMps);
        await updateProjectAtomic(
          targetProjectId,
          () => ({ materialProcessing: [] }),
          proj
        );
        logActivity('task_progress' as any, `Deleted all ${count} Material Processing items in project ${proj.name}`);
      } catch (err) {
        console.error("Error deleting all material processing for project:", err);
        handleFirestoreError(err, OperationType.WRITE, 'projects');
      }
    } else {
      const deletedMps = projects.flatMap(p => p.materialProcessing || []);
      const totalCount = deletedMps.length;
      const updatedProjects = projects.map(p => ({ ...p, materialProcessing: [] }));
      setProjects(updatedProjects);
      verifyMarkChanged();
      try {
        await applyStockRollbackForDeletedMps(deletedMps);
        for (const p of projects) {
          if (p.materialProcessing && p.materialProcessing.length > 0) {
            await updateProjectAtomic(
              p.id,
              () => ({ materialProcessing: [] }),
              p
            );
          }
        }
        logActivity('task_progress' as any, `Deleted all ${totalCount} Material Processing items across all projects`);
      } catch (err) {
        console.error("Error deleting all material processing:", err);
        handleFirestoreError(err, OperationType.WRITE, 'projects');
      }
    }
  };

  const handleSyncBomToProject = async (
    projectId: string,
    bomTemplateId: string,
    stockingMode: 'warehouse' | 'wip_only' = 'warehouse'
  ): Promise<{ added: number; updated: number }> => {
    const proj = projects.find(p => p.id === projectId);
    const tpl = bomTemplates.find(b => b.id === bomTemplateId);
    if (!proj || !tpl) return { added: 0, updated: 0 };

    const multiplier = proj.bomMultiplier || 1;
    const synced = buildSyncedMaterialProcessingUpdate(
      tpl,
      proj,
      multiplier,
      stockingMode,
      currentUser?.name || 'System (BOM Sync)'
    );

    if (synced.addedMps.length === 0 && synced.updatedMps.length === 0) {
      return { added: 0, updated: 0 };
    }

    const updatedProjPatch = {
      id: projectId,
      bomTemplateId: proj.bomTemplateId || tpl.id,
      assemblies: synced.nextAssemblies,
      materialProcessing: synced.nextAllMps,
    };

    setProjects(prev =>
      prev.map(p => (p.id === projectId ? { ...p, ...updatedProjPatch } : p))
    );
    verifyMarkChanged();

    const ok = await updateProjectAtomic(
      projectId,
      (latest) => {
        const latestProj = { ...proj, ...latest } as Project;
        const latestSynced = buildSyncedMaterialProcessingUpdate(
          tpl,
          latestProj,
          latestProj.bomMultiplier || multiplier,
          stockingMode,
          currentUser?.name || 'System (BOM Sync)'
        );
        if (latestSynced.addedMps.length === 0 && latestSynced.updatedMps.length === 0) {
          return null;
        }
        return {
          bomTemplateId: latestProj.bomTemplateId || tpl.id,
          assemblies: latestSynced.nextAssemblies,
          materialProcessing: latestSynced.nextAllMps,
        };
      },
      proj
    );
    if (ok) {
      logActivity(
        'project_edit',
        `Synced BOM "${tpl.name}" to ${proj.name}: +${synced.addedMps.length} new parts, ${synced.updatedMps.length} qty updated`,
        proj.id,
        proj.name
      );
    }

    return { added: synced.addedMps.length, updated: synced.updatedMps.length };
  };

  const handleAddDrawing = async (
    drawing: Omit<DrawingRevision, 'id' | 'uploadedAt' | 'uploadedBy' | 'uploadedByName' | 'status'> & { revision: string }
  ) => {
    const now = new Date().toISOString();
    const newDrawing: DrawingRevision = {
      ...drawing,
      id: 'drw_' + uid(),
      status: 'active',
      uploadedBy: currentUser?.id || 'sys',
      uploadedByName: currentUser?.name || 'Authorized User',
      uploadedAt: now,
    };
    setDrawings(prev => [newDrawing, ...prev]);
    verifyMarkChanged();
    await saveItem('drawings', newDrawing);

    logActivity('task_add' as any, `Uploaded drawing: ${newDrawing.drawingNumber} Rev ${newDrawing.revision} — "${newDrawing.title}"`, newDrawing.projectId, newDrawing.projectName);

    const notif = {
      id: 'notif_' + uid(),
      type: 'drawing_revision',
      title: 'New Drawing Revision',
      message: `Drawing ${newDrawing.drawingNumber} Rev ${newDrawing.revision} — "${newDrawing.title}" has been uploaded by ${newDrawing.uploadedByName}`,
      targetRoles: ['admin', 'manager', 'coordinator', 'project_control', 'project control'],
      projectId: newDrawing.projectId || null,
      createdAt: now
    };
    await saveItem('notifications', notif);
  };

  const handleReviseDrawing = async (
    oldDrawingId: string,
    newDrawing: Omit<DrawingRevision, 'id' | 'uploadedAt' | 'uploadedBy' | 'uploadedByName' | 'status'> & { revision: string }
  ) => {
    const now = new Date().toISOString();
    const newId = 'drw_' + uid();

    const oldDrawing = drawings.find(d => d.id === oldDrawingId);
    if (oldDrawing) {
      const updatedOld: DrawingRevision = {
        ...oldDrawing,
        status: 'superseded',
        supersededBy: newId
      };
      setDrawings(prev => prev.map(d => d.id === oldDrawingId ? updatedOld : d));
      await saveItem('drawings', updatedOld);
    }

    const createdDrawing: DrawingRevision = {
      ...newDrawing,
      id: newId,
      status: 'active',
      uploadedBy: currentUser?.id || 'sys',
      uploadedByName: currentUser?.name || 'Authorized User',
      uploadedAt: now
    };
    setDrawings(prev => [createdDrawing, ...prev.filter(d => d.id !== oldDrawingId)]);
    verifyMarkChanged();
    await saveItem('drawings', createdDrawing);

    logActivity('task_edit' as any, `Revised drawing: ${createdDrawing.drawingNumber} to Rev ${createdDrawing.revision}`, createdDrawing.projectId, createdDrawing.projectName);

    const notif = {
      id: 'notif_' + uid(),
      type: 'drawing_revision',
      title: 'New Drawing Revision',
      message: `Drawing ${createdDrawing.drawingNumber} Rev ${createdDrawing.revision} — "${createdDrawing.title}" has been uploaded by ${createdDrawing.uploadedByName}`,
      targetRoles: ['admin', 'manager', 'coordinator', 'project_control', 'project control'],
      projectId: createdDrawing.projectId || null,
      createdAt: now
    };
    await saveItem('notifications', notif);
  };

  const handleVoidDrawing = async (id: string) => {
    const target = drawings.find(d => d.id === id);
    if (!target) return;
    const updatedTarget: DrawingRevision = { ...target, status: 'void' };
    setDrawings(prev => prev.map(d => d.id === id ? updatedTarget : d));
    verifyMarkChanged();
    await saveItem('drawings', updatedTarget);
    logActivity('task_edit' as any, `Voided drawing: ${target.drawingNumber} Rev ${target.revision}`, target.projectId, target.projectName);
  };

  const handleDeleteDrawing = async (id: string) => {
    setDrawings(prev => prev.filter(d => d.id !== id));
    verifyMarkChanged();
    await removeItem('drawings', id);
  };

  const handleAddBomTemplate = async (
    template: Omit<BomTemplate, 'id' | 'createdAt' | 'updatedAt' | 'createdBy' | 'createdByName'>
  ) => {
    const now = new Date().toISOString();
    const newTemplate: BomTemplate = {
      ...template,
      id: 'bom_' + uid(),
      createdBy: currentUser?.id || 'sys',
      createdByName: currentUser?.name || 'Authorized User',
      createdAt: now,
      updatedAt: now
    };
    setBomTemplates(prev => [newTemplate, ...prev]);
    verifyMarkChanged();
    await saveItem('bomTemplates', newTemplate);
    logActivity('task_add' as any, `Created BOM Template: "${newTemplate.name}" (${newTemplate.model})`, undefined, undefined, undefined, undefined, undefined, undefined, `GA: ${newTemplate.gaNumber || 'None'}`);
  };

  const handleUpdateBomTemplate = async (id: string, updates: Partial<BomTemplate>) => {
    const now = new Date().toISOString();
    setBomTemplates(prev => prev.map(b => b.id === id ? { ...b, ...updates, updatedAt: now } : b));
    verifyMarkChanged();
    await saveItem('bomTemplates', { id, ...updates, updatedAt: now });
  };

  const handleDeleteBomTemplate = async (id: string) => {
    setBomTemplates(prev => prev.filter(b => b.id !== id));
    verifyMarkChanged();
    await removeItem('bomTemplates', id);
    logActivity('task_edit' as any, `Deleted BOM Template: ${id}`);
  };

  const activeTabsList = React.useMemo(() => [
    { id: 'dash', label: 'Dashboard', icon: 'LayoutGrid', access: 'all' },
    { id: 'projects', label: 'Projects', icon: 'Folder', access: 'all' },
    { id: 'schedule', label: 'Schedule & Risk', icon: 'Calendar', access: ['admin', 'manager', 'project control', 'coordinator', 'quality control', 'viewer'] },
    { id: 'shopfloor', label: 'Shop Floor', icon: 'Factory', access: 'all' },
    { id: 'timesheet', label: 'Timesheet & Crew', icon: 'Clock', access: ['admin', 'manager', 'coordinator', 'project control'] },
    { id: 'matprocessing', label: orgSettings?.terminology?.materialProcessingLabel || 'Mat. Processing', icon: 'Layers', access: ['admin', 'manager', 'coordinator', 'project control', 'quality control'] },
    { id: 'materials', label: 'Warehouse & Stock', icon: 'Package', access: ['admin', 'manager', 'coordinator', 'project control', 'quality control', 'facility maintanance', 'safety'] },
    { id: 'inspections', label: 'QC Inspection', icon: 'ClipboardCheck', access: ['admin', 'manager', 'coordinator', 'project control', 'quality control'] },
    { id: 'drawings', label: 'Drawing Register', icon: 'FileBadge', access: ['admin', 'manager', 'project control', 'quality control', 'coordinator', 'viewer'] },
    { id: 'bom', label: 'BOM', icon: 'ListTree', access: ['admin', 'manager', 'project control', 'coordinator'] },
    { id: 'briefing', label: 'Briefing & Bays', icon: 'ClipboardList', access: ['admin', 'manager', 'project control'] },
    { id: 'employees', label: 'Employees', icon: 'Users', access: ['admin', 'manager'] },
    { id: 'orgsettings', label: 'System Settings', icon: 'Settings', access: ['admin', 'manager'] }
  ], [orgSettings]);

  // Filter list of tabs allowed for current user session
  const allowedTabs = React.useMemo(() => {
    if (!currentUser) return [];
    if (currentUser.role === 'admin') {
      return activeTabsList;
    }
    return activeTabsList.filter(t => {
      if (t.id === 'orgsettings') {
        if (currentUser.allowedFeatures && Array.isArray(currentUser.allowedFeatures) && currentUser.allowedFeatures.length > 0) {
          const normalizedAllowed = new Set(currentUser.allowedFeatures.map(getMappedTab));
          return normalizedAllowed.has('orgsettings');
        }
        return can('manageUsers') || can('manageMasterData') || can('manageOrgSettings') || currentUser.role === 'admin' || currentUser.role === 'manager';
      }
      if (currentUser.allowedFeatures && Array.isArray(currentUser.allowedFeatures) && currentUser.allowedFeatures.length > 0) {
        const normalizedAllowed = new Set(currentUser.allowedFeatures.map(getMappedTab));
        return normalizedAllowed.has(t.id);
      }
      return t.access === 'all' || (Array.isArray(t.access) && t.access.includes(currentUser.role));
    });
  }, [currentUser, activeTabsList, can]);

  // Guard against navigating to or remaining on an unauthorized tab
  React.useEffect(() => {
    if (currentUser && allowedTabs.length > 0 && !allowedTabs.some(t => t.id === activeTab)) {
      const fallbackTab = getDefaultLandingTabForRole(currentUser.role, currentUser.allowedFeatures);
      const safeTab = allowedTabs.some(t => t.id === fallbackTab) ? fallbackTab : allowedTabs[0].id;
      setActiveTab(safeTab);
    }
  }, [currentUser, allowedTabs, activeTab]);

  if (isAuthLoading) {
    return (
      <div className="min-h-screen bg-base-bg flex flex-col items-center justify-center p-6 space-y-4">
        <div className="h-8 w-8 rounded-full border-2 border-base-accent border-t-transparent animate-spin" />
        <span className="text-[11px] font-condensed font-bold uppercase tracking-widest text-base-muted">Loading EPC Workspace...</span>
      </div>
    );
  }

  if (!currentUser) {
    return <LoginPage />;
  }

  const activeTabItem = activeTabsList.find(t => t.id === activeTab);
  const activeTabLabel = activeTabItem ? activeTabItem.label : 'Project Workspace';

  const effectiveSidebarCollapsed = shopFloorMode || sidebarCollapsed;

  return (
    <div className="min-h-screen bg-base-bg text-base-text transition-colors duration-200 flex flex-col md:flex-row font-sans antialiased relative">
      {backgroundImage && backgroundOpacity > 0 && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-0 bg-cover bg-center transition-opacity duration-300"
          style={{
            backgroundImage: `url(${backgroundImage})`,
            opacity: Math.min(0.6, Math.max(0, backgroundOpacity / 100)),
          }}
        />
      )}
      {/* 1. DESKTOP LEFT SIDEBAR */}
      {!focusMode && (
        <AppSidebar
          sidebarCollapsed={effectiveSidebarCollapsed}
          toggleSidebar={toggleSidebar}
          allowedTabs={allowedTabs}
          activeTab={activeTab}
          setActiveTab={navigateTo}
          sectionGroups={sectionGroups}
          projects={projects}
          problemReports={problemReports}
          inspections={inspections}
          currentUser={currentUser}
          onLogout={authHook.handleLogout}
          onChangePassword={() => authHook.setChangePasswordModalOpen(true)}
        />
      )}

      {/* 2 & 3. MOBILE MENU & DRAWER */}
      <AppMobileMenu
        mobileMenuOpen={mobileMenuOpen}
        setMobileMenuOpen={setMobileMenuOpen}
        allowedTabs={allowedTabs}
        activeTab={activeTab}
        setActiveTab={navigateTo}
        sectionGroups={sectionGroups}
        projects={projects}
        problemReports={problemReports}
        inspections={inspections}
        currentUser={currentUser}
        onLogout={authHook.handleLogout}
        onChangePassword={() => authHook.setChangePasswordModalOpen(true)}
      />

      {/* 4. MAIN CONTENT CONTAINER (Desktop offset applied smoothly) */}
      <div className={`relative z-10 flex-1 flex flex-col min-h-screen transition-[padding] duration-200 ease-out ${focusMode ? '' : effectiveSidebarCollapsed ? 'md:pl-16' : 'md:pl-64'}`}>
        
        {/* Contextual Desktop Sub-Header Bar */}
        {!focusMode && (
          <AppTopBar
            activeTabLabel={activeTabLabel}
            currentUser={currentUser}
            onLogout={authHook.handleLogout}
            onChangePassword={() => authHook.setChangePasswordModalOpen(true)}
            sidebarCollapsed={effectiveSidebarCollapsed}
            toggleSidebar={toggleSidebar}
            isOffline={isOffline}
            canExport={can('exportData')}
            onExportCSV={() => exportProjectsCSV(projects, timesheets, wireLogs, consumptionLogs)}
            projects={projects}
            activities={activities}
            employees={employees}
            materials={materials}
            bomTemplates={bomTemplates}
            allowedTabs={allowedTabs}
            sectionGroups={sectionGroups}
            activeTab={activeTab}
            setActiveTab={navigateTo}
            readNotificationIds={prefs.readNotificationIds || []}
            onMarkRead={(ids) => setPref('readNotificationIds', ids)}
            openSpotlight={(id) => {
              projectsHook.setSpotlightProjectId(id);
              projectsHook.setSpotlightOpen(true);
            }}
          />
        )}

        {/* Core Screen Viewport */}
        <main key={activeTab} className={`flex-1 w-full mx-auto page-enter ${focusMode ? 'max-w-none px-2.5 sm:px-5 py-3 pb-16' : `px-3 sm:px-6 lg:px-8 py-4 sm:py-6 pb-24 md:pb-8 ${activeTab === 'gantt' || activeTab === 'schedule' ? 'max-w-none' : 'max-w-[1600px]'}`}`}>
          
          {/* Shop Floor Tablet Banner when activeTab is not shopfloor */}
          {shopFloorMode && activeTab !== 'shopfloor' && (
            <div className="mb-5 bg-base-surface border border-base-border rounded-xl p-2.5 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="inline-flex items-center gap-1.5 px-2 py-1 text-[11px] font-condensed font-bold uppercase tracking-wider text-base-accent">
                  <Factory className="h-3.5 w-3.5" />
                  <span>Shop Floor</span>
                </span>
                {[
                  { id: 'shopfloor', label: 'Hub', active: activeTab === 'shopfloor' && shopFloorSubTab === 'hub' },
                  { id: 'qrstation', label: 'QR Station', active: false },
                  { id: 'timesheet', label: 'Timesheet', active: activeTab === 'timesheet' },
                  { id: 'materials', label: 'Warehouse', active: activeTab === 'materials' },
                  { id: 'inspections', label: 'QC', active: activeTab === 'inspections' },
                  { id: 'matprocessing', label: 'Processing', active: activeTab === 'matprocessing' || activeTab === 'matkiosk' },
                ].map((link) => (
                  <button
                    key={link.id}
                    type="button"
                    onClick={() => navigateTo(link.id)}
                    className={`px-2.5 py-1 rounded-lg border font-condensed font-bold text-xs uppercase tracking-wider transition-colors cursor-pointer ${
                      link.active
                        ? 'bg-base-accent text-base-accent-fg border-base-accent'
                        : 'bg-base-surface2 hover:bg-base-surface3 border-base-border text-base-text'
                    }`}
                  >
                    {link.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setShopFloorMode(false)}
                className="px-2.5 py-1 bg-base-surface2 hover:bg-base-surface3 border border-base-border text-red-600 dark:text-red-400 font-condensed font-bold text-xs uppercase tracking-wider rounded-lg transition-colors flex items-center gap-1 cursor-pointer"
                title="Exit Shop Floor Mode"
              >
                <X className="h-3.5 w-3.5" />
                <span>Exit</span>
              </button>
            </div>
          )}

          <ErrorBoundary key={activeTab} fallback={<DefaultErrorPage tab={activeTab} />}>
            <Suspense fallback={<PageLoadingFallback />}>
              {activeTab === 'shopfloor' && (
                <ShopFloorHub
                  subTab={shopFloorSubTab}
                  onSubTabChange={setShopFloorSubTab}
                  projects={projects}
                  timesheets={timesheets}
                  wireLogs={wireLogs}
                  inspections={inspections}
                  materialRequests={materialRequests}
                  orgSettings={orgSettings}
                  problemReports={problemReports}
                  employees={employees}
                  currentUser={currentUser}
                  onAddProblemReport={handleAddProblemReport}
                  onUpdateProblemStatus={handleUpdateProblemStatus}
                  onDeleteProblemReport={handleDeleteProblemReport}
                  onSaveTimesheet={handleSaveTimesheetEntry}
                  onAddInspection={handleAddInspection}
                  onUpdateInspectionStatus={handleUpdateInspectionStatus}
                  openSpotlight={(id) => {
                    projectsHook.setSpotlightProjectId(id);
                    projectsHook.setSpotlightOpen(true);
                  }}
                  onOpenQrPanel={(id) => setQrProjectId(id)}
                  onUpdateProject={handleUpdateProject}
                />
              )}

              {activeTab === 'dash' && (
                <DashboardHub
                  subTab={dashSubTab}
                  onSubTabChange={setDashSubTab}
                  canViewDailyReport={
                    can('manageDailyReport') ||
                    Boolean(currentUser?.allowedFeatures?.includes('dailyreport'))
                  }
                  projects={projects}
                  timesheets={timesheets}
                  wireLogs={wireLogs}
                  consumptionLogs={consumptionLogs}
                  employees={employees}
                  materials={materials}
                  materialRequests={materialRequests}
                  bomTemplates={bomTemplates}
                  selectedMonth={selectedMonth}
                  setSelectedMonth={setSelectedMonth}
                  problemReports={problemReports}
                  inspections={inspections}
                  activityLogs={activities}
                  reportDate={reportDate}
                  setReportDate={setReportDate}
                  clearActivityLogs={() => {
                    setActivities([]);
                    verifyMarkChanged();
                  }}
                  openPrintView={() => window.print()}
                  orgSettings={orgSettings}
                  currentUser={currentUser}
                  setActiveTab={navigateTo}
                  openSpotlight={(id) => {
                    projectsHook.setSpotlightProjectId(id);
                    projectsHook.setSpotlightOpen(true);
                  }}
                  onUpdateProject={(updatedProj) => {
                    handleUpdateProject(updatedProj, {
                      type: 'project_edit',
                      action: 'Updated project BAC budget from EVMS Cockpit',
                    });
                  }}
                />
              )}

              {activeTab === 'projects' && (
                <ProjectsPage
                  orgSettings={orgSettings}
                  projects={projects}
                  prefs={prefs}
                  onSetPref={(key, val) => setPref(key as any, val)}
                  timesheets={timesheets}
                  wireLogs={wireLogs}
                  consumptionLogs={consumptionLogs}
                  projectSearchQuery={projectSearchQuery}
                  setProjectSearchQuery={setProjectSearchQuery}
                  currentTabMonthFilter={currentTabMonthFilter}
                  setCurrentTabMonthFilter={setCurrentTabMonthFilter}
                  openAddProject={projectsHook.openAddProject}
                  openEditProjectForm={projectsHook.openEditProjectForm}
                  openAssemblyAddForm={projectsHook.openAssemblyAddForm}
                  openCopyModalLauncher={projectsHook.openCopyModalLauncher}
                  setSpotlightProjectId={projectsHook.setSpotlightProjectId}
                  setSpotlightOpen={projectsHook.setSpotlightOpen}
                  archiveProject={projectsHook.archiveProject}
                  unarchiveProject={projectsHook.unarchiveProject}
                  importProjectsExcel={projectsHook.importProjectsExcel}
                  deleteProjectDetails={projectsHook.deleteProjectDetails}
                  deleteProjectsExceptTarget={projectsHook.deleteProjectsExceptTarget}
                  bulkDeleteProjects={projectsHook.bulkDeleteProjects}
                  // Gantt interactivity handlers
                  onUpdateProject={(updatedProj) => {
                    handleUpdateProject(updatedProj, {
                      type: 'project_edit',
                      action: 'Updated task schedules via Gantt chart drag-and-drop',
                    });
                  }}
                  onOpenDepModal={(key) => {
                    projectsHook.setDepModalRowKey(key);
                    projectsHook.setDepModalOpen(true);
                  }}
                  depModalOpen={projectsHook.depModalOpen}
                  depModalRowKey={projectsHook.depModalRowKey}
                  onCloseDepModal={() => projectsHook.setDepModalOpen(false)}
                />
              )}

              {activeTab === 'inspections' && (
                <InspectionView
                  orgSettings={orgSettings}
                  inspections={inspections}
                  projects={projects}
                  currentUser={currentUser}
                  onAddInspection={handleAddInspection}
                  onUpdateInspectionStatus={handleUpdateInspectionStatus}
                  onDeleteInspection={handleDeleteInspection}
                />
              )}

              {activeTab === 'drawings' && (
                <DrawingRegisterView
                  drawings={drawings}
                  projects={projects}
                  currentUser={currentUser}
                  onAddDrawing={handleAddDrawing}
                  onReviseDrawing={handleReviseDrawing}
                  onVoidDrawing={handleVoidDrawing}
                  onDeleteDrawing={handleDeleteDrawing}
                />
              )}

              {activeTab === 'bom' && (
                <BomView
                  bomTemplates={bomTemplates}
                  materials={materials}
                  materialProcessings={projects.flatMap(p => (p.materialProcessing || []).map(mp => ({ ...mp, gaNumber: p.gaNumber })))}
                  drawings={drawings}
                  masterData={masterData}
                  projects={projects}
                  currentUser={currentUser}
                  orgSettings={orgSettings}
                  setActiveTab={navigateTo}
                  onAddBomTemplate={handleAddBomTemplate}
                  onUpdateBomTemplate={handleUpdateBomTemplate}
                  onDeleteBomTemplate={handleDeleteBomTemplate}
                  onAddMaterialProcessing={handleAddMaterialProcessing}
                  onSyncBomToProject={handleSyncBomToProject}
                />
              )}

              {activeTab === 'materials' && (
                <WarehouseConsumablesHub
                  subTab={warehouseSubTab}
                  onSubTabChange={setWarehouseSubTab}
                  orgSettings={orgSettings}
                  materials={materials}
                  materialRequests={materialRequests}
                  consumptionLogs={consumptionLogs}
                  wireLogs={wireLogs}
                  projects={projects}
                  employees={employees}
                  timesheets={timesheets}
                  currentUser={currentUser}
                  onAddMaterial={handleAddMaterial}
                  onUpdateMaterialStock={handleUpdateMaterialStock}
                  onUpdateMaterial={handleUpdateMaterial}
                  onDeleteMaterial={handleDeleteMaterial}
                  onAddMaterialRequest={handleAddMaterialRequest}
                  onUpdateMaterialRequestStatus={handleUpdateMaterialRequestStatus}
                  onDeleteMaterialRequest={handleDeleteMaterialRequest}
                  onAddConsumptionLog={handleAddConsumptionLog}
                  onDeleteWireLog={handleDeleteWireLog}
                  setDeleteConfirm={setDeleteConfirm}
                />
              )}

              {(activeTab === 'matprocessing' || activeTab === 'matkiosk' || activeTab === 'matvariance') && (
                <MaterialProcessingView
                  orgSettings={orgSettings}
                  projects={projects}
                  bomTemplates={bomTemplates}
                  materials={materials}
                  currentUser={currentUser!}
                  prefs={prefs}
                  initialSubTab={activeTab === 'matkiosk' ? 'kiosk' : activeTab === 'matvariance' ? 'variance' : 'stages'}
                  onSetPref={(key, val) => setPref(key as any, val)}
                  onAdd={handleAddMaterialProcessing}
                  onUpdateStage={handleUpdateProcessingStage}
                  onDelete={handleDeleteMaterialProcessing}
                  onDeleteAll={handleDeleteAllMaterialProcessing}
                  onSyncBomToProject={handleSyncBomToProject}
                  setDeleteConfirm={setDeleteConfirm}
                  masterDataEntries={masterData.entries}
                  onEnsureMasterData={masterData.ensureEntry}
                  initialProjectId={projectsHook.spotlightProjectId || undefined}
                  onCopyStructure={async (targetProjectId: string, newAssemblies: Assembly[]) => {
                    const proj = useAppStore.getState().projects.find(p => p.id === targetProjectId);
                    if (!proj || newAssemblies.length === 0) return;
                    const existingIds = new Set((proj.assemblies || []).map(a => a.id));
                    const uniqueNew = newAssemblies.filter(a => !existingIds.has(a.id));
                    if (uniqueNew.length === 0) return;
                    setProjects(prev =>
                      prev.map(p =>
                        p.id === targetProjectId
                          ? { ...p, assemblies: [...(p.assemblies || []), ...uniqueNew] }
                          : p
                      )
                    );
                    try {
                      await updateProjectAtomic(
                        targetProjectId,
                        (latest) => buildAppendAssembliesPatch(latest, newAssemblies),
                        proj
                      );
                    } catch (err) {
                      console.error('Failed to copy structure:', err);
                    }
                  }}
                />
              )}


              {activeTab === 'schedule' && (
                <ProjectSchedulePage
                  projects={projects}
                  timesheets={timesheets}
                  problemReports={problemReports}
                  inspections={inspections}
                  prefs={prefs}
                  onSetPref={(key, val) => setPref(key as any, val)}
                  onUpdateProject={(updatedProj) => {
                    handleUpdateProject(updatedProj, {
                      type: 'project_edit',
                      action: 'Updated task schedules via Gantt chart drag-and-drop',
                    });
                  }}
                  onOpenDepModal={(key) => {
                    projectsHook.setDepModalRowKey(key);
                    projectsHook.setDepModalOpen(true);
                  }}
                  depModalOpen={projectsHook.depModalOpen}
                  externalRowKey={projectsHook.depModalRowKey}
                  onCloseDepModal={() => projectsHook.setDepModalOpen(false)}
                  currentUser={currentUser}
                  orgSettings={orgSettings}
                  defaultView={scheduleSubTab}
                  onNavigateToProgress={() => navigateTo('progress')}
                  openSpotlight={(id) => {
                    projectsHook.setSpotlightProjectId(id);
                    projectsHook.setSpotlightOpen(true);
                  }}
                />
              )}

              {activeTab === 'briefing' && (
                <BriefingCenterView
                  projects={projects}
                  timesheets={timesheets}
                  wireLogs={wireLogs}
                  employees={employees}
                  materials={materials}
                  materialRequests={materialRequests}
                  problemReports={problemReports}
                  inspections={inspections}
                  orgSettings={orgSettings}
                  openSpotlight={(id) => {
                    projectsHook.setSpotlightProjectId(id);
                    projectsHook.setSpotlightOpen(true);
                  }}
                  onUpdateProject={(updatedProj) => {
                    handleUpdateProject(updatedProj, {
                      type: 'project_edit',
                      action: `Updated bay assignment to ${updatedProj.bay || 'Unassigned'}`,
                    });
                  }}
                  onNavigate={navigateTo}
                />
              )}

               {activeTab === 'employees' && (
                <EmployeesView
                  orgSettings={orgSettings}
                  employees={employees}
                  timesheets={timesheets}
                  wireLogs={wireLogs}
                  currentUser={currentUser}
                  openAddEmployee={employeesHook.openAddEmp}
                  openEditEmployee={employeesHook.openEditEmp}
                  deleteEmployee={employeesHook.removeEmployeeRecord}
                  onImportExcel={employeesHook.importEmployeesExcel}
                  onMarkExEmployee={handleMarkExEmployee}
                  onReinstateEmployee={handleReinstateEmployee}
                  onClearAllEmployees={employeesHook.clearAllEmployees}
                  onBulkUpdateEmployees={handleBulkUpdateEmployees}
                />
              )}

              {activeTab === 'timesheet' && (
                <ManpowerTimesheetHub
                  subTab={manpowerSubTab}
                  onSubTabChange={setManpowerSubTab}
                  timesheets={timesheets}
                  employees={employees}
                  projects={projects}
                  timesheetDate={timesheetsHook.timesheetDate}
                  setTimesheetDate={timesheetsHook.setTimesheetDate}
                  openAddTimesheet={timesheetsHook.openTimesheetBulkAdd}
                  openAddTimesheetForEmployee={timesheetsHook.openTimesheetForEmployee}
                  openEditTimesheet={timesheetsHook.openTimesheetEditForm}
                  deleteTsEntry={timesheetsHook.removeTimesheetEntry}
                  exportTimesheetDaily={timesheetsHook.exportTimesheetExcel}
                  openSpotlight={(pid) => {
                    projectsHook.setSpotlightProjectId(pid);
                    projectsHook.setSpotlightOpen(true);
                  }}
                  currentUser={currentUser}
                />
              )}

              {activeTab === 'orgsettings' && (
                <ErrorBoundary key="orgsettings">
                  <Suspense fallback={<PageLoadingFallback />}>
                    <SystemSettingsHub
                      subTab={settingsSubTab}
                      onSubTabChange={setSettingsSubTab}
                      orgSettings={orgSettings}
                      currentUser={currentUser}
                      onSaveSettings={saveSettings}
                      onApplyTemplate={applyTemplate}
                      users={users}
                      projects={projects}
                      employees={employees}
                      onUpdateUsers={(updated) => {
                        const prev = users;
                        setUsers(updated);
                        verifyMarkChanged();

                        // Granular updates for users
                        const prevMap = new Map(prev.map(u => [u.id, u]));
                        updated.forEach(u => {
                          const oldU = prevMap.get(u.id);
                          if (!oldU || JSON.stringify(oldU) !== JSON.stringify(u)) {
                            saveItem('users', u);
                          }
                        });
                        const updatedSet = new Set(updated.map(u => u.id));
                        prev.forEach(u => {
                          if (!updatedSet.has(u.id)) {
                            // Delete the master profile
                            removeItem('users', u.id);
                            // If there is an associated Firebase UID, delete that UID mapping document as well
                            if (u.uid) {
                              removeItem('users', u.uid);
                            }
                          }
                        });
                      }}
                      activeTabsList={activeTabsList}
                      defaultPermissions={PERMISSIONS}
                      sha256={sha256}
                      sectionGroups={sectionGroups}
                      canManageOrg={currentUser?.role === 'admin' || can('manageOrgSettings')}
                      canManageMasterData={currentUser?.role === 'admin' || currentUser?.role === 'manager' || can('manageMasterData')}
                      canManageUsers={currentUser?.role === 'admin' || can('manageUsers')}
                    />
                  </Suspense>
                </ErrorBoundary>
              )}
            </Suspense>
          </ErrorBoundary>
        </main>

        {/* PWA Mobile Install Banner */}
        {!focusMode && <InstallPrompt />}

        {/* PWA Mobile Bottom Navigation */}
        {!focusMode && (
          <BottomNav
            activeTab={activeTab}
            setActiveTab={navigateTo}
            setMobileMenuOpen={setMobileMenuOpen}
            totalMenuCount={allowedTabs.length}
            currentUser={currentUser}
          />
        )}

      </div>

      {/* Modal and forms center */}
      <FormsAndModals
        projects={projects}
        bomTemplates={bomTemplates}
        orgSettings={orgSettings}
        authHook={authHook}
        projectsHook={projectsHook}
        employeesHook={employeesHook}
        timesheetsHook={timesheetsHook}
        deleteConfirm={deleteConfirm}
        setDeleteConfirm={setDeleteConfirm}
        timesheets={timesheets}
        wireLogs={wireLogs}
        consumptionLogs={consumptionLogs}
        onAddMaterialProcessing={handleAddMaterialProcessing}
        onUpdateProcessingStage={handleUpdateProcessingStage}
        onDeleteMaterialProcessing={handleDeleteMaterialProcessing}
        setProjects={setProjects}
        verifyMarkChanged={verifyMarkChanged}
        logActivity={logActivity}
        masterDataEntries={masterData.entries}
        onEnsureMasterData={masterData.ensureEntry}
      />

      <GaAutoMatchModal
        orgSettings={orgSettings}
        isOpen={projectsHook.gaMatchModalOpen}
        gaNumber={projectsHook.pGaNumber}
        matchedProjects={projectsHook.gaMatchCandidates}
        pendingProjectData={projectsHook.pendingNewProjectData}
        onConfirmCopy={projectsHook.handleGaConfirmCopy}
        onCreateEmpty={projectsHook.handleGaCreateEmpty}
        onCancel={projectsHook.handleGaCancel}
      />

      <SpotlightModal
        isOpen={projectsHook.spotlightOpen}
        onClose={() => projectsHook.setSpotlightOpen(false)}
        projectId={projectsHook.spotlightProjectId}
        projects={projects}
        timesheets={timesheets}
        wireLogs={wireLogs}
        consumptionLogs={consumptionLogs}
        onAddMaterialProcessing={handleAddMaterialProcessing}
        onUpdateProcessingStage={handleUpdateProcessingStage}
        onDeleteMaterialProcessing={handleDeleteMaterialProcessing}
        onEdit={projectsHook.openEditProject}
        onUpdateProject={handleUpdateProject}
        currentUser={currentUser}
        canUpdateTask={can(currentUser, 'updateTask')}
        orgSettings={orgSettings}
      />

      {activeQrProjectId && (
        <QrProjectPanel
          projectId={activeQrProjectId}
          onClose={() => {
            setQrProjectId(null);
            storeCloseQrPanel();
          }}
          projects={projects}
          employees={employees}
          timesheets={timesheets}
          currentUser={currentUser}
          onSaveProject={handleUpdateProject}
          onSaveTimesheet={handleSaveTimesheetEntry}
        />
      )}

      {currentUser && (
        <QuickMaterialOrderModal
          isOpen={isQuickOrderOpen}
          options={quickOrderOptions}
          onClose={closeQuickOrder}
          materials={materials}
          projects={projects}
          employees={employees}
          materialRequests={materialRequests}
          currentUser={currentUser}
          onAddMaterialRequest={handleAddMaterialRequest}
        />
      )}

      {currentUser && (
        <MyProfileModal
          isOpen={isProfileModalOpen}
          onClose={() => setProfileModalOpen(false)}
          currentUser={currentUser}
          employees={employees}
          activities={activities}
          problemReports={problemReports}
          timesheets={timesheets}
          allowedTabs={allowedTabs}
          onNavigate={navigateTo}
          onChangePassword={() => authHook.setChangePasswordModalOpen(true)}
          onLogout={authHook.handleLogout}
        />
      )}

      {/* Global Full-Screen Floating Exit Pill, Fallback Toast & iOS Guide */}
      <FullscreenChrome />
    </div>
  );
}

export default App;
