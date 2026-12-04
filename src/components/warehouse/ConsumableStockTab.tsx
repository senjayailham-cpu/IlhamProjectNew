import React, { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  Edit2,
  Filter,
  Package,
  Plus,
  Search,
  ShoppingCart,
  Trash2,
  X,
} from 'lucide-react';
import {
  CurrencyCode,
  ExchangeRates,
  MaterialCategory,
  MaterialItem,
  MaterialUnit,
} from '../../types';
import { useUIStore } from '../../store';
import { formatCurrency, getConsumableRate } from '../../utils/costEngine';
import { ConsumableStockSummary, getStockHealth } from '../../utils/warehouseUtils';
import { showToast } from '../Toast';

interface ConsumableStockTabProps {
  items: MaterialItem[];
  summary: ConsumableStockSummary;
  stockSearchQuery: string;
  onStockSearchChange: (val: string) => void;
  stockCategoryFilter: string;
  onStockCategoryFilterChange: (val: string) => void;
  stockHealthFilter: 'all' | 'out' | 'low' | 'shortage';
  onStockHealthFilterChange: (val: 'all' | 'out' | 'low' | 'shortage') => void;
  currency: CurrencyCode;
  exchangeRates: ExchangeRates;
  canRequestMaterial: boolean;
  onAddMaterial?: (item: Omit<MaterialItem, 'id' | 'createdAt' | 'updatedAt'>) => void;
  onUpdateMaterial?: (id: string, updates: Partial<MaterialItem>) => void;
  onDeleteMaterial?: (id: string) => void;
  setDeleteConfirm?: (state: any) => void;
}

