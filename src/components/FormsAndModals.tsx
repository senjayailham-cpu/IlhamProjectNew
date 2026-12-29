import React from 'react';
import { BookOpen, LogOut, Save, Trash2, Key, Sparkles, X } from 'lucide-react';
import TimesheetModal from './TimesheetModal';
import DepModal from './DepModal';
import { can as canUtil } from '../utils/permissions';
import { calcPct } from '../utils/projectUtils';
import { computeAtomicProjectPatch } from '../utils/projectAtomicPatch';
import { useFirestore } from '../hooks';
import { ErrorBoundary } from './ErrorBoundary';
import { Project, MaterialConsumptionLog, MaterialProcessing, ProcessingStageKey, ProcessingStage, MasterDataEntry, OrgSettings, BomTemplate } from '../types';
import { MasterDataAutocomplete } from './MasterDataAutocomplete';
import SpotlightModal from './SpotlightModal';
import DatePicker from './common/DatePicker';

interface FormsAndModalsProps {
  projects?: Project[];
  bomTemplates?: BomTemplate[];
  authHook: ReturnType<typeof import('../hooks/useAuth').useAuth>;
  projectsHook: ReturnType<typeof import('../hooks/useProjects').useProjects>;
  employeesHook: ReturnType<typeof import('../hooks/useEmployees').useEmployees>;
  timesheetsHook: ReturnType<typeof import('../hooks/useTimesheets').useTimesheets>;
  deleteConfirm: { isOpen: boolean; title: string; message: string; onConfirm: () => void };
  setDeleteConfirm: React.Dispatch<React.SetStateAction<any>>;
  timesheets: any[];
  wireLogs: any[];
  consumptionLogs?: MaterialConsumptionLog[];
  onAddMaterialProcessing?: (projectId: string, item: Omit<MaterialProcessing, 'id' | 'createdAt' | 'updatedAt'>) => void;
  onUpdateProcessingStage?: (projectId: string, mpId: string, stage: ProcessingStageKey, data: Partial<ProcessingStage>) => void;
  onDeleteMaterialProcessing?: (projectId: string, id: string) => void;
  setProjects: React.Dispatch<React.SetStateAction<any[]>>;
  verifyMarkChanged: () => void;
  logActivity: any;
  selectedMonth?: string;
  masterDataEntries: MasterDataEntry[];
  onEnsureMasterData: (
    category: 'material' | 'partNo' | 'client' | 'subAssembly' | 'gaNumber',
    value: string,
    gaNumber?: string
  ) => Promise<void>;
  orgSettings?: OrgSettings;
}

