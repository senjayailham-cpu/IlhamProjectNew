import React from 'react';
import { BomItem, BomTemplate, MaterialItem, Project } from '../../types';
import { parseBomProcess } from '../../utils/bomUtils';
import {
  AlertCircle,
  AlertTriangle,
  Box,
  Building2,
  Calculator,
  Check,
  CheckCircle2,
  FileUp,
  Hash,
  Layers,
  ListTree,
  Plus,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';

export interface TemplateFormState {
  name: string;
  model: string;
  truckModel: string;
  version: string;
  status: BomTemplate['status'];
  gaNumber: string;
  notes: string;
}

export interface BomItemFormState {
  partNumber: string;
  rev: string;
  description: string;
  material: string;
  grade: string;
  pros: string;
  subAssembly: string;
  category: BomItem['category'];
  quantity: number;
  unit: BomItem['unit'];
  lengthMm: string;
  widthMm: string;
  dimensions: string;
  weightPerUnit: number;
  drawingRef: string;
  notes: string;
  rawMaterialId: string;
  rawMaterialName: string;
}

interface TemplateModalProps {
  isOpen: boolean;
  editingTemplate: BomTemplate | null;
  formData: TemplateFormState;
  onChange: (data: TemplateFormState) => void;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
  availableModels: string[];
  availableGaNumbers: string[];
  projects: Project[];
  formError: string;
  isSubmitting: boolean;
}

export function BomTemplateModal({
  isOpen,
  editingTemplate,
  formData,
  onChange,
  onClose,
  onSubmit,
  availableModels,
  availableGaNumbers,
  projects,
  formError,
  isSubmitting,
}: TemplateModalProps) {
  if (!isOpen) return null;

  const matchedProj = formData.gaNumber
    ? projects.find((p) => String(p?.gaNumber || '').toLowerCase() === formData.gaNumber.trim().toLowerCase())
    : null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-xs">
      <div className="bg-base-surface border border-base-border rounded-t-2xl sm:rounded-xl shadow-2xl w-full max-w-lg overflow-hidden max-h-[92vh] flex flex-col">
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-base-border flex items-center justify-between gap-2 bg-base-surface2 shrink-0">
          <h3 className="font-condensed font-extrabold text-sm sm:text-base uppercase tracking-wider text-base-text flex items-center gap-2 min-w-0">
            <ListTree className="h-5 w-5 text-base-accent shrink-0" />
            <span className="truncate">{editingTemplate ? 'Edit BOM Template' : 'New BOM Template'}</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-h-[42px] min-w-[42px] flex items-center justify-center text-base-muted hover:text-base-text hover:bg-base-surface rounded-lg cursor-pointer shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={onSubmit} className="flex flex-col flex-1 min-h-0">
          <div className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1">
          {formError && (
            <div className="p-3 bg-base-red-dim border border-base-red/30 text-base-red rounded-lg text-xs font-medium flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          <div>
            <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted mb-1 block">
              Template Name *
            </label>
            <input
              type="text"
              placeholder="e.g. Austin Ultima — Komatsu 930E"
              value={formData.name}
              onChange={(e) => onChange({ ...formData, name: e.target.value })}
              className="w-full bg-base-bg border border-base-border px-3 py-2 rounded-lg text-xs text-base-text focus:outline-none focus:border-base-accent font-medium"
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted mb-1 block">
                Dump Body Model *
              </label>
              <select
                value={formData.model}
                onChange={(e) => onChange({ ...formData, model: e.target.value })}
                className="w-full bg-base-bg border border-base-border px-3 py-2 rounded-lg text-xs text-base-text focus:outline-none focus:border-base-accent cursor-pointer"
              >
                {availableModels.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted mb-1 block">
                Truck / Unit Model
              </label>
              <input
                type="text"
                placeholder="e.g. Komatsu 930E, CAT 793"
                value={formData.truckModel}
                onChange={(e) => onChange({ ...formData, truckModel: e.target.value })}
                className="w-full bg-base-bg border border-base-border px-3 py-2 rounded-lg text-xs text-base-text focus:outline-none focus:border-base-accent"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted mb-1 block">
                Version *
              </label>
              <input
                type="text"
                placeholder="e.g. v1, v2.1"
                value={formData.version}
                onChange={(e) => onChange({ ...formData, version: e.target.value })}
                className="w-full bg-base-bg border border-base-border px-3 py-2 rounded-lg text-xs text-base-text focus:outline-none focus:border-base-accent"
                required
              />
            </div>

            <div>
              <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted mb-1 block">
                Status *
              </label>
              <select
                value={formData.status}
                onChange={(e) => onChange({ ...formData, status: e.target.value as BomTemplate['status'] })}
                className="w-full bg-base-bg border border-base-border px-3 py-2 rounded-lg text-xs text-base-text focus:outline-none focus:border-base-accent cursor-pointer"
              >
                <option value="active">Active</option>
                <option value="draft">Draft</option>
                <option value="archived">Archived</option>
              </select>
            </div>
          </div>

          <div>
            <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted mb-1 block">
              Link to GA Number (Order / Unit)
            </label>
            <input
              type="text"
              placeholder="e.g. GA-930E-2026-01"
              value={formData.gaNumber}
              onChange={(e) => onChange({ ...formData, gaNumber: e.target.value })}
              list="bom-ga-numbers-list"
              className="w-full bg-base-bg border border-base-border px-3 py-2 rounded-lg text-xs font-mono font-bold text-base-text focus:outline-none focus:border-base-accent"
            />
            <datalist id="bom-ga-numbers-list">
              {availableGaNumbers.map((ga, idx) => (
                <option key={`ga_${ga}_${idx}`} value={ga} />
              ))}
            </datalist>
            {formData.gaNumber &&
              (matchedProj ? (
                <p className="text-[11px] text-base-green font-bold mt-1 flex items-center gap-1">
                  <Check className="h-3 w-3" />
                  Linked to project: {matchedProj.name}
                </p>
              ) : (
                <p className="text-[11px] text-base-muted mt-1">
                  GA Number links BOM requirements automatically once a matching project exists.
                </p>
              ))}
          </div>

          <div>
            <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted mb-1 block">
              Notes / Specification Details
            </label>
            <textarea
              rows={2}
              placeholder="Client custom requirements or engineering notes..."
              value={formData.notes}
              onChange={(e) => onChange({ ...formData, notes: e.target.value })}
              className="w-full bg-base-bg border border-base-border p-3 rounded-lg text-xs text-base-text focus:outline-none focus:border-base-accent"
            />
          </div>

          </div>

          <div className="px-4 sm:px-6 py-3.5 border-t border-base-border bg-base-surface2 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="w-full sm:w-auto min-h-[44px] px-4 py-2 border border-base-border bg-base-surface text-base-muted hover:text-base-text rounded-lg text-xs font-condensed font-bold uppercase cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full sm:w-auto min-h-[44px] px-5 py-2 bg-base-accent hover:bg-base-accent2 text-base-accent-fg rounded-lg text-xs font-condensed font-bold uppercase cursor-pointer"
            >
              {isSubmitting ? 'Saving...' : 'Save Template'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface ItemModalProps {
  isOpen: boolean;
  editingItem: BomItem | null;
  formData: BomItemFormState;
  onChange: (data: BomItemFormState) => void;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
  availableMaterials: string[];
  rawMaterialChoices: MaterialItem[];
  availableDrawings: { number: string; title: string; label: string }[];
  availableStages: string[];
  formError: string;
  isSubmitting: boolean;
}

export function BomItemModal({
  isOpen,
  editingItem,
  formData,
  onChange,
  onClose,
  onSubmit,
  availableMaterials,
  rawMaterialChoices,
  availableDrawings,
  availableStages,
  formError,
  isSubmitting,
}: ItemModalProps) {
  if (!isOpen) return null;

  const prosPresets = ['DFX', 'F DFX', 'BENDING', 'MACHINING', ''];
  const totalCalcWeight = Number(formData.quantity || 0) * Number(formData.weightPerUnit || 0);

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-xs">
      <div className="bg-base-surface border border-base-border rounded-t-2xl sm:rounded-xl shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[92vh]">
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-base-border flex items-center justify-between gap-2 bg-base-surface2 shrink-0">
          <h3 className="font-condensed font-extrabold text-sm sm:text-base uppercase tracking-wider text-base-text flex items-center gap-2 min-w-0">
            <Box className="h-5 w-5 text-base-accent shrink-0" />
            <span className="truncate">{editingItem ? 'Edit BOM Component' : 'Add BOM Component'}</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-h-[42px] min-w-[42px] flex items-center justify-center text-base-muted hover:text-base-text hover:bg-base-surface rounded-lg cursor-pointer shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={onSubmit} className="flex flex-col flex-1 min-h-0">
          <div className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-4">
          {formError && (
            <div className="p-3 bg-base-red-dim border border-base-red/30 text-base-red rounded-lg text-xs font-medium flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {/* Part No, Rev, Category */}
          <div className="grid grid-cols-12 gap-3">
            <div className="col-span-6 sm:col-span-5">
              <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted mb-1 block">
                Part Number *
              </label>
              <input
                type="text"
                placeholder="e.g. AB-FP-001"
                value={formData.partNumber}
                onChange={(e) => onChange({ ...formData, partNumber: e.target.value.toUpperCase() })}
                className="w-full bg-base-bg border border-base-border px-3 py-2 rounded-lg text-xs font-mono font-bold text-base-text focus:outline-none focus:border-base-accent"
                required
              />
            </div>

            <div className="col-span-6 sm:col-span-2">
              <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted mb-1 block">
                Rev
              </label>
              <input
                type="text"
                placeholder="A"
                value={formData.rev}
                onChange={(e) => onChange({ ...formData, rev: e.target.value.toUpperCase() })}
                className="w-full bg-base-bg border border-base-border px-3 py-2 rounded-lg text-xs font-mono text-base-text focus:outline-none focus:border-base-accent"
              />
            </div>

            <div className="col-span-12 sm:col-span-5">
              <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted mb-1 block">
                Category / Type *
              </label>
              <select
                value={formData.category}
                onChange={(e) => onChange({ ...formData, category: e.target.value as BomItem['category'] })}
                className="w-full bg-base-bg border border-base-border px-3 py-2 rounded-lg text-xs text-base-text focus:outline-none focus:border-base-accent cursor-pointer"
              >
                <option value="plate">Plate</option>
                <option value="structural">Structural</option>
                <option value="hardware">Hardware</option>
                <option value="welding_consumable">Welding Consumable</option>
                <option value="paint">Paint / Coating</option>
                <option value="other">Other Component</option>
              </select>
            </div>
          </div>

          {/* Description & Sub-Assembly */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted mb-1 block">
                Description *
              </label>
              <input
                type="text"
                placeholder="e.g. Floor Plate Main Section"
                value={formData.description}
                onChange={(e) => onChange({ ...formData, description: e.target.value })}
                className="w-full bg-base-bg border border-base-border px-3 py-2 rounded-lg text-xs text-base-text focus:outline-none focus:border-base-accent"
                required
              />
            </div>

            <div>
              <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted mb-1 block">
                Stage / Sub-Assembly
              </label>
              <input
                type="text"
                placeholder="e.g. Floor Assembly"
                value={formData.subAssembly}
                onChange={(e) => onChange({ ...formData, subAssembly: e.target.value })}
                list="bom-stages-list"
                className="w-full bg-base-bg border border-base-border px-3 py-2 rounded-lg text-xs text-base-text focus:outline-none focus:border-base-accent"
              />
              <datalist id="bom-stages-list">
                {availableStages.map((st) => (
                  <option key={st} value={st} />
                ))}
              </datalist>
            </div>
          </div>

          {/* Material, Grade & Process Route */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-5">
              <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted mb-1 block">
                Material Specification *
              </label>
              <input
                type="text"
                placeholder="e.g. Bisalloy 400, Hardox 450"
                value={formData.material}
                onChange={(e) => onChange({ ...formData, material: e.target.value })}
                list="bom-materials-list"
                className="w-full bg-base-bg border border-base-border px-3 py-2 rounded-lg text-xs font-medium text-base-text focus:outline-none focus:border-base-accent"
                required
              />
              <datalist id="bom-materials-list">
                {availableMaterials.map((m, idx) => (
                  <option key={`mat_${m}_${idx}`} value={m} />
                ))}
              </datalist>
            </div>

            <div className="sm:col-span-3">
              <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted mb-1 block">
                Grade
              </label>
              <input
                type="text"
                placeholder="e.g. 350, 450"
                value={formData.grade}
                onChange={(e) => onChange({ ...formData, grade: e.target.value })}
                className="w-full bg-base-bg border border-base-border px-3 py-2 rounded-lg text-xs font-mono text-base-text focus:outline-none focus:border-base-accent"
              />
            </div>

            <div className="sm:col-span-4">
              <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted mb-1 block">
                Process Spec (PROS)
              </label>
              <input
                type="text"
                placeholder="DFX, F DFX, or leave blank"
                value={formData.pros}
                onChange={(e) => onChange({ ...formData, pros: e.target.value.toUpperCase() })}
                className="w-full bg-base-bg border border-base-border px-3 py-2 rounded-lg text-xs font-mono text-base-text focus:outline-none focus:border-base-accent"
              />
              <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                {prosPresets.map((preset) => (
                  <button
                    key={preset || 'direct'}
                    type="button"
                    onClick={() => onChange({ ...formData, pros: preset })}
                    className={`min-h-[34px] px-2.5 py-1 rounded-md text-[11px] font-mono border cursor-pointer ${
                      formData.pros.trim().toUpperCase() === preset
                        ? 'bg-base-accent text-base-accent-fg border-base-accent'
                        : 'bg-base-surface2 text-base-muted border-base-border hover:text-base-text'
                    }`}
                  >
                    {preset || 'Direct'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Linked Warehouse Raw Material */}
          <div>
            <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted mb-1 block">
              Linked Warehouse Raw Stock (Optional — Auto-Deduct on Cut)
            </label>
            <select
              value={formData.rawMaterialId}
              onChange={(e) => {
                const selected = rawMaterialChoices.find((m) => m.id === e.target.value);
                onChange({
                  ...formData,
                  rawMaterialId: e.target.value,
                  rawMaterialName: selected?.name || '',
                });
              }}
              className="w-full bg-base-bg border border-base-border px-3 py-2 rounded-lg text-xs text-base-text focus:outline-none focus:border-base-accent cursor-pointer"
            >
              <option value="">Auto-match by spec / part no</option>
              {rawMaterialChoices.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.currentStock.toLocaleString()} {m.unit} avail)
                </option>
              ))}
            </select>
          </div>

          {/* Quantity, Unit, Weight, Dimensions */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted mb-1 block">
                Quantity *
              </label>
              <input
                type="number"
                min={0.01}
                step="any"
                value={formData.quantity}
                onChange={(e) => onChange({ ...formData, quantity: Number(e.target.value) })}
                className="w-full bg-base-bg border border-base-border px-3 py-2 rounded-lg text-xs font-mono tabular-nums font-bold text-base-text focus:outline-none focus:border-base-accent"
                required
              />
            </div>

            <div>
              <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted mb-1 block">
                Unit *
              </label>
              <select
                value={formData.unit}
                onChange={(e) => onChange({ ...formData, unit: e.target.value as BomItem['unit'] })}
                className="w-full bg-base-bg border border-base-border px-3 py-2 rounded-lg text-xs text-base-text focus:outline-none focus:border-base-accent cursor-pointer"
              >
                <option value="pcs">pcs</option>
                <option value="kg">kg</option>
                <option value="m">m</option>
                <option value="m2">m2</option>
                <option value="set">set</option>
              </select>
            </div>

            <div>
              <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted mb-1 block">
                Wt / pcs (kg)
              </label>
              <input
                type="number"
                min={0}
                step="any"
                value={formData.weightPerUnit}
                onChange={(e) => onChange({ ...formData, weightPerUnit: Number(e.target.value) })}
                className="w-full bg-base-bg border border-base-border px-3 py-2 rounded-lg text-xs font-mono tabular-nums text-base-text focus:outline-none focus:border-base-accent"
              />
            </div>

            <div>
              <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted mb-1 block">
                Total Weight
              </label>
              <div className="w-full bg-base-surface2 border border-base-border px-3 py-2 rounded-lg text-xs font-mono tabular-nums font-bold text-base-accent">
                {totalCalcWeight.toLocaleString()} kg
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted mb-1 block">
                Length (mm)
              </label>
              <input
                type="number"
                min={0}
                step="any"
                placeholder="Optional"
                value={formData.lengthMm}
                onChange={(e) => onChange({ ...formData, lengthMm: e.target.value })}
                className="w-full bg-base-bg border border-base-border px-3 py-2 rounded-lg text-xs font-mono tabular-nums text-base-text focus:outline-none focus:border-base-accent"
              />
            </div>
            <div>
              <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted mb-1 block">
                Width (mm)
              </label>
              <input
                type="number"
                min={0}
                step="any"
                placeholder="Optional"
                value={formData.widthMm}
                onChange={(e) => onChange({ ...formData, widthMm: e.target.value })}
                className="w-full bg-base-bg border border-base-border px-3 py-2 rounded-lg text-xs font-mono tabular-nums text-base-text focus:outline-none focus:border-base-accent"
              />
            </div>
            <div>
              <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted mb-1 block">
                Dimensions Label
              </label>
              <input
                type="text"
                placeholder="e.g. 6000×2000×12mm"
                value={formData.dimensions}
                onChange={(e) => onChange({ ...formData, dimensions: e.target.value })}
                className="w-full bg-base-bg border border-base-border px-3 py-2 rounded-lg text-xs font-mono text-base-text focus:outline-none focus:border-base-accent"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted mb-1 block">
                Drawing Reference
              </label>
              <input
                type="text"
                placeholder="e.g. AB-DT-001"
                value={formData.drawingRef}
                onChange={(e) => onChange({ ...formData, drawingRef: e.target.value })}
                list="bom-drawings-list"
                className="w-full bg-base-bg border border-base-border px-3 py-2 rounded-lg text-xs font-mono text-base-text focus:outline-none focus:border-base-accent"
              />
              <datalist id="bom-drawings-list">
                {availableDrawings.map((d, idx) => (
                  <option key={`dwg_${d.number}_${idx}`} value={d.number}>
                    {d.label}
                  </option>
                ))}
              </datalist>
            </div>

            <div>
              <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted mb-1 block">
                Notes
              </label>
              <input
                type="text"
                placeholder="Fabrication or assembly notes..."
                value={formData.notes}
                onChange={(e) => onChange({ ...formData, notes: e.target.value })}
                className="w-full bg-base-bg border border-base-border px-3 py-2 rounded-lg text-xs text-base-text focus:outline-none focus:border-base-accent"
              />
            </div>
          </div>

          </div>

          <div className="px-4 sm:px-6 py-3.5 border-t border-base-border bg-base-surface2 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="w-full sm:w-auto min-h-[44px] px-4 py-2 border border-base-border bg-base-surface text-base-muted hover:text-base-text rounded-lg text-xs font-condensed font-bold uppercase cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full sm:w-auto min-h-[44px] px-5 py-2 bg-base-accent hover:bg-base-accent2 text-base-accent-fg rounded-lg text-xs font-condensed font-bold uppercase cursor-pointer"
            >
              {isSubmitting ? 'Saving...' : 'Save Item'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface PlateCalcModalProps {
  isOpen: boolean;
  onClose: () => void;
  data: {
    lengthMm: number;
    widthMm: number;
    thicknessMm: number;
    quantity: number;
    densityKey: 'wear_7.85' | 'mild_7.85' | 'ss_8.00' | 'al_2.70';
  };
  onChange: (data: PlateCalcModalProps['data']) => void;
  canApply: boolean;
  onApplyToNewItem: (dims: string, singleWeightKg: number, quantity: number, lengthMm: number, widthMm: number, materialHint: string) => void;
}

const DENSITY_OPTIONS: Record<PlateCalcModalProps['data']['densityKey'], { label: string; density: number; materialHint: string }> = {
  'wear_7.85': { label: 'Bisalloy / Hardox Steel (7.85 g/cm³)', density: 7.85, materialHint: 'Bisalloy 400' },
  'mild_7.85': { label: 'Structural Mild Steel SS400 (7.85 g/cm³)', density: 7.85, materialHint: 'MS Plate SS400' },
  'ss_8.00': { label: 'Stainless Steel 304/316 (8.00 g/cm³)', density: 8.0, materialHint: 'SS 304' },
  'al_2.70': { label: 'Aluminum 6061-T6 (2.70 g/cm³)', density: 2.7, materialHint: 'Al 6061-T6' },
};

export function BomPlateCalcModal({
  isOpen,
  onClose,
  data,
  onChange,
  canApply,
  onApplyToNewItem,
}: PlateCalcModalProps) {
  if (!isOpen) return null;

  const spec = DENSITY_OPTIONS[data.densityKey] || DENSITY_OPTIONS['wear_7.85'];
  const singleWeightKg =
    (data.lengthMm / 1000) * (data.widthMm / 1000) * (data.thicknessMm / 1000) * (spec.density * 1000);
  const totalWeightKg = singleWeightKg * Math.max(1, data.quantity || 1);
  const plateAreaM2 = (data.lengthMm / 1000) * (data.widthMm / 1000);

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-xs">
      <div className="bg-base-surface border border-base-border rounded-t-2xl sm:rounded-xl shadow-2xl w-full max-w-lg overflow-hidden max-h-[92vh] flex flex-col">
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-base-border flex items-center justify-between gap-2 bg-base-surface2 shrink-0">
          <h3 className="font-condensed font-extrabold text-sm sm:text-base uppercase tracking-wider text-base-text flex items-center gap-2 min-w-0">
            <Calculator className="h-5 w-5 text-base-accent shrink-0" />
            <span className="truncate">Steel Plate Mass Calculator</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-h-[42px] min-w-[42px] flex items-center justify-center text-base-muted hover:text-base-text hover:bg-base-surface rounded-lg cursor-pointer shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted mb-1 block">
                Length (mm)
              </label>
              <input
                type="number"
                value={data.lengthMm}
                onChange={(e) => onChange({ ...data, lengthMm: Number(e.target.value) || 0 })}
                className="w-full bg-base-bg border border-base-border px-3 py-2 rounded-lg text-xs text-base-text font-mono tabular-nums focus:outline-none focus:border-base-accent"
              />
            </div>
            <div>
              <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted mb-1 block">
                Width (mm)
              </label>
              <input
                type="number"
                value={data.widthMm}
                onChange={(e) => onChange({ ...data, widthMm: Number(e.target.value) || 0 })}
                className="w-full bg-base-bg border border-base-border px-3 py-2 rounded-lg text-xs text-base-text font-mono tabular-nums focus:outline-none focus:border-base-accent"
              />
            </div>
            <div>
              <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted mb-1 block">
                Thickness (mm)
              </label>
              <input
                type="number"
                value={data.thicknessMm}
                onChange={(e) => onChange({ ...data, thicknessMm: Number(e.target.value) || 0 })}
                className="w-full bg-base-bg border border-base-border px-3 py-2 rounded-lg text-xs text-base-text font-mono tabular-nums focus:outline-none focus:border-base-accent"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted mb-1 block">
                Material Density
              </label>
              <select
                value={data.densityKey}
                onChange={(e) => onChange({ ...data, densityKey: e.target.value as PlateCalcModalProps['data']['densityKey'] })}
                className="w-full bg-base-bg border border-base-border px-3 py-2 rounded-lg text-xs text-base-text focus:outline-none focus:border-base-accent cursor-pointer"
              >
                {Object.entries(DENSITY_OPTIONS).map(([key, opt]) => (
                  <option key={key} value={key}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted mb-1 block">
                Quantity (pcs)
              </label>
              <input
                type="number"
                min={1}
                value={data.quantity}
                onChange={(e) => onChange({ ...data, quantity: Math.max(1, Number(e.target.value) || 1) })}
                className="w-full bg-base-bg border border-base-border px-3 py-2 rounded-lg text-xs text-base-text font-mono tabular-nums focus:outline-none focus:border-base-accent"
              />
            </div>
          </div>

          <div className="p-4 bg-base-bg border border-base-border rounded-xl space-y-2.5 text-xs">
            <div className="flex justify-between items-center">
              <span className="text-base-muted">Plate Area</span>
              <span className="font-mono tabular-nums font-bold text-base-text">{plateAreaM2.toFixed(2)} m²</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-base-muted">Weight / Piece</span>
              <span className="font-mono tabular-nums font-bold text-base-text">{singleWeightKg.toFixed(1)} kg</span>
            </div>
            <div className="pt-2 border-t border-base-border flex justify-between items-center">
              <span className="font-condensed font-bold uppercase text-base-text">Total Batch Mass</span>
              <span className="text-lg font-mono tabular-nums font-bold text-base-accent">
                {totalWeightKg.toFixed(1)} kg
              </span>
            </div>

            {canApply && (
              <button
                type="button"
                onClick={() =>
                  onApplyToNewItem(
                    `${data.lengthMm}×${data.widthMm}×${data.thicknessMm}mm`,
                    Number(singleWeightKg.toFixed(1)),
                    Math.max(1, data.quantity || 1),
                    data.lengthMm,
                    data.widthMm,
                    spec.materialHint
                  )
                }
                className="w-full mt-2 min-h-[44px] py-2 bg-base-accent hover:bg-base-accent2 text-base-accent-fg rounded-lg text-xs font-condensed font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                Apply to New BOM Item
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

interface ImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedTemplate: BomTemplate | null;
  targetMode: 'new' | 'existing';
  onTargetModeChange: (m: 'new' | 'existing') => void;
  templateInfo: { name: string; model: string; truckModel: string; gaNumber: string; version: string };
  onTemplateInfoChange: (info: ImportModalProps['templateInfo']) => void;
  availableModels: string[];
  fileName: string;
  rawText: string;
  onFileUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onRawTextChange: (text: string) => void;
  parsedItems: BomItem[];
  skippedRows: number;
  importError: string;
  isImporting: boolean;
  onSaveImport: () => void;
}

export function BomImportModal({
  isOpen,
  onClose,
  selectedTemplate,
  targetMode,
  onTargetModeChange,
  templateInfo,
  onTemplateInfoChange,
  availableModels,
  fileName,
  rawText,
  onFileUpload,
  onRawTextChange,
  parsedItems,
  skippedRows,
  importError,
  isImporting,
  onSaveImport,
}: ImportModalProps) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-base-surface border border-base-border rounded-t-2xl sm:rounded-xl shadow-2xl max-w-4xl w-full overflow-hidden flex flex-col max-h-[92vh]">
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-base-border flex items-start sm:items-center justify-between gap-2 bg-base-surface2 shrink-0">
          <div className="min-w-0">
            <h3 className="font-condensed font-extrabold text-sm sm:text-base uppercase text-base-text flex items-center gap-2">
              <Upload className="h-4 w-4 text-base-accent shrink-0" />
              <span className="truncate">Import BOM (CSV / TSV / Excel)</span>
            </h3>
            <p className="text-xs text-base-muted mt-0.5">
              Upload a CSV/TSV file or paste rows directly copied from Excel
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-h-[42px] min-w-[42px] flex items-center justify-center hover:bg-base-surface rounded-lg text-base-muted hover:text-base-text cursor-pointer shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-4 sm:space-y-5">
          {importError && (
            <div className="p-3 bg-base-red-dim border border-base-red/30 text-base-red rounded-lg text-xs flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{importError}</span>
            </div>
          )}

          {/* Destination selector */}
          <div className="p-4 bg-base-bg border border-base-border rounded-xl space-y-3">
            <span className="text-xs font-condensed font-bold uppercase tracking-wider text-base-muted block">
              1. Destination
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label
                className={`p-3 rounded-lg border cursor-pointer flex items-start gap-2.5 ${
                  targetMode === 'new' ? 'bg-base-accent-dim/30 border-base-accent' : 'bg-base-surface border-base-border'
                }`}
              >
                <input
                  type="radio"
                  name="bomImportTarget"
                  checked={targetMode === 'new'}
                  onChange={() => onTargetModeChange('new')}
                  className="mt-0.5 accent-base-accent"
                />
                <div className="text-xs">
                  <span className="font-semibold block text-base-text">Create New BOM Template</span>
                  <span className="text-[11px] text-base-muted">Creates a new template document using the metadata below.</span>
                </div>
              </label>

              <label
                className={`p-3 rounded-lg border flex items-start gap-2.5 ${
                  !selectedTemplate ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
                } ${targetMode === 'existing' ? 'bg-base-accent-dim/30 border-base-accent' : 'bg-base-surface border-base-border'}`}
              >
                <input
                  type="radio"
                  name="bomImportTarget"
                  disabled={!selectedTemplate}
                  checked={targetMode === 'existing'}
                  onChange={() => onTargetModeChange('existing')}
                  className="mt-0.5 accent-base-accent"
                />
                <div className="text-xs">
                  <span className="font-semibold block text-base-text">
                    Append to Active ({selectedTemplate ? selectedTemplate.name : 'None selected'})
                  </span>
                  <span className="text-[11px] text-base-muted">Adds parsed items into the currently selected template.</span>
                </div>
              </label>
            </div>

            {targetMode === 'new' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                <div>
                  <label className="text-[11px] font-condensed font-bold uppercase text-base-muted block mb-1">
                    Template Name *
                  </label>
                  <input
                    type="text"
                    value={templateInfo.name}
                    onChange={(e) => onTemplateInfoChange({ ...templateInfo, name: e.target.value })}
                    className="w-full bg-base-surface border border-base-border px-3 py-1.5 rounded-lg text-xs text-base-text focus:outline-none focus:border-base-accent"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-condensed font-bold uppercase text-base-muted block mb-1">
                    GA Number
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. GA-930E-01"
                    value={templateInfo.gaNumber}
                    onChange={(e) => onTemplateInfoChange({ ...templateInfo, gaNumber: e.target.value })}
                    className="w-full bg-base-surface border border-base-border px-3 py-1.5 rounded-lg text-xs font-mono uppercase text-base-text focus:outline-none focus:border-base-accent"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-condensed font-bold uppercase text-base-muted block mb-1">
                    Model
                  </label>
                  <select
                    value={templateInfo.model}
                    onChange={(e) => onTemplateInfoChange({ ...templateInfo, model: e.target.value })}
                    className="w-full bg-base-surface border border-base-border px-3 py-1.5 rounded-lg text-xs text-base-text focus:outline-none focus:border-base-accent cursor-pointer"
                  >
                    {availableModels.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </div>

          {/* File upload & Paste */}
          <div className="p-4 bg-base-bg border border-base-border rounded-xl space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-condensed font-bold uppercase tracking-wider text-base-muted">
                2. Upload CSV/TSV or Paste from Excel
              </span>
              <span className="text-[11px] text-base-muted">Supported files: .csv, .tsv, .txt (for Excel, copy cells and paste below)</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="border-2 border-dashed border-base-border hover:border-base-accent/50 rounded-xl p-4 text-center flex flex-col items-center justify-center bg-base-surface transition-colors cursor-pointer relative">
                <input
                  type="file"
                  accept=".csv,.txt,.tsv"
                  onChange={onFileUpload}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                />
                <FileUp className="h-7 w-7 text-base-accent mb-2" />
                <p className="text-xs font-semibold text-base-text">
                  {fileName ? `Selected: ${fileName}` : 'Click to select CSV / TSV / TXT file'}
                </p>
                <p className="text-[11px] text-base-muted mt-1">
                  Columns: PART NO; REV; DESCRIPTION; LENGTH; WIDTH; GRADE; MATERIAL; MASS; PROS; QTY; SUB ASSY
                </p>
              </div>

              <textarea
                rows={5}
                placeholder="Or paste rows copied from Excel / CSV here..."
                value={rawText}
                onChange={(e) => onRawTextChange(e.target.value)}
                className="w-full bg-base-surface border border-base-border p-3 rounded-xl text-xs font-mono text-base-text focus:outline-none focus:border-base-accent resize-none"
              />
            </div>
          </div>

          {/* Preview */}
          {parsedItems.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-base-text flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-base-green" />
                  Preview: {parsedItems.length} item(s) ready
                  {skippedRows > 0 ? ` (${skippedRows} blank/invalid rows skipped)` : ''}
                </span>
                <span className="font-mono tabular-nums text-base-accent font-bold">
                  {parsedItems.reduce((sum, it) => sum + (it.totalWeight || 0), 0).toLocaleString()} kg total
                </span>
              </div>

              <div className="border border-base-border rounded-xl overflow-hidden max-h-60 overflow-y-auto text-xs bg-base-surface">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-base-surface2 border-b border-base-border text-[11px] font-condensed font-bold uppercase text-base-muted sticky top-0">
                    <tr>
                      <th className="p-2">#</th>
                      <th className="p-2">Part No</th>
                      <th className="p-2">Description</th>
                      <th className="p-2">Material</th>
                      <th className="p-2">PROS</th>
                      <th className="p-2">Sub Assy</th>
                      <th className="p-2 text-right">Qty</th>
                      <th className="p-2 text-right">Mass (kg)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-base-border/50 font-mono tabular-nums">
                    {parsedItems.map((it, idx) => (
                      <tr key={it.id || idx}>
                        <td className="p-2 text-base-muted">{idx + 1}</td>
                        <td className="p-2 font-bold text-base-accent">
                          {it.partNumber}
                          {it.rev ? ` (${it.rev})` : ''}
                        </td>
                        <td className="p-2 font-sans text-base-text max-w-[200px] truncate">{it.description}</td>
                        <td className="p-2 font-sans text-base-text">
                          {it.material}
                          {it.grade ? ` · ${it.grade}` : ''}
                        </td>
                        <td className="p-2 text-base-muted">{it.pros || 'Direct'}</td>
                        <td className="p-2 font-sans text-base-muted">{it.subAssembly || 'Main Body'}</td>
                        <td className="p-2 text-right font-bold">{it.quantity}</td>
                        <td className="p-2 text-right">{it.weightPerUnit || 0}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <div className="px-4 sm:px-6 py-3.5 border-t border-base-border bg-base-surface2 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
          <span className="text-xs text-base-muted text-center sm:text-left">
            {parsedItems.length > 0 ? `${parsedItems.length} item(s) parsed` : 'Upload CSV/TSV or paste text to preview'}
          </span>
          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 py-2 border border-base-border bg-base-surface text-base-text hover:bg-base-surface2 rounded-lg font-condensed font-bold text-xs uppercase cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={onSaveImport}
              disabled={parsedItems.length === 0 || isImporting}
              className="min-h-[44px] px-5 py-2 bg-base-accent hover:bg-base-accent2 disabled:opacity-50 text-base-accent-fg font-condensed font-bold text-xs uppercase tracking-wider rounded-lg flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Upload className="h-4 w-4" />
              {isImporting ? 'Importing...' : `Import ${parsedItems.length} Item(s)`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

interface GenerateMpModalProps {
  isOpen: boolean;
  onClose: () => void;
  template: BomTemplate | null;
  projects: Project[];
  selectedProjectId: string;
  onSelectProjectId: (id: string) => void;
  resolvedTargetProject: Project | null;
  unitMultiplier: number;
  onUnitMultiplierChange: (val: number) => void;
  dfxCounts: { total: number; withProcess: number; fDfx: number; dfx: number; noProcess: number };
  categoryScope: 'process_only' | 'plates_structural' | 'all';
  onCategoryScopeChange: (scope: 'process_only' | 'plates_structural' | 'all') => void;
  skipDuplicates: boolean;
  onSkipDuplicatesChange: (val: boolean) => void;
  stockingMode: 'warehouse' | 'wip_only';
  onStockingModeChange: (mode: 'warehouse' | 'wip_only') => void;
  existingMpPartNos: Set<string>;
  eligibleItems: BomItem[];
  itemsToGenerate: BomItem[];
  errorMsg: string;
  isGenerating: boolean;
  onGenerate: () => void;
}

export function BomGenerateMpModal({
  isOpen,
  onClose,
  template,
  projects,
  selectedProjectId,
  onSelectProjectId,
  resolvedTargetProject,
  unitMultiplier,
  onUnitMultiplierChange,
  dfxCounts,
  categoryScope,
  onCategoryScopeChange,
  skipDuplicates,
  onSkipDuplicatesChange,
  stockingMode,
  onStockingModeChange,
  existingMpPartNos,
  eligibleItems,
  itemsToGenerate,
  errorMsg,
  isGenerating,
  onGenerate,
}: GenerateMpModalProps) {
  if (!isOpen || !template) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-base-surface border border-base-border rounded-t-2xl sm:rounded-xl shadow-2xl max-w-3xl w-full overflow-hidden flex flex-col max-h-[92vh]">
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-base-border flex items-start sm:items-center justify-between gap-2 bg-base-surface2 shrink-0">
          <div className="flex items-start sm:items-center gap-2.5 min-w-0">
            <Layers className="h-5 w-5 text-base-accent shrink-0 mt-0.5 sm:mt-0" />
            <div className="min-w-0">
              <h3 className="font-condensed font-extrabold text-sm sm:text-base uppercase text-base-text">
                Generate to Material Processing
              </h3>
              <p className="text-xs text-base-muted font-mono truncate">
                {template.gaNumber ? `GA ${template.gaNumber} · ` : ''}
                {template.name}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-h-[42px] min-w-[42px] flex items-center justify-center hover:bg-base-surface rounded-lg text-base-muted hover:text-base-text cursor-pointer shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4">
          {errorMsg && (
            <div className="p-3 bg-base-red-dim border border-base-red/30 text-base-red rounded-lg text-xs flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Target Project */}
          <div className="p-3.5 bg-base-bg border border-base-border rounded-xl space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <label className="font-condensed font-bold uppercase text-base-text flex items-center gap-1.5">
                <Building2 className="h-4 w-4 text-base-accent" />
                Target Project
              </label>
              {resolvedTargetProject && (
                <span className="text-[11px] font-mono text-base-green font-semibold">
                  Selected: GA {resolvedTargetProject.gaNumber || 'Custom'}
                </span>
              )}
            </div>
            <select
              value={selectedProjectId}
              onChange={(e) => onSelectProjectId(e.target.value)}
              className="w-full bg-base-surface border border-base-border rounded-lg p-2 text-xs text-base-text font-medium focus:outline-none focus:border-base-accent"
            >
              {projects.length === 0 ? (
                <option value="">No projects available — create a project first</option>
              ) : (
                projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.client || p.name} (GA: {p.gaNumber || 'No GA'}) — {p.assemblies?.length || 1} unit(s)
                  </option>
                ))
              )}
            </select>
          </div>

          {/* Multiplier */}
          <div className="p-4 bg-base-bg border border-base-border rounded-xl space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <label className="text-xs font-condensed font-bold uppercase text-base-text flex items-center gap-1.5">
                  <Hash className="h-4 w-4 text-base-accent" />
                  Project Unit Multiplier
                </label>
                <p className="text-[11px] text-base-muted">
                  Multiplies base BOM quantity per unit by total project units.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={unitMultiplier}
                  onChange={(e) => onUnitMultiplierChange(Math.max(1, parseInt(e.target.value, 10) || 1))}
                  className="w-20 bg-base-surface border border-base-accent p-1.5 rounded-lg text-sm font-mono tabular-nums font-bold text-center text-base-text focus:outline-none"
                />
                <span className="text-xs font-condensed font-bold uppercase text-base-muted">Units</span>
              </div>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {[1, 2, 4, 6, 8, 10, 12, 16].map((u) => (
                <button
                  key={u}
                  type="button"
                  onClick={() => onUnitMultiplierChange(u)}
                  className={`min-h-[36px] px-3 py-1 rounded-md text-xs font-mono tabular-nums border cursor-pointer ${
                    unitMultiplier === u
                      ? 'bg-base-accent text-base-accent-fg border-base-accent font-bold'
                      : 'bg-base-surface text-base-muted border-base-border hover:text-base-text'
                  }`}
                >
                  {u}×
                </button>
              ))}
            </div>
          </div>

          {/* Breakdown & Policies */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3 bg-base-bg border border-base-border rounded-xl space-y-2">
              <span className="font-condensed font-bold uppercase text-base-muted block text-[11px]">
                Scope Filter ({dfxCounts.withProcess} processed / {dfxCounts.total} total)
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => onCategoryScopeChange('process_only')}
                  className={`min-h-[40px] py-1.5 px-1.5 rounded-lg text-[10px] font-condensed font-bold uppercase border cursor-pointer ${
                    categoryScope === 'process_only'
                      ? 'bg-base-accent text-base-accent-fg border-base-accent'
                      : 'bg-base-surface text-base-muted border-base-border'
                  }`}
                >
                  DFX ({dfxCounts.withProcess})
                </button>
                <button
                  type="button"
                  onClick={() => onCategoryScopeChange('plates_structural')}
                  className={`min-h-[40px] py-1.5 px-1.5 rounded-lg text-[10px] font-condensed font-bold uppercase border cursor-pointer ${
                    categoryScope === 'plates_structural'
                      ? 'bg-base-accent text-base-accent-fg border-base-accent'
                      : 'bg-base-surface text-base-muted border-base-border'
                  }`}
                >
                  Plate & Struct
                </button>
                <button
                  type="button"
                  onClick={() => onCategoryScopeChange('all')}
                  className={`min-h-[40px] py-1.5 px-1.5 rounded-lg text-[10px] font-condensed font-bold uppercase border cursor-pointer ${
                    categoryScope === 'all'
                      ? 'bg-base-accent text-base-accent-fg border-base-accent'
                      : 'bg-base-surface text-base-muted border-base-border'
                  }`}
                >
                  All ({dfxCounts.total})
                </button>
              </div>
            </div>

            <div className="p-3 bg-base-bg border border-base-border rounded-xl space-y-2">
              <span className="font-condensed font-bold uppercase text-base-muted block text-[11px]">
                Completion Stock Destination
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => onStockingModeChange('warehouse')}
                  className={`min-h-[40px] py-1.5 px-2 rounded-lg text-[10px] font-condensed font-bold uppercase border cursor-pointer ${
                    stockingMode === 'warehouse'
                      ? 'bg-base-green text-white border-base-green'
                      : 'bg-base-surface text-base-muted border-base-border'
                  }`}
                >
                  Auto-Stock Warehouse
                </button>
                <button
                  type="button"
                  onClick={() => onStockingModeChange('wip_only')}
                  className={`min-h-[40px] py-1.5 px-2 rounded-lg text-[10px] font-condensed font-bold uppercase border cursor-pointer ${
                    stockingMode === 'wip_only'
                      ? 'bg-base-accent text-base-accent-fg border-base-accent'
                      : 'bg-base-surface text-base-muted border-base-border'
                  }`}
                >
                  WIP Assembly Only
                </button>
              </div>
            </div>
          </div>

          <label className="flex items-center gap-2.5 p-3 bg-base-bg border border-base-border rounded-xl text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={skipDuplicates}
              onChange={(e) => onSkipDuplicatesChange(e.target.checked)}
              className="rounded border-base-border text-base-accent h-4 w-4"
            />
            <span>
              <strong className="text-base-text">Skip parts already in queue</strong>{' '}
              <span className="text-base-muted font-mono">({existingMpPartNos.size} existing part no.)</span>
            </span>
          </label>

          {/* Preview — Compact Cards on Phone (< sm) & Table on >= sm */}
          <div className="border border-base-border rounded-xl overflow-hidden max-h-56 overflow-y-auto text-xs">
            <div className="sm:hidden divide-y divide-base-border/60">
              {eligibleItems.length === 0 ? (
                <div className="p-6 text-center text-base-muted">
                  No items match the current scope filter.
                </div>
              ) : (
                eligibleItems.map((item, idx) => {
                  const procInfo = parseBomProcess(item);
                  const isDupe =
                    Boolean(item?.partNumber) &&
                    existingMpPartNos.has(String(item.partNumber || '').trim().toLowerCase());
                  const isSkipped = skipDuplicates && isDupe;

                  return (
                    <div key={`mp_card_${item.id || idx}`} className={`p-3 space-y-1 ${isSkipped ? 'opacity-45' : ''}`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold text-base-text truncate">{item.partNumber || '-'}</span>
                        <span className={isSkipped ? 'text-base-accent font-semibold text-[11px]' : 'text-base-green font-semibold text-[11px]'}>
                          {isSkipped ? 'Skipped' : 'Ready'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[11px] text-base-muted">
                        <span className="truncate">{procInfo.processLabel} · {item.material || item.description || '-'}</span>
                        <span className="font-mono tabular-nums font-bold text-base-accent shrink-0">
                          {item.quantity * Math.max(1, unitMultiplier)} {item.unit || 'pcs'}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <table className="hidden sm:table w-full text-left border-collapse">
              <thead className="bg-base-surface2 border-b border-base-border text-[10px] font-condensed font-bold uppercase text-base-muted sticky top-0">
                <tr>
                  <th className="p-2">Part No</th>
                  <th className="p-2">Route</th>
                  <th className="p-2">Material</th>
                  <th className="p-2 text-right">Qty ({unitMultiplier}×)</th>
                  <th className="p-2 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-base-border/50 font-mono tabular-nums">
                {eligibleItems.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-6 text-center text-base-muted font-sans">
                      No items match the current scope filter.
                    </td>
                  </tr>
                ) : (
                  eligibleItems.map((item, idx) => {
                    const procInfo = parseBomProcess(item);
                    const isDupe =
                      Boolean(item?.partNumber) &&
                      existingMpPartNos.has(String(item.partNumber || '').trim().toLowerCase());
                    const isSkipped = skipDuplicates && isDupe;

                    return (
                      <tr key={item.id || idx} className={isSkipped ? 'opacity-45' : ''}>
                        <td className="p-2 font-bold text-base-text">{item.partNumber || '-'}</td>
                        <td className="p-2 text-base-muted font-sans">{procInfo.processLabel}</td>
                        <td className="p-2 text-base-text font-sans">{item.material || item.description || '-'}</td>
                        <td className="p-2 text-right font-bold text-base-accent">
                          {item.quantity * Math.max(1, unitMultiplier)} {item.unit || 'pcs'}
                        </td>
                        <td className="p-2 text-center font-sans">
                          <span className={isSkipped ? 'text-base-accent font-medium' : 'text-base-green font-semibold'}>
                            {isSkipped ? 'Skipped' : 'Ready'}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="px-4 sm:px-5 py-3.5 border-t border-base-border bg-base-surface2 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
          <span className="text-xs text-base-muted font-mono tabular-nums text-center sm:text-left">
            {itemsToGenerate.length} part(s) ·{' '}
            {itemsToGenerate.reduce((acc, it) => acc + it.quantity * Math.max(1, unitMultiplier), 0)} total pcs
          </span>
          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 py-2 border border-base-border bg-base-surface text-base-text hover:bg-base-surface2 rounded-lg font-condensed font-bold text-xs uppercase cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={onGenerate}
              disabled={itemsToGenerate.length === 0 || isGenerating}
              className="min-h-[44px] px-4 py-2 bg-base-accent hover:bg-base-accent2 disabled:opacity-50 text-base-accent-fg font-condensed font-bold text-xs uppercase tracking-wider rounded-lg flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="h-4 w-4" />
              {isGenerating ? 'Generating...' : `Generate ${itemsToGenerate.length} Part(s)`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

interface DeleteModalProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
}

export function BomDeleteConfirmModal({
  isOpen,
  title,
  message,
  confirmLabel,
  onCancel,
  onConfirm,
}: DeleteModalProps) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
      <div className="bg-base-surface border border-base-border rounded-xl shadow-2xl w-full max-w-md p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-3 text-base-red">
          <AlertTriangle className="h-5 w-5 shrink-0" />
          <h3 className="font-condensed font-extrabold text-base uppercase tracking-wider text-base-text">
            {title}
          </h3>
        </div>
        <p className="text-xs text-base-muted leading-relaxed">{message}</p>
        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 pt-3 border-t border-base-border">
          <button
            type="button"
            onClick={onCancel}
            className="w-full sm:w-auto min-h-[44px] px-4 py-2 border border-base-border text-base-muted hover:text-base-text rounded-lg text-xs font-condensed font-bold uppercase cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="w-full sm:w-auto min-h-[44px] px-4 py-2 bg-base-red hover:bg-base-red/85 text-white rounded-lg text-xs font-condensed font-bold uppercase cursor-pointer"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