export const ConsumableStockTab: React.FC<ConsumableStockTabProps> = ({
  items,
  summary,
  stockSearchQuery,
  onStockSearchChange,
  stockCategoryFilter,
  onStockCategoryFilterChange,
  stockHealthFilter,
  onStockHealthFilterChange,
  currency,
  exchangeRates,
  canRequestMaterial,
  onAddMaterial,
  onUpdateMaterial,
  onDeleteMaterial,
  setDeleteConfirm,
}) => {
  const [editingStockId, setEditingStockId] = useState<string | null>(null);
  const [editingFields, setEditingFields] = useState<Partial<MaterialItem>>({});
  const [isAddStockOpen, setIsAddStockOpen] = useState(false);
  const [addError, setAddError] = useState('');
  const [newStockForm, setNewStockForm] = useState({
    name: '',
    category: 'Welding Consumable' as MaterialCategory,
    unit: 'pcs' as MaterialUnit,
    currentStock: 0,
    minStock: 0,
    unitCost: 0,
    location: '',
    notes: '',
  });

  const hasFilters =
    stockSearchQuery.trim() !== '' ||
    stockCategoryFilter !== 'all' ||
    stockHealthFilter !== 'all';

  const handleCreateConsumable = () => {
    if (!newStockForm.name.trim()) {
      setAddError('Item name is required.');
      return;
    }
    onAddMaterial?.({
      ...newStockForm,
      name: newStockForm.name.trim(),
      location: newStockForm.location.trim(),
      notes: newStockForm.notes.trim(),
    });
    setAddError('');
    setIsAddStockOpen(false);
    setNewStockForm({
      name: '',
      category: 'Welding Consumable',
      unit: 'pcs',
      currentStock: 0,
      minStock: 0,
      unitCost: 0,
      location: '',
      notes: '',
    });
    showToast('Consumable item added.', 'success');
  };

  return (
    <div className="space-y-5">
      {/* INTERACTIVE STOCK SUMMARY CARDS */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        <button
          type="button"
          onClick={() =>
            onStockHealthFilterChange(stockHealthFilter === 'out' ? 'all' : 'out')
          }
          className={`text-left bg-base-surface border rounded-xl p-4 flex items-center gap-3 transition-colors cursor-pointer ${
            stockHealthFilter === 'out'
              ? 'border-red-500 ring-1 ring-red-500/30'
              : 'border-base-border hover:border-red-500/40'
          }`}
        >
          <div className="p-2.5 bg-red-500/10 text-red-500 rounded-lg shrink-0">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div>
            <span className="block text-[11px] font-condensed font-bold text-base-muted uppercase tracking-wider">
              Out of Stock
            </span>
            <span className="text-xl font-mono font-black tabular-nums text-red-500 block">
              {summary.out}{' '}
              <span className="font-sans text-xs font-normal text-base-muted">
                items
              </span>
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            onStockHealthFilterChange(stockHealthFilter === 'low' ? 'all' : 'low')
          }
          className={`text-left bg-base-surface border rounded-xl p-4 flex items-center gap-3 transition-colors cursor-pointer ${
            stockHealthFilter === 'low'
              ? 'border-amber-500 ring-1 ring-amber-500/30'
              : 'border-base-border hover:border-amber-500/40'
          }`}
        >
          <div className="p-2.5 bg-amber-500/10 text-amber-500 rounded-lg shrink-0">
            <AlertCircle className="h-5 w-5" />
          </div>
          <div>
            <span className="block text-[11px] font-condensed font-bold text-base-muted uppercase tracking-wider">
              Low Stock Alert
            </span>
            <span className="text-xl font-mono font-black tabular-nums text-amber-600 dark:text-amber-400 block">
              {summary.low}{' '}
              <span className="font-sans text-xs font-normal text-base-muted">
                items
              </span>
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            onStockHealthFilterChange('all');
            onStockCategoryFilterChange('all');
          }}
          className={`text-left bg-base-surface border rounded-xl p-4 flex items-center gap-3 transition-colors cursor-pointer ${
            stockHealthFilter === 'all' && stockCategoryFilter === 'all'
              ? 'border-base-accent/60 ring-1 ring-base-accent/25'
              : 'border-base-border hover:border-base-accent/40'
          }`}
        >
          <div className="p-2.5 bg-blue-500/10 text-blue-500 rounded-lg shrink-0">
            <Package className="h-5 w-5" />
          </div>
          <div>
            <span className="block text-[11px] font-condensed font-bold text-base-muted uppercase tracking-wider">
              Total Consumables Listed
            </span>
            <span className="text-xl font-mono font-black tabular-nums text-blue-600 dark:text-blue-400 block">
              {summary.total}{' '}
              <span className="font-sans text-xs font-normal text-base-muted">
                types
              </span>
            </span>
          </div>
        </button>
      </div>

      {/* FILTER & ACTION BAR */}
      <div className="bg-base-surface border border-base-border p-3.5 rounded-xl flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2.5 items-center flex-1">
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-base-muted pointer-events-none" />
            <input
              type="text"
              placeholder="Search item, location, or notes..."
              value={stockSearchQuery}
              onChange={(e) => onStockSearchChange(e.target.value)}
              className="w-full pl-9 pr-3 py-2 bg-base-surface2 border border-base-border rounded-lg text-xs outline-none focus:border-base-accent text-base-text font-medium"
            />
          </div>

          <div className="relative">
            <select
              value={stockCategoryFilter}
              onChange={(e) => onStockCategoryFilterChange(e.target.value)}
              className="px-3 py-2 bg-base-surface2 border border-base-border rounded-lg text-xs outline-none focus:border-base-accent text-base-text font-semibold appearance-none pr-8 cursor-pointer"
            >
              <option value="all">All Categories</option>
              <option value="Welding Consumable">Welding Consumable</option>
              <option value="PPE">PPE</option>
              <option value="Wire">Wire</option>
              <option value="Tools & Equipment">Tools &amp; Equipment</option>
              <option value="Paint & Chemical">Paint &amp; Chemical</option>
            </select>
            <Filter className="absolute right-2.5 top-2.5 h-3.5 w-3.5 text-base-muted pointer-events-none" />
          </div>

          <button
            type="button"
            onClick={() =>
              onStockHealthFilterChange(
                stockHealthFilter === 'shortage' ? 'all' : 'shortage'
              )
            }
            className={`px-3 py-2 rounded-lg text-xs font-condensed font-bold uppercase tabular-nums border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              stockHealthFilter !== 'all'
                ? 'bg-red-600 text-white border-red-600'
                : 'bg-base-surface2 border-base-border text-base-muted hover:text-base-text'
            }`}
          >
            Low / Out ({summary.low + summary.out})
          </button>

          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                onStockSearchChange('');
                onStockCategoryFilterChange('all');
                onStockHealthFilterChange('all');
              }}
              className="text-xs font-semibold text-base-accent hover:underline cursor-pointer whitespace-nowrap shrink-0"
            >
              Reset
            </button>
          )}
        </div>

        <div className="flex items-center justify-between lg:justify-end gap-3">
          <span className="text-[11px] font-mono tabular-nums text-base-muted whitespace-nowrap">
            Showing {items.length} of {summary.total}
          </span>
          <button
            type="button"
            onClick={() => {
              setAddError('');
              setIsAddStockOpen((prev) => !prev);
            }}
            className="flex items-center justify-center gap-1.5 px-3.5 py-2 bg-base-accent hover:bg-base-accent/90 text-white rounded-lg text-xs font-condensed font-bold uppercase tracking-wider cursor-pointer transition-colors whitespace-nowrap shrink-0"
          >
            {isAddStockOpen ? (
              <X className="h-4 w-4" />
            ) : (
              <Plus className="h-4 w-4" />
            )}
            <span>{isAddStockOpen ? 'Close Form' : 'Add Consumable'}</span>
          </button>
        </div>
      </div>

      {/* ADD CONSUMABLE STOCK FORM */}
      {isAddStockOpen && (
        <div className="bg-base-surface border border-base-accent/50 p-5 rounded-xl space-y-4">
          <div className="flex items-center justify-between border-b border-base-border pb-3">
            <div className="flex items-center gap-2">
              <Package className="h-4 w-4 text-base-accent" />
              <span className="font-condensed font-black uppercase text-sm text-base-text tracking-wide">
                Add New Consumable Item
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsAddStockOpen(false)}
              className="p-1.5 rounded-lg hover:bg-base-surface2 text-base-muted hover:text-base-text cursor-pointer"
              aria-label="Close form"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {addError && (
            <div className="p-2.5 text-xs text-red-500 bg-red-500/10 border border-red-500/20 rounded-lg font-medium">
              {addError}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            <div className="space-y-1">
              <label className="text-base-muted uppercase font-bold text-[11px] font-condensed tracking-wider">
                Item Name <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                placeholder="e.g., Welding Glove Leather"
                value={newStockForm.name}
                onChange={(e) =>
                  setNewStockForm((p) => ({ ...p, name: e.target.value }))
                }
                className="w-full px-3 py-2 bg-base-surface2 border border-base-border rounded-lg text-xs outline-none focus:border-base-accent text-base-text font-semibold"
              />
            </div>

            <div className="space-y-1">
              <label className="text-base-muted uppercase font-bold text-[11px] font-condensed tracking-wider">
                Category
              </label>
              <select
                value={newStockForm.category}
                onChange={(e) =>
                  setNewStockForm((p) => ({
                    ...p,
                    category: e.target.value as MaterialCategory,
                  }))
                }
                className="w-full px-3 py-2 bg-base-surface2 border border-base-border rounded-lg text-xs outline-none focus:border-base-accent text-base-text font-semibold cursor-pointer"
              >
                <option value="Welding Consumable">Welding Consumable</option>
                <option value="PPE">PPE</option>
                <option value="Wire">Wire</option>
                <option value="Tools & Equipment">Tools &amp; Equipment</option>
                <option value="Paint & Chemical">Paint &amp; Chemical</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-base-muted uppercase font-bold text-[11px] font-condensed tracking-wider">
                Unit
              </label>
              <select
                value={newStockForm.unit}
                onChange={(e) =>
                  setNewStockForm((p) => ({
                    ...p,
                    unit: e.target.value as MaterialUnit,
                  }))
                }
                className="w-full px-3 py-2 bg-base-surface2 border border-base-border rounded-lg text-xs outline-none focus:border-base-accent text-base-text font-semibold cursor-pointer"
              >
                <option value="pcs">pcs</option>
                <option value="kg">kg</option>
                <option value="roll">roll</option>
                <option value="liter">liter</option>
                <option value="meter">meter</option>
                <option value="box">box</option>
                <option value="set">set</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-base-muted uppercase font-bold text-[11px] font-condensed tracking-wider">
                Current Stock
              </label>
              <input
                type="number"
                min="0"
                placeholder="0"
                value={newStockForm.currentStock || ''}
                onChange={(e) =>
                  setNewStockForm((p) => ({
                    ...p,
                    currentStock: parseFloat(e.target.value) || 0,
                  }))
                }
                className="w-full px-3 py-2 bg-base-surface2 border border-base-border rounded-lg text-xs outline-none focus:border-base-accent text-base-text font-mono tabular-nums font-semibold"
              />
            </div>

            <div className="space-y-1">
              <label className="text-base-muted uppercase font-bold text-[11px] font-condensed tracking-wider">
                Min Stock Limit
              </label>
              <input
                type="number"
                min="0"
                placeholder="10"
                value={newStockForm.minStock || ''}
                onChange={(e) =>
                  setNewStockForm((p) => ({
                    ...p,
                    minStock: parseFloat(e.target.value) || 0,
                  }))
                }
                className="w-full px-3 py-2 bg-base-surface2 border border-base-border rounded-lg text-xs outline-none focus:border-base-accent text-base-text font-mono tabular-nums font-semibold"
              />
            </div>

            <div className="space-y-1">
              <label className="text-base-muted uppercase font-bold text-[11px] font-condensed tracking-wider">
                Unit Price (IDR)
              </label>
              <input
                type="number"
                min="0"
                step="500"
                placeholder="e.g. 35000"
                value={newStockForm.unitCost || ''}
                onChange={(e) =>
                  setNewStockForm((p) => ({
                    ...p,
                    unitCost: parseFloat(e.target.value) || 0,
                  }))
                }
                className="w-full px-3 py-2 bg-base-surface2 border border-base-border rounded-lg text-xs outline-none focus:border-base-accent text-base-text font-mono tabular-nums font-semibold"
              />
            </div>

            <div className="space-y-1">
              <label className="text-base-muted uppercase font-bold text-[11px] font-condensed tracking-wider">
                Storage Location
              </label>
              <input
                type="text"
                placeholder="Shelf A-3, Bin 12"
                value={newStockForm.location}
                onChange={(e) =>
                  setNewStockForm((p) => ({ ...p, location: e.target.value }))
                }
                className="w-full px-3 py-2 bg-base-surface2 border border-base-border rounded-lg text-xs outline-none focus:border-base-accent text-base-text font-medium"
              />
            </div>

            <div className="space-y-1">
              <label className="text-base-muted uppercase font-bold text-[11px] font-condensed tracking-wider">
                Notes
              </label>
              <input
                type="text"
                placeholder="Brand, size, or standard..."
                value={newStockForm.notes}
                onChange={(e) =>
                  setNewStockForm((p) => ({ ...p, notes: e.target.value }))
                }
                className="w-full px-3 py-2 bg-base-surface2 border border-base-border rounded-lg text-xs outline-none focus:border-base-accent text-base-text font-medium"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-base-border">
            <button
              type="button"
              onClick={() => setIsAddStockOpen(false)}
              className="px-4 py-2 border border-base-border text-base-text font-condensed font-bold uppercase tracking-wider rounded-lg hover:bg-base-surface2 text-xs cursor-pointer whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleCreateConsumable}
              className="px-4 py-2 bg-base-accent text-white hover:bg-base-accent/90 font-condensed font-bold uppercase tracking-wider rounded-lg text-xs cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Check className="h-4 w-4" />
              <span>Create Consumable</span>
            </button>
          </div>
        </div>
      )}

      {/* TABLET & MOBILE CONSUMABLES CARD VIEW (< lg) */}
      <div className="lg:hidden grid grid-cols-1 md:grid-cols-2 gap-3">
        {items.length === 0 ? (
          <div className="col-span-full bg-base-surface border border-base-border rounded-xl py-10 px-4 text-center text-xs text-base-muted">
            No consumable items match current search or filter criteria.
          </div>
        ) : (
          items.map((m) => {
            const isEditing = editingStockId === m.id;
            const health = getStockHealth(m.currentStock, m.minStock);
            const unitRate = m.unitCost || getConsumableRate(m.id, m.name);
            const stockVal = (m.currentStock || 0) * unitRate;

            return (
              <div
                key={`cons_card_${m.id}`}
                className="bg-base-surface border border-base-border rounded-xl p-4 space-y-3"
              >
                {isEditing ? (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={editingFields.name || ''}
                        onChange={(e) =>
                          setEditingFields((p) => ({ ...p, name: e.target.value }))
                        }
                        placeholder="Consumable name"
                        className="w-full min-h-[40px] px-2.5 bg-base-surface2 border border-base-border rounded-lg text-xs outline-none focus:border-base-accent font-semibold"
                      />
                      <select
                        value={editingFields.category}
                        onChange={(e) =>
                          setEditingFields((p) => ({
                            ...p,
                            category: e.target.value as MaterialCategory,
                          }))
                        }
                        className="w-full min-h-[40px] px-2.5 bg-base-surface2 border border-base-border rounded-lg text-xs outline-none focus:border-base-accent cursor-pointer"
                      >
                        <option value="Welding Consumable">Welding Consumable</option>
                        <option value="PPE">PPE</option>
                        <option value="Wire">Wire</option>
                        <option value="Tools & Equipment">Tools &amp; Equipment</option>
                        <option value="Paint & Chemical">Paint &amp; Chemical</option>
                      </select>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-[11px]">
                      <div>
                        <span className="text-base-muted block mb-0.5">Stock</span>
                        <input
                          type="number"
                          min="0"
                          value={editingFields.currentStock ?? 0}
                          onChange={(e) =>
                            setEditingFields((p) => ({
                              ...p,
                              currentStock: parseFloat(e.target.value) || 0,
                            }))
                          }
                          className="w-full min-h-[40px] px-2 bg-base-surface2 border border-base-border rounded-lg font-mono font-bold text-xs outline-none focus:border-base-accent"
                        />
                      </div>
                      <div>
                        <span className="text-base-muted block mb-0.5">Min</span>
                        <input
                          type="number"
                          min="0"
                          value={editingFields.minStock ?? 0}
                          onChange={(e) =>
                            setEditingFields((p) => ({
                              ...p,
                              minStock: parseFloat(e.target.value) || 0,
                            }))
                          }
                          className="w-full min-h-[40px] px-2 bg-base-surface2 border border-base-border rounded-lg font-mono font-bold text-xs outline-none focus:border-base-accent"
                        />
                      </div>
                      <div>
                        <span className="text-base-muted block mb-0.5">Unit</span>
                        <select
                          value={editingFields.unit}
                          onChange={(e) =>
                            setEditingFields((p) => ({
                              ...p,
                              unit: e.target.value as MaterialUnit,
                            }))
                          }
                          className="w-full min-h-[40px] px-2 bg-base-surface2 border border-base-border rounded-lg text-xs outline-none focus:border-base-accent cursor-pointer"
                        >
                          <option value="pcs">pcs</option>
                          <option value="kg">kg</option>
                          <option value="roll">roll</option>
                          <option value="liter">liter</option>
                          <option value="meter">meter</option>
                          <option value="box">box</option>
                          <option value="set">set</option>
                        </select>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <div>
                        <span className="text-base-muted block mb-0.5">Unit Price</span>
                        <input
                          type="number"
                          min="0"
                          step="500"
                          value={editingFields.unitCost ?? 0}
                          onChange={(e) =>
                            setEditingFields((p) => ({
                              ...p,
                              unitCost: parseFloat(e.target.value) || 0,
                            }))
                          }
                          className="w-full min-h-[40px] px-2 bg-base-surface2 border border-base-border rounded-lg font-mono font-bold text-xs outline-none focus:border-base-accent"
                        />
                      </div>
                      <div>
                        <span className="text-base-muted block mb-0.5">Location</span>
                        <input
                          type="text"
                          value={editingFields.location || ''}
                          onChange={(e) =>
                            setEditingFields((p) => ({
                              ...p,
                              location: e.target.value,
                            }))
                          }
                          className="w-full min-h-[40px] px-2 bg-base-surface2 border border-base-border rounded-lg text-xs outline-none focus:border-base-accent"
                        />
                      </div>
                    </div>
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateMaterial?.(m.id, editingFields);
                          setEditingStockId(null);
                          showToast('Consumable updated.', 'success');
                        }}
                        className="flex-1 min-h-[42px] bg-emerald-600 text-white font-condensed font-bold uppercase text-xs rounded-lg hover:bg-emerald-700 cursor-pointer"
                      >
                        Save Changes
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingStockId(null)}
                        className="min-h-[42px] px-4 bg-base-surface2 border border-base-border text-base-text font-condensed font-bold uppercase text-xs rounded-lg hover:bg-base-surface3 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-sm text-base-text leading-snug">
                          {m.name}
                        </div>
                        <div className="text-[11px] text-base-muted mt-0.5">
                          {m.category} · {m.location || 'No Location'}
                        </div>
                        {m.notes && (
                          <div className="text-[11px] text-base-muted mt-0.5 line-clamp-1">
                            {m.notes}
                          </div>
                        )}
                      </div>
                      <span
                        className={`text-[11px] font-bold uppercase shrink-0 ${
                          health === 'out'
                            ? 'text-red-500'
                            : health === 'low'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {health === 'out' ? 'Out' : health === 'low' ? 'Low' : 'OK'}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 bg-base-surface2/60 border border-base-border rounded-lg p-2.5 text-[11px]">
                      <div>
                        <span className="text-base-muted block uppercase font-condensed font-bold">Stock / Min</span>
                        <span className={`font-mono font-bold tabular-nums text-xs ${
                          health === 'out'
                            ? 'text-red-500'
                            : health === 'low'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-base-text'
                        }`}>
                          {m.currentStock} / {m.minStock} {m.unit}
                        </span>
                      </div>
                      <div>
                        <span className="text-base-muted block uppercase font-condensed font-bold">Unit Price</span>
                        <span className="font-mono font-semibold tabular-nums text-xs text-emerald-600 dark:text-emerald-400">
                          {formatCurrency(unitRate, currency, exchangeRates)}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="text-base-muted block uppercase font-condensed font-bold">Value</span>
                        <span className="font-mono font-semibold tabular-nums text-xs text-base-text">
                          {formatCurrency(stockVal, currency, exchangeRates)}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-0.5">
                      {canRequestMaterial && (
                        <button
                          type="button"
                          onClick={() =>
                            useUIStore.getState().openQuickOrder({
                              category: 'consumable',
                              items: [
                                {
                                  materialId: m.id,
                                  qty: Math.max(
                                    1,
                                    (m.minStock > 0 ? m.minStock * 2 : 5) - m.currentStock
                                  ),
                                },
                              ],
                            })
                          }
                          className="flex-1 min-h-[40px] px-3 bg-base-accent/10 hover:bg-base-accent text-base-accent hover:text-white rounded-lg text-xs font-condensed font-bold uppercase flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <ShoppingCart className="h-3.5 w-3.5" />
                          <span>Quick Order</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setEditingStockId(m.id);
                          setEditingFields(m);
                        }}
                        className="min-h-[40px] px-3 bg-amber-500/10 hover:bg-amber-500/20 text-amber-600 dark:text-amber-400 rounded-lg text-xs font-condensed font-bold uppercase flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                        <span>Edit</span>
                      </button>
                      {onDeleteMaterial && (
                        <button
                          type="button"
                          onClick={() => {
                            if (setDeleteConfirm) {
                              setDeleteConfirm({
                                isOpen: true,
                                title: 'Delete Consumable Item',
                                message: `Are you sure you want to delete "${m.name}"?`,
                                onConfirm: () => {
                                  onDeleteMaterial(m.id);
                                  setDeleteConfirm((prev: any) => ({ ...prev, isOpen: false }));
                                },
                              });
                            } else {
                              onDeleteMaterial(m.id);
                            }
                          }}
                          className="min-h-[40px] min-w-[40px] flex items-center justify-center hover:bg-red-500/10 text-base-muted hover:text-red-500 border border-base-border rounded-lg transition-colors cursor-pointer"
                          title="Delete Item"
                          aria-label={`Delete ${m.name}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* CONSUMABLES STOCK TABLE (>= lg) */}
      <div className="hidden lg:block bg-base-surface border border-base-border rounded-xl overflow-hidden">
        <div className="overflow-x-auto overflow-y-auto max-h-[65vh]">
          <table className="w-full text-left border-collapse text-xs min-w-[980px]">
            <thead className="sticky top-0 z-10 bg-base-surface2">
              <tr className="border-b border-base-border text-base-muted font-bold font-condensed uppercase tracking-wider text-[11px]">
                <th className="py-2.5 px-3.5">Consumable Name</th>
                <th className="py-2.5 px-3.5">Category</th>
                <th className="py-2.5 px-3.5">Unit</th>
                <th className="py-2.5 px-3.5 text-right">Stock</th>
                <th className="py-2.5 px-3.5 text-right">Min</th>
                <th className="py-2.5 px-3.5 text-right">Unit Price</th>
                <th className="py-2.5 px-3.5 text-right">Stock Value</th>
                <th className="py-2.5 px-3.5">Location</th>
                <th className="py-2.5 px-3.5 text-center">Health</th>
                <th className="py-2.5 px-3.5 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-base-border">
              {items.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-10 px-4 text-center text-base-muted">
                    No consumable items match current search or filter criteria.
                  </td>
                </tr>
              ) : (
                items.map((m) => {
                  const isEditing = editingStockId === m.id;
                  const health = getStockHealth(m.currentStock, m.minStock);

                  return (
                    <tr
                      key={m.id}
                      className="hover:bg-base-surface2/40 transition-colors"
                    >
                      <td className="py-2.5 px-3.5 font-semibold text-base-text">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editingFields.name || ''}
                            onChange={(e) =>
                              setEditingFields((p) => ({
                                ...p,
                                name: e.target.value,
                              }))
                            }
                            className="w-full px-2 py-1 bg-base-surface border border-base-border rounded text-xs outline-none focus:border-base-accent font-semibold"
                          />
                        ) : (
                          <div>
                            <span>{m.name}</span>
                            {m.notes && (
                              <span
                                className="block text-[11px] font-normal text-base-muted truncate max-w-[220px]"
                                title={m.notes}
                              >
                                {m.notes}
                              </span>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="py-2.5 px-3.5 text-base-muted">
                        {isEditing ? (
                          <select
                            value={editingFields.category}
                            onChange={(e) =>
                              setEditingFields((p) => ({
                                ...p,
                                category: e.target.value as MaterialCategory,
                              }))
                            }
                            className="px-2 py-1 bg-base-surface border border-base-border rounded text-xs outline-none focus:border-base-accent cursor-pointer"
                          >
                            <option value="Welding Consumable">
                              Welding Consumable
                            </option>
                            <option value="PPE">PPE</option>
                            <option value="Wire">Wire</option>
                            <option value="Tools & Equipment">
                              Tools &amp; Equipment
                            </option>
                            <option value="Paint & Chemical">
                              Paint &amp; Chemical
                            </option>
                          </select>
                        ) : (
                          <span>{m.category}</span>
                        )}
                      </td>

                      <td className="py-2.5 px-3.5 font-mono text-base-muted">
                        {isEditing ? (
                          <select
                            value={editingFields.unit}
                            onChange={(e) =>
                              setEditingFields((p) => ({
                                ...p,
                                unit: e.target.value as MaterialUnit,
                              }))
                            }
                            className="px-2 py-1 bg-base-surface border border-base-border rounded text-xs outline-none focus:border-base-accent cursor-pointer"
                          >
                            <option value="pcs">pcs</option>
                            <option value="kg">kg</option>
                            <option value="roll">roll</option>
                            <option value="liter">liter</option>
                            <option value="meter">meter</option>
                            <option value="box">box</option>
                            <option value="set">set</option>
                          </select>
                        ) : (
                          m.unit
                        )}
                      </td>

                      <td className="py-2.5 px-3.5 text-right font-mono font-bold tabular-nums">
                        {isEditing ? (
                          <input
                            type="number"
                            min="0"
                            value={editingFields.currentStock ?? 0}
                            onChange={(e) =>
                              setEditingFields((p) => ({
                                ...p,
                                currentStock: parseFloat(e.target.value) || 0,
                              }))
                            }
                            className="w-20 text-right px-2 py-1 bg-base-surface border border-base-border rounded text-xs outline-none focus:border-base-accent font-bold"
                          />
                        ) : (
                          <span
                            className={
                              health === 'out'
                                ? 'text-red-500'
                                : health === 'low'
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-base-text'
                            }
                          >
                            {m.currentStock}
                          </span>
                        )}
                      </td>

                      <td className="py-2.5 px-3.5 text-right font-mono tabular-nums text-base-muted">
                        {isEditing ? (
                          <input
                            type="number"
                            min="0"
                            value={editingFields.minStock ?? 0}
                            onChange={(e) =>
                              setEditingFields((p) => ({
                                ...p,
                                minStock: parseFloat(e.target.value) || 0,
                              }))
                            }
                            className="w-20 text-right px-2 py-1 bg-base-surface border border-base-border rounded text-xs outline-none focus:border-base-accent font-bold"
                          />
                        ) : (
                          m.minStock
                        )}
                      </td>

                      <td className="py-2.5 px-3.5 text-right font-mono tabular-nums text-xs">
                        {isEditing ? (
                          <input
                            type="number"
                            min="0"
                            step="500"
                            value={editingFields.unitCost ?? 0}
                            onChange={(e) =>
                              setEditingFields((p) => ({
                                ...p,
                                unitCost: parseFloat(e.target.value) || 0,
                              }))
                            }
                            className="w-24 text-right px-2 py-1 bg-base-surface border border-base-border rounded text-xs outline-none focus:border-base-accent font-bold"
                          />
                        ) : (
                          <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                            {formatCurrency(
                              m.unitCost || getConsumableRate(m.id, m.name),
                              currency,
                              exchangeRates
                            )}
                          </span>
                        )}
                      </td>

                      <td className="py-2.5 px-3.5 text-right font-mono tabular-nums text-xs text-base-text font-semibold">
                        {formatCurrency(
                          (m.currentStock || 0) *
                            (m.unitCost || getConsumableRate(m.id, m.name)),
                          currency,
                          exchangeRates
                        )}
                      </td>

                      <td className="py-2.5 px-3.5 text-base-muted">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editingFields.location || ''}
                            onChange={(e) =>
                              setEditingFields((p) => ({
                                ...p,
                                location: e.target.value,
                              }))
                            }
                            className="w-full px-2 py-1 bg-base-surface border border-base-border rounded text-xs outline-none focus:border-base-accent"
                          />
                        ) : (
                          m.location || '—'
                        )}
                      </td>

                      <td className="py-2.5 px-3.5 text-center whitespace-nowrap">
                        <span
                          className={`text-[11px] font-bold uppercase ${
                            health === 'out'
                              ? 'text-red-500'
                              : health === 'low'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {health === 'out'
                            ? 'Out'
                            : health === 'low'
                              ? 'Low'
                              : 'OK'}
                        </span>
                      </td>

                      <td className="py-2.5 px-3.5">
                        <div className="flex items-center justify-center gap-1">
                          {isEditing ? (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  onUpdateMaterial?.(m.id, editingFields);
                                  setEditingStockId(null);
                                  showToast('Consumable updated.', 'success');
                                }}
                                className="px-2.5 py-1 bg-emerald-600 text-white font-bold uppercase text-[11px] rounded-md hover:bg-emerald-700 cursor-pointer"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingStockId(null)}
                                className="px-2.5 py-1 bg-base-surface2 border border-base-border text-base-text font-bold uppercase text-[11px] rounded-md hover:bg-base-surface3 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <>
                              {canRequestMaterial && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    useUIStore.getState().openQuickOrder({
                                      category: 'consumable',
                                      items: [
                                        {
                                          materialId: m.id,
                                          qty: Math.max(
                                            1,
                                            (m.minStock > 0 ? m.minStock * 2 : 5) -
                                              m.currentStock
                                          ),
                                        },
                                      ],
                                    })
                                  }
                                  className="p-1.5 hover:bg-base-accent/15 text-base-accent rounded-md transition-colors cursor-pointer"
                                  title={`Quick order ${m.name}`}
                                >
                                  <ShoppingCart className="h-3.5 w-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingStockId(m.id);
                                  setEditingFields(m);
                                }}
                                className="p-1.5 hover:bg-amber-500/15 text-amber-600 dark:text-amber-400 rounded-md transition-colors cursor-pointer"
                                title="Edit Consumable Item"
                              >
                                <Edit2 className="h-3.5 w-3.5" />
                              </button>
                              {onDeleteMaterial && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (setDeleteConfirm) {
                                      setDeleteConfirm({
                                        isOpen: true,
                                        title: 'Delete Consumable Item',
                                        message: `Are you sure you want to delete "${m.name}"?`,
                                        onConfirm: () => {
                                          onDeleteMaterial(m.id);
                                          setDeleteConfirm((prev: any) => ({
                                            ...prev,
                                            isOpen: false,
                                          }));
                                        },
                                      });
                                    } else {
                                      onDeleteMaterial(m.id);
                                    }
                                  }}
                                  className="p-1.5 hover:bg-red-500/10 text-base-muted hover:text-red-500 rounded-md transition-colors cursor-pointer"
                                  title="Delete Item"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