export function FormsAndModals({
  projects,
  bomTemplates = [],
  authHook,
  projectsHook,
  employeesHook,
  timesheetsHook,
  deleteConfirm,
  setDeleteConfirm,
  timesheets,
  wireLogs,
  consumptionLogs = [],
  onAddMaterialProcessing,
  onUpdateProcessingStage,
  onDeleteMaterialProcessing,
  setProjects,
  verifyMarkChanged,
  logActivity,
  selectedMonth,
  masterDataEntries,
  onEnsureMasterData,
  orgSettings,
}: FormsAndModalsProps) {
  const { currentUser } = authHook;
  const can = (perm: any) => canUtil(currentUser, perm);
  const { updateProjectAtomic } = useFirestore();

  const selectedBom = bomTemplates.find(b => b.id === projectsHook.pSelectedBomId);
  const selectedBomSummary = selectedBom ? (() => {
    const subAssies = new Set((selectedBom.items || []).map(i => (i.subAssembly || '').trim() || i.category || 'MAIN ASSEMBLY'));
    return {
      itemCount: selectedBom.items?.length || 0,
      subAssyCount: subAssies.size,
      taskCount: subAssies.size * 6
    };
  })() : null;

  const gaNumberLabel = orgSettings?.terminology?.gaNumberLabel || 'GA Number';
  const categoryOptions = React.useMemo(() => {
    if (orgSettings?.projectCategories && orgSettings.projectCategories.length > 0) {
      return orgSettings.projectCategories.map((item: any) => {
        if (typeof item === 'string') {
          return { key: item, label: item };
        }
        return {
          key: item.key || item.label || String(item),
          label: item.label || item.key || String(item)
        };
      });
    }
    return [
      { key: 'tray', label: 'Tray' },
      { key: 'nontray', label: 'Non-Tray' },
    ];
  }, [orgSettings]);

  React.useEffect(() => {
    if (projectsHook.projectFormOpen && !projectsHook.editingProjectId) {
      if (!categoryOptions.find(o => o.key === projectsHook.pCat)) {
        projectsHook.setPCat(categoryOptions[0]?.key || 'tray');
      }
    }
  }, [projectsHook.projectFormOpen, projectsHook.editingProjectId, categoryOptions, projectsHook.pCat]);

  const locationOptions = React.useMemo(() => {
    if (orgSettings?.projectLocations && orgSettings.projectLocations.length > 0) {
      return orgSettings.projectLocations.map((item: any) => {
        if (typeof item === 'string') {
          return { key: item, label: item };
        }
        return {
          key: item.key || item.label || String(item),
          label: item.label || item.key || String(item)
        };
      });
    }
    return [
      { key: 'workshop1', label: 'Workshop 1' },
      { key: 'workshop2', label: 'Workshop 2' },
    ];
  }, [orgSettings]);

  React.useEffect(() => {
    if (projectsHook.projectFormOpen && !projectsHook.editingProjectId) {
      if (locationOptions.length > 0 && !locationOptions.find(o => o.key === projectsHook.pLoc)) {
        projectsHook.setPLoc(locationOptions[0]?.key || 'workshop1');
      }
    }
  }, [projectsHook.projectFormOpen, projectsHook.editingProjectId, locationOptions, projectsHook.pLoc]);

  return (
    <>
      {/* Project Form Modal */}
      {projectsHook.projectFormOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
          onClick={() => projectsHook.setProjectFormOpen(false)}
        >
          <div
            className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-base-surface border border-base-border2 rounded-2xl shadow-modal overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Sticky Header */}
            <div className="px-6 py-4 border-b border-base-border flex items-center justify-between gap-4 shrink-0 bg-base-surface">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-base-text tracking-tight">
                  {projectsHook.editingProjectId ? 'Modify Project' : 'New Project'}
                </h3>
                <p className="text-xs text-base-muted mt-0.5 truncate">
                  {projectsHook.editingProjectId
                    ? 'Update work order identity, timeline, workshop assignment, and scope.'
                    : 'Configure project schedule, ownership, and optional BOM template.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => projectsHook.setProjectFormOpen(false)}
                className="p-1.5 rounded-lg text-base-muted hover:text-base-text hover:bg-base-surface2 transition-colors cursor-pointer shrink-0"
                title="Close"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
              {/* Group 1: Project Identity */}
              <div className="space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <div className="sm:col-span-2 space-y-1">
                    <label className="text-[11px] font-semibold uppercase tracking-wider text-base-muted2 block">
                      Project Name
                    </label>
                    <input
                      type="text"
                      inputMode="text"
                      value={projectsHook.pName}
                      onChange={(e) => projectsHook.setPName(e.target.value)}
                      placeholder="e.g. Dipper Bucket R117700F4"
                      className="w-full min-h-[42px] px-3 py-2 bg-base-bg border border-base-border2 rounded-xl text-sm font-medium text-base-text focus:border-base-accent outline-none transition-colors"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold uppercase tracking-wider text-base-muted2 block">
                      Work Order Code
                    </label>
                    <input
                      type="text"
                      inputMode="text"
                      value={projectsHook.pWorkOrder}
                      onChange={(e) => projectsHook.setPWorkOrder(e.target.value)}
                      placeholder="e.g. WO-2026-001"
                      className="w-full min-h-[42px] px-3 py-2 bg-base-bg border border-base-border2 rounded-xl text-sm uppercase font-mono font-semibold tracking-wide text-base-text focus:border-base-accent outline-none transition-colors"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold uppercase tracking-wider text-base-muted2 block">
                      Customer
                    </label>
                    <MasterDataAutocomplete
                      category="customer"
                      value={projectsHook.pCustomer}
                      onChange={(val) => projectsHook.setPCustomer(val)}
                      placeholder="e.g. Komatsu North America"
                      entries={masterDataEntries}
                      className="min-h-[42px] !px-3 !py-2 !bg-base-bg !border-base-border2 !rounded-xl !text-sm !font-medium"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold uppercase tracking-wider text-base-muted2 block">
                      {gaNumberLabel}
                    </label>
                    <MasterDataAutocomplete
                      category="gaNumber"
                      value={projectsHook.pGaNumber}
                      onChange={(val) => projectsHook.setPGaNumber(val.toUpperCase())}
                      placeholder="e.g. GA17733"
                      entries={masterDataEntries}
                      className="min-h-[42px] !px-3 !py-2 !bg-base-bg !border-base-border2 !rounded-xl !text-sm uppercase font-mono !font-semibold tracking-wide"
                    />
                    <p className="text-[11px] text-base-muted leading-snug">
                      Projects sharing a {gaNumberLabel} reuse the same design &amp; material specs.
                    </p>
                  </div>
                </div>
              </div>

              {!projectsHook.editingProjectId && (
                <div className="space-y-2 p-3.5 rounded-xl bg-base-surface2/70 border border-base-border">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[11px] font-semibold uppercase tracking-wider text-base-text flex items-center gap-1.5">
                      <Sparkles className="h-3.5 w-3.5 text-base-accent" />
                      <span>BOM Template (Optional)</span>
                    </label>
                    {projectsHook.pSelectedBomId && (
                      <span className="text-[11px] text-base-accent font-medium">
                        Auto-generate enabled
                      </span>
                    )}
                  </div>
                  <select
                    value={projectsHook.pSelectedBomId || ''}
                    onChange={(e) => {
                      const selectedId = e.target.value;
                      projectsHook.setPSelectedBomId(selectedId);
                      if (selectedId && bomTemplates) {
                        const foundBom = bomTemplates.find(b => b.id === selectedId);
                        if (foundBom) {
                          if (!projectsHook.pGaNumber && foundBom.gaNumber) {
                            projectsHook.setPGaNumber(foundBom.gaNumber);
                          }
                          if (!projectsHook.pName && foundBom.name) {
                            projectsHook.setPName(foundBom.name);
                          }
                        }
                      }
                    }}
                    className="select-field min-h-[42px] !rounded-xl !text-sm !px-3"
                  >
                    <option value="">No BOM Template (Start blank)</option>
                    {(bomTemplates || []).map(b => (
                      <option key={b.id} value={b.id}>
                        {b.gaNumber ? `[${b.gaNumber}] ` : ''}{b.name} ({b.items?.length || 0} items)
                      </option>
                    ))}
                  </select>
                  {selectedBomSummary ? (
                    <p className="text-[11px] text-base-muted leading-relaxed">
                      Creates <strong className="text-base-text">{selectedBomSummary.subAssyCount} sub-assemblies</strong>, <strong className="text-base-text">{selectedBomSummary.taskCount} tasks</strong>, and <strong className="text-base-text">{selectedBomSummary.itemCount} material items</strong> automatically.
                    </p>
                  ) : (
                    <p className="text-[11px] text-base-muted">
                      Select a BOM template to auto-populate sub-assemblies, tasks, and material processing items.
                    </p>
                  )}
                </div>
              )}

              {/* Group 2: Classification & Schedule */}
              <div className="border-t border-base-border pt-4 space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold uppercase tracking-wider text-base-muted2 block">
                      Status
                    </label>
                    <select
                      value={projectsHook.pStatus}
                      onChange={(e: any) => projectsHook.setPStatus(e.target.value)}
                      className="select-field min-h-[42px] !rounded-xl !text-sm !px-3"
                    >
                      <option value="active">Active</option>
                      <option value="pending">Pending</option>
                      <option value="completed">Completed</option>
                      <option value="on-hold">On Hold</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold uppercase tracking-wider text-base-muted2 block">
                      Category
                    </label>
                    <select
                      value={projectsHook.pCat}
                      onChange={(e: any) => projectsHook.setPCat(e.target.value)}
                      className="select-field min-h-[42px] !rounded-xl !text-sm !px-3"
                    >
                      {categoryOptions.map(cat => (
                        <option key={cat.key} value={cat.key}>{cat.label}</option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold uppercase tracking-wider text-base-muted2 block">
                      Workshop
                    </label>
                    <select
                      value={projectsHook.pLoc}
                      onChange={(e: any) => projectsHook.setPLoc(e.target.value)}
                      className="select-field min-h-[42px] !rounded-xl !text-sm !px-3"
                    >
                      {locationOptions.map(loc => (
                        <option key={loc.key} value={loc.key}>{loc.label}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <DatePicker
                    label="Start Date"
                    value={projectsHook.pStart}
                    onChange={(dateStr) => projectsHook.setPStart(dateStr)}
                    placeholder="Select start date..."
                  />
                  <DatePicker
                    label="Due Date"
                    align="right"
                    value={projectsHook.pDue}
                    onChange={(dateStr) => projectsHook.setPDue(dateStr)}
                    placeholder="Select due date..."
                    helperText="Auto-recalculated if a matching GA structure is copied."
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold uppercase tracking-wider text-base-muted2 block">
                      Target Month
                    </label>
                    <input
                      type="month"
                      value={projectsHook.pTargetMonth}
                      onChange={(e) => {
                        const val = e.target.value;
                        projectsHook.setPTargetMonth(val);
                        if (val && !projectsHook.pStart) {
                          const [year, month] = val.split('-').map(Number);
                          const targetDateObj = new Date(year, month - 1, 1);
                          targetDateObj.setMonth(targetDateObj.getMonth() - 1);
                          const suggestedYStr = targetDateObj.getFullYear();
                          const suggestedMStr = String(targetDateObj.getMonth() + 1).padStart(2, '0');
                          projectsHook.setPStart(`${suggestedYStr}-${suggestedMStr}-01`);
                        }
                      }}
                      className="w-full min-h-[42px] px-3 py-2 bg-base-bg border border-base-border2 rounded-xl text-sm font-medium text-base-text focus:border-base-accent outline-none transition-colors"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold uppercase tracking-wider text-base-muted2 block">
                      Budget Hours
                    </label>
                    <input
                      type="number"
                      inputMode="decimal"
                      pattern="[0-9]*"
                      value={projectsHook.pBudgetHours}
                      onChange={(e) => projectsHook.setPBudgetHours(e.target.value)}
                      placeholder="e.g. 1000"
                      min="0"
                      step="any"
                      className="w-full min-h-[42px] px-3 py-2 bg-base-bg border border-base-border2 rounded-xl text-sm font-mono tabular-nums font-medium text-base-text focus:border-base-accent outline-none transition-colors"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold uppercase tracking-wider text-base-muted2 block">
                      Priority
                    </label>
                    <select
                      value={projectsHook.pPriority || 'medium'}
                      onChange={(e: any) => projectsHook.setPPriority(e.target.value)}
                      className="select-field min-h-[42px] !rounded-xl !text-sm !px-3"
                    >
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Group 3: Scope Notes */}
              <div className="space-y-1">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-base-muted2 block">
                  Scope Notes
                </label>
                <textarea
                  rows={2}
                  value={projectsHook.pNotes}
                  onChange={(e) => projectsHook.setPNotes(e.target.value)}
                  placeholder="Optional fabrication scope, client requirements, or handover notes..."
                  className="w-full px-3 py-2 bg-base-bg border border-base-border2 rounded-xl text-sm text-base-text focus:border-base-accent outline-none transition-colors resize-y min-h-[64px]"
                />
              </div>
            </div>

            {/* Sticky Footer */}
            <div className="px-6 py-3.5 border-t border-base-border bg-base-surface2/50 flex justify-between items-center gap-3 shrink-0">
              {projectsHook.editingProjectId && can('deleteProject') ? (
                <button
                  type="button"
                  onClick={() => projectsHook.deleteProjectDetails(projectsHook.editingProjectId!)}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-500/10 border border-red-500/20 transition-colors cursor-pointer"
                >
                  Delete Project
                </button>
              ) : (
                <div />
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => projectsHook.setProjectFormOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-base-surface hover:bg-base-surface2 text-base-text border border-base-border transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={projectsHook.saveProjectForm}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-base-accent hover:bg-base-accent2 text-white transition-colors cursor-pointer"
                >
                  {projectsHook.editingProjectId ? 'Save Changes' : 'Create Project'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Assembly Add/Edit Form Modal */}
      {projectsHook.assemblyFormOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
          onClick={() => projectsHook.setAssemblyFormOpen(false)}
        >
          <div
            className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-base-surface border border-base-border2 rounded-2xl shadow-modal overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Sticky Header */}
            <div className="px-6 py-4 border-b border-base-border flex items-center justify-between gap-4 shrink-0 bg-base-surface">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-base-text tracking-tight">
                  {projectsHook.editingAssemblyId ? 'Edit Sub-Assembly' : 'New Sub-Assembly'}
                </h3>
                <p className="text-xs text-base-muted mt-0.5 truncate">
                  Specify assembly name, schedule window, hour budget, and optional starter tasks.
                </p>
              </div>
              <button
                type="button"
                onClick={() => projectsHook.setAssemblyFormOpen(false)}
                className="p-1.5 rounded-lg text-base-muted hover:text-base-text hover:bg-base-surface2 transition-colors cursor-pointer shrink-0"
                title="Close"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div className="sm:col-span-2 space-y-1">
                  <label className="text-[11px] font-semibold uppercase tracking-wider text-base-muted2 block">
                    Sub-Assembly Name
                  </label>
                  <MasterDataAutocomplete
                    category="subAssembly"
                    value={projectsHook.aName}
                    onChange={(val) => projectsHook.setAName(val)}
                    placeholder="e.g. Main Frame Assembly, Bucket Liner..."
                    entries={masterDataEntries}
                    className="min-h-[42px] !px-3 !py-2 !bg-base-bg !border-base-border2 !rounded-xl !text-sm !font-medium"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold uppercase tracking-wider text-base-muted2 block">
                    Budget Hours
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    pattern="[0-9]*"
                    value={projectsHook.aBudgetHours}
                    onChange={(e) => projectsHook.setABudgetHours(e.target.value)}
                    placeholder="e.g. 40"
                    min="0"
                    step="any"
                    className="w-full min-h-[42px] px-3 py-2 bg-base-bg border border-base-border2 rounded-xl text-sm font-mono tabular-nums font-medium text-base-text focus:border-base-accent outline-none transition-colors"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <DatePicker
                  label="Start Date"
                  value={projectsHook.aStart}
                  onChange={(dateStr) => projectsHook.setAStart(dateStr)}
                  placeholder="Select start date..."
                />
                <DatePicker
                  label="Finish Date"
                  align="right"
                  value={projectsHook.aFinish}
                  onChange={(dateStr) => projectsHook.setAFinish(dateStr)}
                  placeholder="Select finish date..."
                />
              </div>

              {!projectsHook.editingAssemblyId && (
                <div className="border-t border-base-border pt-4 space-y-3">
                  <div className="flex justify-between items-center gap-2">
                    <label className="text-[11px] font-semibold uppercase tracking-wider text-base-muted2">
                      Initial Tasks (Optional)
                    </label>
                    <button
                      type="button"
                      onClick={projectsHook.addDraftTaskNode}
                      className="px-3 py-1.5 rounded-lg bg-base-accent/10 border border-base-accent/25 text-base-accent hover:bg-base-accent hover:text-white text-xs font-semibold cursor-pointer transition-colors"
                    >
                      + Add Task
                    </button>
                  </div>

                  <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                    {projectsHook.aTasksDraft.length === 0 ? (
                      <div className="text-xs text-base-muted text-center py-5 bg-base-surface2/60 border border-dashed border-base-border rounded-xl">
                        No initial tasks added. Click &quot;+ Add Task&quot; above to seed tasks now, or add them later.
                      </div>
                    ) : (
                      projectsHook.aTasksDraft.map((t, idx) => (
                        <div key={t.id} className="p-3 bg-base-surface2/60 border border-base-border rounded-xl space-y-2.5">
                          <div className="flex gap-2 items-center">
                            <span className="text-[11px] font-mono font-bold text-base-muted bg-base-surface border border-base-border h-6 w-6 rounded-full flex items-center justify-center shrink-0">
                              {idx + 1}
                            </span>
                            <input
                              type="text"
                              inputMode="text"
                              value={t.name}
                              onChange={(e) => projectsHook.handleDraftTaskField(idx, 'name', e.target.value)}
                              placeholder="Task name... (e.g. Frame alignment check)"
                              className="flex-1 min-h-[38px] px-3 py-1.5 bg-base-bg border border-base-border2 rounded-xl text-sm font-medium text-base-text focus:border-base-accent outline-none transition-colors"
                            />
                            <button
                              type="button"
                              onClick={() => projectsHook.removeDraftTaskNode(idx)}
                              className="p-1.5 text-base-muted hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 rounded-lg cursor-pointer shrink-0 transition-colors"
                              title="Remove Task"
                              aria-label="Remove Task"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pl-8">
                            <div className="flex items-center justify-between gap-2 bg-base-bg px-3 py-1.5 min-h-[38px] rounded-xl border border-base-border2">
                              <span className="text-[11px] font-semibold text-base-muted uppercase tracking-wider">Difficulty</span>
                              <input
                                type="number"
                                inputMode="decimal"
                                pattern="[0-9]*"
                                min="1"
                                max="20"
                                value={typeof t.difficulty === 'number' && t.difficulty > 0 ? t.difficulty : 1}
                                onChange={(e) => {
                                  const val = Math.max(1, parseInt(e.target.value) || 1);
                                  projectsHook.handleDraftTaskField(idx, 'difficulty', val);
                                }}
                                className="w-12 text-right bg-transparent border-0 outline-none text-xs font-mono tabular-nums font-semibold text-base-text"
                              />
                            </div>
                            <input
                              type="date"
                              value={t.date || ''}
                              onChange={(e) => projectsHook.handleDraftTaskField(idx, 'date', e.target.value)}
                              title="Task Start Date"
                              aria-label="Task Start Date"
                              className="min-h-[38px] px-2.5 py-1.5 bg-base-bg border border-base-border2 rounded-xl text-xs font-mono text-base-text outline-none focus:border-base-accent cursor-pointer"
                            />
                            <input
                              type="date"
                              value={t.finishDate || ''}
                              onChange={(e) => projectsHook.handleDraftTaskField(idx, 'finishDate', e.target.value)}
                              title="Task Finish Date"
                              aria-label="Task Finish Date"
                              className="min-h-[38px] px-2.5 py-1.5 bg-base-bg border border-base-border2 rounded-xl text-xs font-mono text-base-text outline-none focus:border-base-accent cursor-pointer"
                            />
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Sticky Footer */}
            <div className="px-6 py-3.5 border-t border-base-border bg-base-surface2/50 flex justify-between items-center gap-3 shrink-0">
              {projectsHook.editingAssemblyId && can('deleteAssembly') && projectsHook.targetAsmProjectId ? (
                <button
                  type="button"
                  onClick={() => {
                    projectsHook.deleteAssemblyDetails(projectsHook.targetAsmProjectId!, projectsHook.editingAssemblyId!);
                    projectsHook.setAssemblyFormOpen(false);
                  }}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-500/10 border border-red-500/20 transition-colors cursor-pointer"
                >
                  Delete Assembly
                </button>
              ) : (
                <div />
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => projectsHook.setAssemblyFormOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-base-surface hover:bg-base-surface2 text-base-text border border-base-border transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={projectsHook.saveAssemblyForm}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-base-accent hover:bg-base-accent2 text-white transition-colors cursor-pointer"
                >
                  Save Assembly
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Copy / Clone Project Modal */}
      {projectsHook.copyModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
          onClick={() => projectsHook.setCopyModalOpen(false)}
        >
          <div
            className="w-full max-w-lg max-h-[90vh] flex flex-col bg-base-surface border border-base-border2 rounded-2xl shadow-modal overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Sticky Header */}
            <div className="px-6 py-4 border-b border-base-border flex items-center justify-between gap-4 shrink-0 bg-base-surface">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-base-text tracking-tight">Clone Project</h3>
                <p className="text-xs text-base-muted mt-0.5 truncate">
                  Duplicate project schedule and optionally carry over sub-assemblies and tasks.
                </p>
              </div>
              <button
                type="button"
                onClick={() => projectsHook.setCopyModalOpen(false)}
                className="p-1.5 rounded-lg text-base-muted hover:text-base-text hover:bg-base-surface2 transition-colors cursor-pointer shrink-0"
                title="Close"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
              <div className="space-y-1">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-base-muted2 block">
                  New Project Name
                </label>
                <input
                  type="text"
                  inputMode="text"
                  value={projectsHook.copyName}
                  onChange={(e) => projectsHook.setCopyName(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 bg-base-bg border border-base-border2 rounded-xl text-sm font-medium text-base-text focus:border-base-accent outline-none transition-colors"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <DatePicker
                  label="New Start Date"
                  value={projectsHook.copyStart}
                  onChange={(dateStr) => projectsHook.setCopyStart(dateStr)}
                  placeholder="Select start date..."
                />
                <DatePicker
                  label="New Due Date"
                  align="right"
                  value={projectsHook.copyDue}
                  onChange={(dateStr) => projectsHook.setCopyDue(dateStr)}
                  placeholder="Select due date..."
                />
              </div>

              <div className="bg-base-surface2/60 border border-base-border p-3.5 rounded-xl space-y-1.5">
                <label className="flex items-center gap-2.5 min-h-[36px] cursor-pointer text-xs font-medium text-base-text">
                  <input
                    type="checkbox"
                    checked={projectsHook.copyAsm}
                    onChange={(e) => projectsHook.setCopyAsm(e.target.checked)}
                    className="h-4 w-4 accent-base-accent rounded"
                  />
                  <span>Clone sub-assemblies</span>
                </label>
                <label className="flex items-center gap-2.5 min-h-[36px] cursor-pointer text-xs font-medium text-base-text">
                  <input
                    type="checkbox"
                    checked={projectsHook.copyTasks}
                    onChange={(e) => projectsHook.setCopyTasks(e.target.checked)}
                    className="h-4 w-4 accent-base-accent rounded"
                  />
                  <span>Clone task details</span>
                </label>
                <label className="flex items-center gap-2.5 min-h-[36px] cursor-pointer text-xs font-medium text-base-text">
                  <input
                    type="checkbox"
                    checked={projectsHook.copyKeepClient}
                    onChange={(e) => projectsHook.setCopyKeepClient(e.target.checked)}
                    className="h-4 w-4 accent-base-accent rounded"
                  />
                  <span>Keep Work Order code</span>
                </label>
              </div>
            </div>

            {/* Sticky Footer */}
            <div className="px-6 py-3.5 border-t border-base-border bg-base-surface2/50 flex justify-end items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => projectsHook.setCopyModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-base-surface hover:bg-base-surface2 text-base-text border border-base-border transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={projectsHook.confirmCopyMultiplier}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-base-accent hover:bg-base-accent2 text-white transition-colors cursor-pointer"
              >
                Clone Project
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Employee Modal Form Dialog */}
      {employeesHook.empModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
          onClick={() => employeesHook.setEmpModalOpen(false)}
        >
          <div
            className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-base-surface border border-base-border2 rounded-2xl shadow-modal overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Sticky Header */}
            <div className="px-6 py-4 border-b border-base-border flex items-center justify-between gap-4 shrink-0 bg-base-surface">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-base-text tracking-tight">
                  {employeesHook.editingEmpId ? 'Modify Personnel' : 'Add Personnel'}
                </h3>
                <p className="text-xs text-base-muted mt-0.5 truncate">
                  Manage worker identity, shift schedule, workshop assignment, contract dates, and rate.
                </p>
              </div>
              <button
                type="button"
                onClick={() => employeesHook.setEmpModalOpen(false)}
                className="p-1.5 rounded-lg text-base-muted hover:text-base-text hover:bg-base-surface2 transition-colors cursor-pointer shrink-0"
                title="Close"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
              {/* Group 1: Identity */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div className="sm:col-span-2 space-y-1">
                  <label className="text-[11px] font-semibold uppercase tracking-wider text-base-muted2 block">
                    Full Name
                  </label>
                  <input
                    type="text"
                    inputMode="text"
                    value={employeesHook.empName}
                    onChange={(e) => employeesHook.setEmpName(e.target.value)}
                    placeholder="e.g. Budi Wijaya"
                    className="w-full min-h-[42px] px-3 py-2 bg-base-bg border border-base-border2 rounded-xl text-sm font-medium text-base-text focus:border-base-accent outline-none transition-colors"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold uppercase tracking-wider text-base-muted2 block">
                    Employee No
                  </label>
                  <input
                    type="text"
                    inputMode="text"
                    value={employeesHook.empNo}
                    onChange={(e) => employeesHook.setEmpNo(e.target.value)}
                    placeholder="e.g. 2110051"
                    className="w-full min-h-[42px] px-3 py-2 bg-base-bg border border-base-border2 rounded-xl text-sm font-mono font-medium text-base-text focus:border-base-accent outline-none transition-colors"
                  />
                </div>
              </div>

              {/* Group 2: Role & Workshop Assignment */}
              <div className="border-t border-base-border pt-4 space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold uppercase tracking-wider text-base-muted2 block">
                      Position / Craft
                    </label>
                    <input
                      type="text"
                      inputMode="text"
                      value={employeesHook.empPosition}
                      onChange={(e) => employeesHook.setEmpPosition(e.target.value)}
                      placeholder="e.g. Fitter Class 1"
                      className="w-full min-h-[42px] px-3 py-2 bg-base-bg border border-base-border2 rounded-xl text-sm font-medium text-base-text focus:border-base-accent outline-none transition-colors"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold uppercase tracking-wider text-base-muted2 block">
                      Site Location
                    </label>
                    <input
                      type="text"
                      inputMode="text"
                      value={employeesHook.empLocation}
                      onChange={(e) => employeesHook.setEmpLocation(e.target.value)}
                      placeholder="e.g. Workshop 1, Batam"
                      className="w-full min-h-[42px] px-3 py-2 bg-base-bg border border-base-border2 rounded-xl text-sm font-medium text-base-text focus:border-base-accent outline-none transition-colors"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold uppercase tracking-wider text-base-muted2 block">
                      Coordinator PPC
                    </label>
                    <input
                      type="text"
                      inputMode="text"
                      value={employeesHook.empCoordinator}
                      onChange={(e) => employeesHook.setEmpCoordinator(e.target.value)}
                      placeholder="e.g. Rizki PPC"
                      className="w-full min-h-[42px] px-3 py-2 bg-base-bg border border-base-border2 rounded-xl text-sm font-medium text-base-text focus:border-base-accent outline-none transition-colors"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold uppercase tracking-wider text-base-muted2 block">
                      Shift
                    </label>
                    <select
                      value={employeesHook.shift}
                      onChange={(e) => employeesHook.setShift(e.target.value)}
                      className="select-field min-h-[42px] !rounded-xl !text-sm !px-3"
                    >
                      <option value="DAY SHIFT">Day Shift</option>
                      <option value="NIGHT SHIFT">Night Shift</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold uppercase tracking-wider text-base-muted2 block">
                      Employment Status
                    </label>
                    <select
                      value={employeesHook.employmentStatus}
                      onChange={(e) => employeesHook.setEmploymentStatus(e.target.value)}
                      className="select-field min-h-[42px] !rounded-xl !text-sm !px-3"
                    >
                      <option value="Permanent">Permanent</option>
                      <option value="Contract">Contract</option>
                      <option value="Finish Contract">Finish Contract</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Group 3: Contract Dates & Rate */}
              <div className="border-t border-base-border pt-4 space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <DatePicker
                    label="Join Date"
                    value={employeesHook.joinDate}
                    onChange={(dateStr) => employeesHook.setJoinDate(dateStr)}
                    placeholder="Select join date..."
                  />
                  <DatePicker
                    label="End of Contract (EOC)"
                    align="right"
                    value={employeesHook.eoc}
                    onChange={(dateStr) => employeesHook.setEoc(dateStr)}
                    placeholder="Select contract end date..."
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[11px] font-semibold uppercase tracking-wider text-base-muted2">
                      Hourly Rate (Rp)
                    </label>
                    <span className="text-[11px] text-base-muted">
                      Leave blank to use position standard
                    </span>
                  </div>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-base-muted font-semibold">
                      Rp
                    </span>
                    <input
                      type="number"
                      min="0"
                      step="1000"
                      value={employeesHook.hourlyRate}
                      onChange={(e) => employeesHook.setHourlyRate(e.target.value === '' ? '' : Number(e.target.value))}
                      placeholder="e.g. 45000 (Welder) / 40000 (Fitter)"
                      className="w-full min-h-[42px] pl-9 pr-3 py-2 bg-base-bg border border-base-border2 rounded-xl text-sm font-mono tabular-nums font-medium text-base-text focus:border-base-accent outline-none transition-colors"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Sticky Footer */}
            <div className="px-6 py-3.5 border-t border-base-border bg-base-surface2/50 flex justify-end items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => employeesHook.setEmpModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-base-surface hover:bg-base-surface2 text-base-text border border-base-border transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={employeesHook.saveEmployeeForm}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-base-accent hover:bg-base-accent2 text-white transition-colors cursor-pointer"
              >
                {employeesHook.editingEmpId ? 'Save Changes' : 'Save Personnel'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Timesheet Modal Dialog viewport loader */}
      <TimesheetModal
        isOpen={timesheetsHook.timesheetModalOpen}
        onClose={() => {
          timesheetsHook.setPreselectedEmpId(null);
          timesheetsHook.setTimesheetModalOpen(false);
        }}
        timesheetDate={timesheetsHook.timesheetDate}
        setTimesheetDate={timesheetsHook.setTimesheetDate}
        timesheets={timesheets}
        employees={employeesHook.employees}
        projects={projectsHook.projects}
        editingId={timesheetsHook.editingTsId}
        preselectedEmpId={timesheetsHook.preselectedEmpId}
        onSave={timesheetsHook.saveTimesheetsBulkImport}
      />

      {/* Project Spotlight Inspector */}
      <ErrorBoundary fallback={
        <div className="p-8 text-base-red text-red-500 font-bold">
          Failed to load project details. Please close and try again.
        </div>
      }>
        <SpotlightModal
          isOpen={projectsHook.spotlightOpen}
          onClose={() => projectsHook.setSpotlightOpen(false)}
          projectId={projectsHook.spotlightProjectId}
          projects={projects || projectsHook.projects}
          timesheets={timesheets}
          wireLogs={wireLogs}
          consumptionLogs={consumptionLogs}
          selectedMonth={selectedMonth}
          orgSettings={orgSettings}
          onEdit={(pid) => { projectsHook.setSpotlightOpen(false); projectsHook.openEditProjectForm(pid); }}
          onEditAssembly={(pid, aid) => { projectsHook.setSpotlightOpen(false); projectsHook.openAssemblyEditForm(pid, aid); }}
          onUpdateProject={(updatedProj, logParams) => {
            const prevProj = projects?.find(p => p.id === updatedProj.id);
            const todayIso = new Date().toISOString().slice(0, 10);
            let nextProj = updatedProj;
            if (updatedProj.status !== 'completed' && calcPct(updatedProj) === 100) {
              nextProj = {
                ...updatedProj,
                status: 'completed' as any,
                completedDate: todayIso
              };
            } else if (updatedProj.status === 'completed' && calcPct(updatedProj) < 100) {
              nextProj = {
                ...updatedProj,
                status: 'active' as any,
                completedDate: null
              };
            }
            setProjects(prev => prev.map(p => p.id === nextProj.id ? nextProj : p));
            void updateProjectAtomic(
              nextProj.id,
              (latest) => {
                const patch = computeAtomicProjectPatch(prevProj, updatedProj, latest);
                if (!patch) return null;
                const mergedForPct = { ...latest, ...patch } as Project;
                const mergedPct = calcPct(mergedForPct);
                if (mergedForPct.status !== 'completed' && mergedPct === 100) {
                  patch.status = 'completed';
                  patch.completedDate = todayIso;
                } else if (mergedForPct.status === 'completed' && mergedPct < 100) {
                  patch.status = 'active';
                  patch.completedDate = null;
                }
                return patch;
              },
              prevProj
            );
            verifyMarkChanged();
            if (logParams) {
              logActivity(
                logParams.type,
                logParams.action,
                nextProj.id,
                nextProj.name,
                logParams.asmName,
                logParams.task,
                logParams.oldP,
                logParams.newP
              );
            }
          }}
          canUpdateTask={can('updateTask')}
          canAddTaskInline={can('addTaskInline')}
          canAddDifficulty={can('addDifficulty')}
          canDeleteTask={can('deleteTask')}
          currentUser={currentUser}
          canEditProjectParams={can('editProjectParams')}
          onOpenDepModal={(key) => { projectsHook.setDepModalRowKey(key); projectsHook.setDepModalOpen(true); }}
          onAddMaterialProcessing={onAddMaterialProcessing}
          onUpdateProcessingStage={onUpdateProcessingStage}
          onDeleteMaterialProcessing={onDeleteMaterialProcessing}
        />
      </ErrorBoundary>

      {/* Dependency Link Editor Modal */}
      <DepModal
        isOpen={projectsHook.depModalOpen}
        onClose={() => projectsHook.setDepModalOpen(false)}
        rowKey={projectsHook.depModalRowKey}
        projects={projectsHook.projects}
        onSave={projectsHook.saveDependenciesHandler}
        selectedMonth={selectedMonth}
      />

      {/* Custom Logout Confirmation Modal */}
      {authHook.logoutConfirmOpen && (
        <div className="fixed inset-0 flex items-center justify-center p-4 bg-black/60 backdrop-blur-[2px] z-50 animate-fade-in animate-duration-200">
          <div className="bg-base-surface border border-base-border shadow-modal rounded-xl w-full max-w-sm overflow-hidden animate-in zoom-in-95 ease-out duration-150 p-6 space-y-5">
            <div className="flex items-start gap-4">
              <div className="p-3 bg-red-500/10 rounded-full text-red-500 shrink-0">
                <LogOut className="h-6 w-6" />
              </div>
              <div className="space-y-1 flex-1 select-none">
                <h4 className="text-sm font-bold text-base-text uppercase font-condensed tracking-wider">Confirm Log Out</h4>
                <p className="text-xs text-base-muted font-normal leading-relaxed">
                  Are you sure you want to end your session? Any unsaved project and manpower entries or edits may not be synced.
                </p>
              </div>
            </div>

            <div className="flex gap-2.5 justify-end text-xs pt-1">
              <button 
                type="button"
                onClick={() => authHook.setLogoutConfirmOpen(false)} 
                className="px-4 py-2 border border-base-border text-base-muted font-condensed font-bold uppercase tracking-wider rounded-lg hover:bg-base-surface2 hover:text-base-text transition-all cursor-pointer"
              >
                Go Back
              </button>
              <button 
                type="button"
                onClick={authHook.executeLogout} 
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white font-condensed font-bold uppercase tracking-wider rounded-lg transition-all cursor-pointer shadow-sm flex items-center gap-1.5"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Yes, Log Out</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Change Password Modal */}
      {authHook.changePasswordModalOpen && (
        <div className="fixed inset-0 flex items-center justify-center p-4 bg-black/60 backdrop-blur-[2px] z-50 animate-fade-in animate-duration-200">
          <div className="bg-base-surface border border-base-border shadow-modal rounded-xl w-full max-w-sm overflow-hidden animate-in zoom-in-95 ease-out duration-150 p-6 space-y-4">
            <div className="flex items-center gap-3 border-b border-base-border pb-3 select-none">
              <div className="p-2 bg-base-accent/10 rounded-full text-base-accent">
                <Key className="h-5 w-5" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-base-text uppercase font-condensed tracking-wider">Change Password</h4>
                <p className="text-[10px] text-base-muted font-normal uppercase tracking-wider">Update your account credentials</p>
              </div>
            </div>

            {authHook.changePasswordError && (
              <div className="p-2.5 text-xs bg-base-red-dim border border-base-red/25 rounded-lg text-base-red text-center font-semibold">
                {authHook.changePasswordError}
              </div>
            )}

            {authHook.changePasswordSuccess && (
              <div className="p-2.5 text-xs bg-emerald-500/10 border border-emerald-500/25 rounded-lg text-emerald-500 text-center font-semibold">
                {authHook.changePasswordSuccess}
              </div>
            )}

            <form onSubmit={(e) => authHook.handleChangePasswordSubmit(e, logActivity)} className="space-y-3.5">
              <div className="space-y-1">
                <label className="field-label">Current Password</label>
                <input
                  type="password"
                  value={authHook.currentPasswordInput}
                  onChange={(e) => authHook.setCurrentPasswordInput(e.target.value)}
                  placeholder="Enter current password..."
                  required
                  className="input-field min-h-[44px]"
                />
              </div>

              <div className="space-y-1">
                <label className="field-label">New Password</label>
                <input
                  type="password"
                  value={authHook.newPasswordInput}
                  onChange={(e) => authHook.setNewPasswordInput(e.target.value)}
                  placeholder="At least 4 characters..."
                  required
                  className="input-field min-h-[44px]"
                />
              </div>

              <div className="space-y-1">
                <label className="field-label">Confirm New Password</label>
                <input
                  type="password"
                  value={authHook.confirmPasswordInput}
                  onChange={(e) => authHook.setConfirmPasswordInput(e.target.value)}
                  placeholder="Re-type new password..."
                  required
                  className="input-field min-h-[44px]"
                />
              </div>

              <div className="flex gap-2.5 justify-end text-xs pt-2">
                <button
                  type="button"
                  onClick={() => {
                    authHook.setChangePasswordModalOpen(false);
                    authHook.setCurrentPasswordInput('');
                    authHook.setNewPasswordInput('');
                    authHook.setConfirmPasswordInput('');
                    authHook.setChangePasswordError('');
                    authHook.setChangePasswordSuccess('');
                  }}
                  className="btn btn-secondary btn-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary btn-sm flex items-center gap-1.5"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>Update Password</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Custom Delete Confirmation Modal */}
      {deleteConfirm.isOpen && (
        <div className="fixed inset-0 flex items-center justify-center p-4 bg-black/60 backdrop-blur-[2px] z-50 animate-fade-in animate-duration-200">
          <div className="bg-base-surface border border-base-border shadow-modal rounded-xl w-full max-w-sm overflow-hidden animate-in zoom-in-95 ease-out duration-150 p-6 space-y-5">
            <div className="flex items-start gap-4">
              <div className="p-3 bg-red-500/10 rounded-full text-red-600 shrink-0">
                <Trash2 className="h-6 w-6" />
              </div>
              <div className="space-y-1.5 flex-1 select-none">
                <h4 className="text-sm font-bold text-base-text uppercase font-condensed tracking-wider">{deleteConfirm.title}</h4>
                <p className="text-xs text-base-muted font-normal leading-relaxed">
                  {deleteConfirm.message}
                </p>
              </div>
            </div>

            <div className="flex gap-2.5 justify-end text-xs pt-1">
              <button 
                type="button"
                onClick={() => setDeleteConfirm(prev => ({ ...prev, isOpen: false }))} 
                className="px-4 py-2 border border-base-border text-base-muted font-condensed font-bold uppercase tracking-wider rounded-lg hover:bg-base-surface2 hover:text-base-text transition-all cursor-pointer"
              >
                Cancel
              </button>
              <button 
                type="button"
                onClick={deleteConfirm.onConfirm} 
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white font-condensed font-bold uppercase tracking-wider rounded-lg transition-all cursor-pointer shadow-sm flex items-center gap-1.5"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete Permanently</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export default FormsAndModals;
