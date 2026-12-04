import React, { useState, useMemo, useRef, useEffect } from 'react';
import * as XLSX from 'xlsx';
import { can } from '../utils/permissions';
import { useAppStore, useUIStore } from '../store';
import { findMatchingMaterialForDeepLink } from '../utils/deepLinkUtils';
import {
  filterConsumptionLogs,
  filterMaterialRequests,
  filterMaterialStock,
  getEffectiveStockType,
  getMaterialStockSummary,
  getStockHealth,
} from '../utils/warehouseUtils';
import { showToast } from './Toast';
import { MaterialRequestsTab } from './warehouse/MaterialRequestsTab';
import { ConsumptionLogsTab } from './warehouse/ConsumptionLogsTab';
import {
  MaterialItem,
  MaterialRequest,
  MaterialConsumptionLog,
  Project,
  User,
  MaterialCategory,
  MaterialUnit,
  MaterialRequestStatus,
  MaterialRequestUrgency,
  MaterialRequestLine,
} from '../types';
import {
  Package,
  Plus,
  Search,
  Trash2,
  Check,
  X,
  AlertTriangle,
  TrendingDown,
  Clock,
  Download,
  Upload,
  ShoppingCart,
} from 'lucide-react';

interface MaterialsViewProps {
  materials?: MaterialItem[];
  materialRequests?: MaterialRequest[];
  consumptionLogs?: MaterialConsumptionLog[];
  projects?: Project[];
  currentUser?: User;
  onAddMaterial: (item: Omit<MaterialItem, 'id' | 'createdAt' | 'updatedAt'>) => void;
  onUpdateMaterialStock: (id: string, newStock: number) => void;
  onUpdateMaterial?: (id: string, updates: Partial<MaterialItem>) => void;
  onDeleteMaterial: (id: string) => void;
  onAddMaterialRequest: (mr: Omit<MaterialRequest, 'id' | 'mrNo'>) => void;
  onUpdateMaterialRequestStatus: (
    id: string,
    status: MaterialRequestStatus,
    extra?: { approvedBy?: string; rejectedReason?: string; issuedBy?: string }
  ) => void;
  onDeleteMaterialRequest: (id: string) => void;
  onAddConsumptionLog?: (log: Omit<MaterialConsumptionLog, 'id'>) => Promise<void>;
  setDeleteConfirm?: (state: any) => void;
}

const UNITS: MaterialUnit[] = [
  'kg',
  'pcs',
  'roll',
  'liter',
  'meter',
  'box',
  'set',
];

export default function MaterialsView({
  materials: propMaterials = [],
  materialRequests: propMaterialRequests = [],
  consumptionLogs: propConsumptionLogs = [],
  projects: propProjects = [],
  currentUser: propUser,
  onAddMaterial,
  onUpdateMaterialStock,
  onUpdateMaterial,
  onDeleteMaterial,
  onAddMaterialRequest,
  onUpdateMaterialRequestStatus,
  onDeleteMaterialRequest,
  onAddConsumptionLog,
  setDeleteConfirm,
}: MaterialsViewProps) {
  const storeMaterials = useAppStore((s) => s.materials);
  const storeMaterialRequests = useAppStore((s) => s.materialRequests);
  const storeConsumptionLogs = useAppStore((s) => s.consumptionLogs);
  const storeProjects = useAppStore((s) => s.projects);
  const storeCurrentUser = useAppStore((s) => s.currentUser);

  const materials = propMaterials?.length ? propMaterials : storeMaterials;
  const materialRequests = propMaterialRequests?.length
    ? propMaterialRequests
    : storeMaterialRequests;
  const consumptionLogs = propConsumptionLogs?.length
    ? propConsumptionLogs
    : storeConsumptionLogs;
  const projects = propProjects?.length ? propProjects : storeProjects;
  const currentUser =
    propUser || storeCurrentUser || { id: '', name: 'Guest', role: 'Viewer' as any };

  const isSubmittingRef = useRef<boolean>(false);
  const [isBusy, setIsBusy] = useState(false);

  // Delete confirm modal fallback
  const [deleteConfirmModal, setDeleteConfirmModal] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
  }>({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {},
  });

  const handleDeleteClick = (title: string, message: string, action: () => void) => {
    if (setDeleteConfirm) {
      setDeleteConfirm({
        isOpen: true,
        title,
        message,
        onConfirm: () => {
          action();
          setDeleteConfirm((prev: any) => ({ ...prev, isOpen: false }));
        },
      });
    } else {
      setDeleteConfirmModal({
        isOpen: true,
        title,
        message,
        onConfirm: () => {
          action();
          setDeleteConfirmModal((prev) => ({ ...prev, isOpen: false }));
        },
      });
    }
  };

  // Sub-tabs: Stock Inventory, Material Requests, Consumption Logs
  const [activeTab, setActiveTab] = useState<'stock' | 'requests' | 'logs'>('stock');

  // Permissions
  const canManageMaterials = useMemo(
    () =>
      can(currentUser, 'manageMaterials') ||
      currentUser?.role === 'admin' ||
      currentUser?.role === 'manager',
    [currentUser]
  );
  const canRequestMaterial = useMemo(
    () => can(currentUser, 'requestMaterial'),
    [currentUser]
  );
  const canIssueMaterial = useMemo(
    () => can(currentUser, 'issueMaterial'),
    [currentUser]
  );
  const canDeleteMaterials = useMemo(
    () => currentUser?.role === 'admin',
    [currentUser]
  );

  const pendingDeepLink = useUIStore((s) => s.pendingDeepLink);
  const clearDeepLink = useUIStore((s) => s.clearDeepLink);

  // Tab 1 — Stock Inventory filters
  const [stockSearch, setStockSearch] = useState('');
  const [stockTypeFilter, setStockTypeFilter] = useState<
    'all' | 'raw_material' | 'processed_part'
  >('all');
  const [stockHealthFilter, setStockHealthFilter] = useState<
    'all' | 'out' | 'low' | 'shortage'
  >('all');
  const [isAddingMaterial, setIsAddingMaterial] = useState(false);

  // Add material form state
  const [newMatName, setNewMatName] = useState('');
  const [newMatPartNumber, setNewMatPartNumber] = useState('');
  const [newMatStockType, setNewMatStockType] = useState<
    'raw_material' | 'processed_part' | 'general'
  >('raw_material');
  const [newMatUnit, setNewMatUnit] = useState<MaterialUnit>('pcs');
  const [newMatCurrentStock, setNewMatCurrentStock] = useState('0');
  const [newMatMinStock, setNewMatMinStock] = useState('0');
  const [newMatLocation, setNewMatLocation] = useState('');
  const [newMatNotes, setNewMatNotes] = useState('');
  const [addMaterialError, setAddMaterialError] = useState('');

  // Tab 2 — Material Requests state & filters
  const [mrStatusFilter, setMrStatusFilter] = useState<string>('All');
  const [mrProjectFilter, setMrProjectFilter] = useState<string>('All');
  const [mrSearch, setMrSearch] = useState<string>('');
  const [isCreatingRequest, setIsCreatingRequest] = useState(false);
  const [mrProjectId, setMrProjectId] = useState('');
  const [mrAssemblyId, setMrAssemblyId] = useState('');
  const [mrUrgency, setMrUrgency] = useState<MaterialRequestUrgency>('Normal');
  const [mrNotes, setMrNotes] = useState('');
  const [mrLines, setMrLines] = useState<Array<{ materialId: string; qty: string }>>([]);
  const [mrError, setMrError] = useState('');
  const [rejectingMrId, setRejectingMrId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // Tab 3 — Consumption Logs state & filters
  const [logSearch, setLogSearch] = useState('');
  const [isAddingLog, setIsAddingLog] = useState(false);
  const [logDate, setLogDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [logMaterialId, setLogMaterialId] = useState('');
  const [logQty, setLogQty] = useState('');
  const [logProjectId, setLogProjectId] = useState('');
  const [logAssemblyId, setLogAssemblyId] = useState('');
  const [logNotes, setLogNotes] = useState('');
  const [logError, setLogError] = useState('');
  const [stockWarning, setStockWarning] = useState<string | null>(null);
  const [stockWarningPending, setStockWarningPending] = useState<boolean>(false);

  useEffect(() => {
    if (!isAddingLog) {
      setStockWarning(null);
      setStockWarningPending(false);
    }
  }, [isAddingLog]);

  const activeProjects = useMemo(
    () => projects.filter((p) => !p.isArchived && p.status !== 'completed'),
    [projects]
  );

  const stockSummary = useMemo(
    () => getMaterialStockSummary(materials),
    [materials]
  );

  const pendingRequestsCount = useMemo(
    () => materialRequests.filter((mr) => mr.status === 'Submitted').length,
    [materialRequests]
  );

  // Consume incoming Warehouse / Materials deep link
  useEffect(() => {
    if (!pendingDeepLink || pendingDeepLink.tab !== 'materials') return;

    if (pendingDeepLink.openRequestFor) {
      const reqFor = pendingDeepLink.openRequestFor;
      const matched = findMatchingMaterialForDeepLink(materials, {
        materialId: reqFor.materialId,
        materialName: reqFor.materialName,
      });
      setActiveTab('requests');
      setIsCreatingRequest(true);
      setMrError('');
      setMrProjectId(reqFor.projectId || '');
      setMrAssemblyId(reqFor.assemblyId || '');
      setMrLines([
        {
          materialId: matched ? matched.id : '',
          qty: String(reqFor.qty && reqFor.qty > 0 ? reqFor.qty : 1),
        },
      ]);
      if (!matched && reqFor.materialName) {
        setMrNotes(`BOM Shortage: ${reqFor.materialName}`);
      }
      clearDeepLink();
      return;
    }

    setActiveTab(pendingDeepLink.materialTab || 'stock');
    if (pendingDeepLink.searchQuery !== undefined) {
      setStockSearch(pendingDeepLink.searchQuery);
    }
    setStockTypeFilter(pendingDeepLink.stockTypeFilter ?? 'all');
    setStockHealthFilter(pendingDeepLink.onlyShortage ? 'shortage' : 'all');
    clearDeepLink();
  }, [pendingDeepLink, materials, clearDeepLink]);

  const filteredMaterials = useMemo(
    () =>
      filterMaterialStock(materials, {
        search: stockSearch,
        stockType: stockTypeFilter,
        healthFilter: stockHealthFilter,
      }),
    [materials, stockSearch, stockTypeFilter, stockHealthFilter]
  );

  const filteredRequests = useMemo(
    () =>
      filterMaterialRequests(materialRequests, {
        status: mrStatusFilter,
        projectId: mrProjectFilter,
        search: mrSearch,
      }),
    [materialRequests, mrStatusFilter, mrProjectFilter, mrSearch]
  );

  const filteredLogs = useMemo(
    () => filterConsumptionLogs(consumptionLogs, logSearch),
    [consumptionLogs, logSearch]
  );

  const handleDownloadTemplate = () => {
    try {
      const headers = [
        'Name',
        'Part Number',
        'Category',
        'Unit',
        'Current Stock',
        'Min Stock',
        'Location',
        'Notes',
      ];
      const sampleRows = [
        [
          'Welding Wire ER70S-6 1.2mm',
          'WW-ER70S6-12',
          'Welding Consumable',
          'kg',
          50,
          10,
          'Rack A-1',
          'For MIG welding',
        ],
        [
          'Safety Helmet',
          'PPE-HLM-01',
          'PPE',
          'pcs',
          20,
          5,
          'Storage Room',
          'Full face shield type',
        ],
        [
          'Thinner NC',
          'PAINT-THN-NC',
          'Paint & Chemical',
          'liter',
          15,
          3,
          'Chemical Cabinet',
          'Flammable — store safely',
        ],
      ];
      const cols = [
        { wch: 35 },
        { wch: 20 },
        { wch: 25 },
        { wch: 10 },
        { wch: 15 },
        { wch: 12 },
        { wch: 20 },
        { wch: 35 },
      ];

      const guideHeaders = ['Column', 'Required', 'Format', 'Description'];
      const guideRows = [
        ['Name', 'Yes', 'Text', 'Material name, must be unique'],
        ['Part Number', 'No', 'Text', 'Drawing or catalog Part Number (e.g. PN-10293)'],
        [
          'Category',
          'Yes',
          'Text',
          'Must be one of: Welding Consumable, PPE, Tools & Equipment, Paint & Chemical, Other',
        ],
        [
          'Unit',
          'Yes',
          'Text',
          'Must be one of: kg, pcs, roll, liter, meter, box, set',
        ],
        ['Current Stock', 'Yes', 'Number', 'Current quantity in stock (number only)'],
        ['Min Stock', 'Yes', 'Number', 'Minimum stock threshold for low-stock alert'],
        ['Location', 'No', 'Text', 'Storage location (e.g. Rack A-1, Shelf B)'],
        ['Notes', 'No', 'Text', 'Additional notes about this material'],
      ];

      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.aoa_to_sheet([headers, ...sampleRows]);
      ws['!cols'] = cols;
      XLSX.utils.book_append_sheet(wb, ws, 'Template Import');

      const wsGuide = XLSX.utils.aoa_to_sheet([guideHeaders, ...guideRows]);
      wsGuide['!cols'] = [{ wch: 20 }, { wch: 12 }, { wch: 15 }, { wch: 60 }];
      XLSX.utils.book_append_sheet(wb, wsGuide, 'Guide');

      XLSX.writeFile(wb, 'Material_Stock_Template.xlsx');
      showToast('Template downloaded.', 'success');
    } catch (err: any) {
      showToast(`Error creating template: ${err?.message || 'Unknown error'}`, 'error');
    }
  };

  const triggerExcelUpload = () => {
    const inputEl = document.getElementById(
      'mat-excel-input-file'
    ) as HTMLInputElement | null;
    if (inputEl) inputEl.click();
  };

  const handleFileChange = (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files && ev.target.files[0];
    if (!file) return;

    const r = new FileReader();
    r.onload = (e) => {
      try {
        const dataArr = new Uint8Array(e.target?.result as ArrayBuffer);
        const wb = XLSX.read(dataArr, { type: 'array' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(ws, { defval: '' });

        if (!rows.length) {
          showToast('No data found in the spreadsheet.', 'warning');
          return;
        }

        const norm = (s: any) => s.toString().trim().toLowerCase();
        const findKey = (row: any, ...variants: string[]) => {
          const keys = Object.keys(row);
          for (const v of variants) {
            const f = keys.find((k) => norm(k) === norm(v));
            if (f) return f;
          }
          return null;
        };

        const first = rows[0] as any;
        const kName = findKey(first, 'name', 'material name', 'nama', 'item');
        const kPartNo = findKey(
          first,
          'part number',
          'partnumber',
          'part no',
          'partno',
          'no. part',
          'part_number',
          'no part'
        );
        const kCat = findKey(first, 'category', 'kategori', 'type', 'tipe');
        const kUnit = findKey(first, 'unit', 'satuan', 'uom');
        const kCurrent = findKey(
          first,
          'current stock',
          'currentstock',
          'stock',
          'qty',
          'quantity',
          'stok'
        );
        const kMin = findKey(
          first,
          'min stock',
          'minstock',
          'minimum',
          'min',
          'minimum stock'
        );
        const kLocation = findKey(first, 'location', 'lokasi', 'shelf', 'rack');
        const kNotes = findKey(first, 'notes', 'catatan', 'remarks', 'keterangan');

        if (!kName) {
          showToast(
            'Could not find "Name" column. Please use the provided template.',
            'error'
          );
          return;
        }

        const validCategories = [
          'Welding Consumable',
          'PPE',
          'Tools & Equipment',
          'Paint & Chemical',
          'Other',
        ];
        const validUnits = ['kg', 'pcs', 'roll', 'liter', 'meter', 'box', 'set'];

        const validImport: Omit<MaterialItem, 'id' | 'createdAt' | 'updatedAt'>[] =
          [];
        const errors: string[] = [];

        rows.forEach((row: any, idx: number) => {
          const rowNum = idx + 2;
          const name = row[kName]?.toString().trim();
          if (!name) return;

          const rawCat = kCat ? row[kCat]?.toString().trim() : 'Other';
          const rawUnit = kUnit ? row[kUnit]?.toString().trim() : 'pcs';
          const rawCurrent = kCurrent ? Number(row[kCurrent]) : 0;
          const rawMin = kMin ? Number(row[kMin]) : 0;

          const matchedCat =
            validCategories.find((c) => norm(c) === norm(rawCat)) || 'Other';
          const matchedUnit =
            validUnits.find((u) => norm(u) === norm(rawUnit)) || 'pcs';

          if (isNaN(rawCurrent)) {
            errors.push(`Row ${rowNum}: "${name}" Current Stock is invalid.`);
            return;
          }
          if (isNaN(rawMin)) {
            errors.push(`Row ${rowNum}: "${name}" Min Stock is invalid.`);
            return;
          }

          validImport.push({
            name,
            partNumber: kPartNo ? row[kPartNo]?.toString().trim() : undefined,
            category: matchedCat as MaterialCategory,
            unit: matchedUnit as MaterialUnit,
            currentStock: rawCurrent,
            minStock: rawMin,
            location: kLocation ? row[kLocation]?.toString().trim() : '',
            notes: kNotes ? row[kNotes]?.toString().trim() : '',
          });
        });

        if (errors.length > 0) {
          showToast(
            `Skipped ${errors.length} invalid row(s) (first: ${errors[0]}).`,
            'warning'
          );
        }

        if (validImport.length > 0) {
          validImport.forEach((item) => onAddMaterial(item));
          showToast(
            `Successfully imported ${validImport.length} material record(s).`,
            'success'
          );
        } else {
          showToast('No valid material records found to import.', 'warning');
        }
      } catch (err: any) {
        showToast(
          `Failed to parse spreadsheet: ${err?.message || 'Unknown error'}`,
          'error'
        );
      }
      ev.target.value = '';
    };
    r.readAsArrayBuffer(file);
  };

  const handleCreateMaterialSubmit = () => {
    if (isSubmittingRef.current) return;

    if (!newMatName.trim()) {
      setAddMaterialError('Material Name is required');
      return;
    }
    const currentStockNum = Number(newMatCurrentStock);
    const minStockNum = Number(newMatMinStock);
    if (isNaN(currentStockNum) || currentStockNum < 0) {
      setAddMaterialError('Current Stock must be a non-negative number');
      return;
    }
    if (isNaN(minStockNum) || minStockNum < 0) {
      setAddMaterialError('Minimum Stock must be a non-negative number');
      return;
    }

    isSubmittingRef.current = true;
    setIsBusy(true);

    onAddMaterial({
      name: newMatName.trim(),
      partNumber: newMatPartNumber.trim() || undefined,
      category: 'Other',
      stockType: newMatStockType,
      unit: newMatUnit,
      currentStock: currentStockNum,
      minStock: minStockNum,
      location: newMatLocation.trim() || undefined,
      notes: newMatNotes.trim() || undefined,
    });

    setNewMatName('');
    setNewMatPartNumber('');
    setNewMatStockType('raw_material');
    setNewMatUnit('pcs');
    setNewMatCurrentStock('0');
    setNewMatMinStock('0');
    setNewMatLocation('');
    setNewMatNotes('');
    setAddMaterialError('');
    setIsAddingMaterial(false);
    showToast('Material item added to warehouse stock.', 'success');

    setTimeout(() => {
      isSubmittingRef.current = false;
      setIsBusy(false);
    }, 600);
  };

  const handleCreateMRSubmit = () => {
    if (isSubmittingRef.current) return;

    if (!mrProjectId) {
      setMrError('Please select a project');
      return;
    }
    if (mrLines.length === 0) {
      setMrError('Please add at least one material to the request list');
      return;
    }

    const proj = projects.find((p) => p.id === mrProjectId);
    const validLines: MaterialRequestLine[] = [];

    for (const line of mrLines) {
      if (!line.materialId) {
        setMrError('Please select a material for all items');
        return;
      }
      const qtyNum = Number(line.qty);
      if (isNaN(qtyNum) || qtyNum <= 0) {
        setMrError('Requested quantities must be greater than zero');
        return;
      }

      let matName = '';
      let matUnit: MaterialUnit = 'pcs';
      const realMatId = line.materialId;

      if (line.materialId.startsWith('mp_')) {
        const mpId = line.materialId.replace('mp_', '');
        const mpItem = proj?.materialProcessing?.find((m) => m.id === mpId);
        if (mpItem) {
          matName = mpItem.materialName || mpItem.description || 'Project Part';
          matUnit = (mpItem.unit as MaterialUnit) || 'pcs';
        } else {
          setMrError('Selected project material item not found');
          return;
        }
      } else {
        const mat = materials.find((m) => m.id === line.materialId);
        if (mat) {
          matName = mat.name;
          matUnit = mat.unit;
        } else {
          setMrError('Selected material not found');
          return;
        }
      }

      validLines.push({
        materialId: realMatId,
        materialName: matName,
        unit: matUnit,
        qtyRequested: qtyNum,
      });
    }

    const assem = proj?.assemblies.find((a) => a.id === mrAssemblyId);

    isSubmittingRef.current = true;
    setIsBusy(true);

    onAddMaterialRequest({
      projectId: mrProjectId,
      projectName: proj?.name || 'Unknown Project',
      assemblyId: mrAssemblyId || undefined,
      assemblyName: assem?.name || undefined,
      urgency: mrUrgency,
      status: 'Submitted',
      items: validLines,
      requestedBy: currentUser?.name || 'Anonymous',
      requestedById: currentUser?.id || 'guest',
      requestedDate: new Date().toISOString().slice(0, 10),
      notes: mrNotes.trim() || undefined,
    });

    setMrProjectId('');
    setMrAssemblyId('');
    setMrUrgency('Normal');
    setMrNotes('');
    setMrLines([]);
    setMrError('');
    setIsCreatingRequest(false);
    showToast('Material Request submitted.', 'success');

    setTimeout(() => {
      isSubmittingRef.current = false;
      setIsBusy(false);
    }, 600);
  };

  const handleManualLogSubmit = async () => {
    if (isSubmittingRef.current) return;

    if (!logDate) {
      setLogError('Date is required');
      return;
    }
    if (!logMaterialId) {
      setLogError('Please select a material');
      return;
    }
    const qtyNum = Number(logQty);
    if (isNaN(qtyNum) || qtyNum <= 0) {
      setLogError('Quantity used must be greater than zero');
      return;
    }
    if (!logProjectId) {
      setLogError('Please select a project');
      return;
    }

    const mat = materials.find((m) => m.id === logMaterialId);
    if (!mat) {
      setLogError('Selected material not found');
      return;
    }

    if (qtyNum > mat.currentStock && !stockWarningPending) {
      setStockWarning(
        `Stock insufficient: requested ${qtyNum} ${mat.unit} but only ${mat.currentStock} ${mat.unit} available. Click "Save Anyway" to proceed.`
      );
      setStockWarningPending(true);
      return;
    }
    setStockWarning(null);
    setStockWarningPending(false);

    isSubmittingRef.current = true;
    setIsBusy(true);

    let finalNotes = logNotes.trim();
    if (qtyNum > mat.currentStock) {
      const warningNote = `Warning: Quantity used (${qtyNum} ${mat.unit}) exceeded stock (${mat.currentStock} ${mat.unit}) at registration.`;
      finalNotes = finalNotes ? `${finalNotes} | ${warningNote}` : warningNote;
    }

    const proj = projects.find((p) => p.id === logProjectId);
    const assem = proj?.assemblies.find((a) => a.id === logAssemblyId);

    if (onAddConsumptionLog) {
      await onAddConsumptionLog({
        date: logDate,
        materialId: logMaterialId,
        materialName: mat.name,
        unit: mat.unit,
        qtyUsed: qtyNum,
        projectId: logProjectId,
        projectName: proj?.name || 'Unknown Project',
        assemblyId: logAssemblyId || undefined,
        assemblyName: assem?.name || undefined,
        issuedBy: currentUser?.name || 'Admin',
        notes: finalNotes || undefined,
      });
    }

    setLogMaterialId('');
    setLogQty('');
    setLogProjectId('');
    setLogAssemblyId('');
    setLogNotes('');
    setLogError('');
    setStockWarning(null);
    setStockWarningPending(false);
    setIsAddingLog(false);
    showToast('Consumption entry logged.', 'success');

    setTimeout(() => {
      isSubmittingRef.current = false;
      setIsBusy(false);
    }, 600);
  };

  const handleApproveMR = (mrId: string) => {
    onUpdateMaterialRequestStatus(mrId, 'Approved', {
      approvedBy: currentUser?.name || 'Manager',
    });
  };

  const handleRejectMRSubmit = () => {
    if (!rejectReason.trim()) {
      showToast('Please state a reason for rejection.', 'warning');
      return;
    }
    if (rejectingMrId) {
      onUpdateMaterialRequestStatus(rejectingMrId, 'Rejected', {
        rejectedReason: rejectReason.trim(),
      });
      setRejectingMrId(null);
      setRejectReason('');
      showToast('Material Request rejected.', 'info');
    }
  };

  const handleIssueMR = (mr: MaterialRequest) => {
    mr.items.forEach((item) => {
      const mat = materials.find((m) => m.id === item.materialId);
      const curStock = mat ? mat.currentStock : 0;
      onUpdateMaterialStock(
        item.materialId,
        Math.max(0, curStock - item.qtyRequested)
      );
    });

    onUpdateMaterialRequestStatus(mr.id, 'Issued', {
      issuedBy: currentUser?.name || 'Admin',
    });
  };

  const handleExportLogsCSV = () => {
    try {
      const headers = [
        'Date',
        'Material Name',
        'Qty Used',
        'Unit',
        'Project',
        'Sub-Assembly',
        'Issued By',
        'MR No',
        'Notes',
      ];
      const rows = filteredLogs.map((log) => [
        log.date,
        log.materialName,
        log.qtyUsed,
        log.unit,
        log.projectName,
        log.assemblyName || '-',
        log.issuedBy,
        log.mrNo || 'Manual Entry',
        log.notes || '',
      ]);

      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
      ws['!cols'] = [
        { wch: 12 },
        { wch: 30 },
        { wch: 10 },
        { wch: 8 },
        { wch: 25 },
        { wch: 22 },
        { wch: 18 },
        { wch: 14 },
        { wch: 30 },
      ];
      XLSX.utils.book_append_sheet(wb, ws, 'Consumption Log');

      const summaryMap: Record<string, { name: string; unit: string; total: number }> =
        {};
      filteredLogs.forEach((log) => {
        if (!summaryMap[log.materialId]) {
          summaryMap[log.materialId] = {
            name: log.materialName,
            unit: log.unit,
            total: 0,
          };
        }
        summaryMap[log.materialId].total += log.qtyUsed;
      });
      const summaryHeaders = ['Material Name', 'Unit', 'Total Used'];
      const summaryRows = Object.values(summaryMap)
        .sort((a, b) => b.total - a.total)
        .map((s) => [s.name, s.unit, s.total]);
      const wsSummary = XLSX.utils.aoa_to_sheet([summaryHeaders, ...summaryRows]);
      wsSummary['!cols'] = [{ wch: 30 }, { wch: 10 }, { wch: 12 }];
      XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary by Material');

      const dateStr = new Date().toISOString().slice(0, 10);
      XLSX.writeFile(wb, `Material_Consumption_Log_${dateStr}.xlsx`);
      showToast('Consumption logs exported to Excel.', 'success');
    } catch (err) {
      console.error('Export failed:', err);
      showToast('Export failed. Please try again.', 'error');
    }
  };

  const hasStockFilter =
    stockSearch.trim() !== '' ||
    stockTypeFilter !== 'all' ||
    stockHealthFilter !== 'all';

  return (
    <div className="space-y-5 max-w-7xl mx-auto px-4 md:px-0">
      {/* WORKSPACE SUB-NAVIGATION & CONTEXT */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-base-border pb-3.5">
        <div className="inline-flex bg-base-surface2 border border-base-border p-1 rounded-xl self-start overflow-x-auto max-w-full">
          <button
            type="button"
            onClick={() => setActiveTab('stock')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-condensed font-bold uppercase tracking-wider transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'stock'
                ? 'bg-base-accent text-white shadow-2xs'
                : 'text-base-muted hover:text-base-text'
            }`}
          >
            Stock Inventory
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('requests')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-condensed font-bold uppercase tracking-wider transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'requests'
                ? 'bg-base-accent text-white shadow-2xs'
                : 'text-base-muted hover:text-base-text'
            }`}
          >
            <span>Material Requests</span>
            {pendingRequestsCount > 0 && (
              <span
                className={`font-mono text-[11px] tabular-nums ${
                  activeTab === 'requests'
                    ? 'text-white/90'
                    : 'text-amber-600 dark:text-amber-400 font-bold'
                }`}
              >
                ({pendingRequestsCount})
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('logs')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-condensed font-bold uppercase tracking-wider transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'logs'
                ? 'bg-base-accent text-white shadow-2xs'
                : 'text-base-muted hover:text-base-text'
            }`}
          >
            <span>Consumption Logs</span>
            {consumptionLogs.length > 0 && (
              <span
                className={`font-mono text-[11px] tabular-nums ${
                  activeTab === 'logs' ? 'text-white/90' : 'text-base-muted'
                }`}
              >
                ({consumptionLogs.length})
              </span>
            )}
          </button>
        </div>

        <p className="text-xs text-base-muted">
          Tracks BOM raw materials and auto-stocked processed parts from completed fabrication runs.
        </p>
      </div>

      {/* TAB 1 — STOCK INVENTORY */}
      {activeTab === 'stock' && (
        <div className="space-y-5">
          {/* INTERACTIVE KPI SUMMARY CARDS */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <button
              type="button"
              onClick={() => {
                setStockHealthFilter('all');
                setStockTypeFilter('all');
              }}
              className={`text-left bg-base-surface border rounded-xl p-4 flex items-center gap-3 transition-colors cursor-pointer ${
                stockHealthFilter === 'all' && stockTypeFilter === 'all'
                  ? 'border-base-accent/60 ring-1 ring-base-accent/25'
                  : 'border-base-border hover:border-base-accent/40'
              }`}
            >
              <div className="p-2.5 rounded-lg bg-base-accent/10 text-base-accent shrink-0">
                <Package className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <span className="block text-[11px] font-bold font-condensed uppercase text-base-muted tracking-wider">
                  Total Items
                </span>
                <span className="text-xl font-mono font-black tabular-nums text-base-text">
                  {stockSummary.total}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() =>
                setStockHealthFilter((prev) => (prev === 'low' ? 'all' : 'low'))
              }
              className={`text-left bg-base-surface border rounded-xl p-4 flex items-center gap-3 transition-colors cursor-pointer ${
                stockHealthFilter === 'low'
                  ? 'border-amber-500 ring-1 ring-amber-500/30'
                  : 'border-base-border hover:border-amber-500/40'
              }`}
            >
              <div className="p-2.5 rounded-lg bg-amber-500/10 text-amber-500 shrink-0">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <span className="block text-[11px] font-bold font-condensed uppercase text-base-muted tracking-wider">
                  Low Stock
                </span>
                <span className="text-xl font-mono font-black tabular-nums text-amber-600 dark:text-amber-400">
                  {stockSummary.low}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() =>
                setStockHealthFilter((prev) => (prev === 'out' ? 'all' : 'out'))
              }
              className={`text-left bg-base-surface border rounded-xl p-4 flex items-center gap-3 transition-colors cursor-pointer ${
                stockHealthFilter === 'out'
                  ? 'border-red-500 ring-1 ring-red-500/30'
                  : 'border-base-border hover:border-red-500/40'
              }`}
            >
              <div className="p-2.5 rounded-lg bg-red-500/10 text-red-500 shrink-0">
                <TrendingDown className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <span className="block text-[11px] font-bold font-condensed uppercase text-base-muted tracking-wider">
                  Out of Stock
                </span>
                <span className="text-xl font-mono font-black tabular-nums text-red-500">
                  {stockSummary.out}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('requests');
                setMrStatusFilter('Submitted');
              }}
              className="text-left bg-base-surface border border-base-border hover:border-base-accent/40 rounded-xl p-4 flex items-center gap-3 transition-colors cursor-pointer"
            >
              <div className="p-2.5 rounded-lg bg-base-accent/10 text-base-accent shrink-0">
                <Clock className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <span className="block text-[11px] font-bold font-condensed uppercase text-base-muted tracking-wider">
                  Pending Requests
                </span>
                <span className="text-xl font-mono font-black tabular-nums text-base-accent">
                  {pendingRequestsCount}
                </span>
              </div>
            </button>
          </div>

          {/* ADD MATERIAL COLLAPSIBLE FORM */}
          {isAddingMaterial && (
            <div className="bg-base-surface border border-base-accent/50 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-base-border pb-3">
                <h3 className="font-condensed font-black uppercase text-sm text-base-text tracking-wide flex items-center gap-2">
                  <Plus className="h-4 w-4 text-base-accent" />
                  <span>Add Stock Item</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setIsAddingMaterial(false)}
                  className="p-1.5 rounded-lg hover:bg-base-surface2 text-base-muted hover:text-base-text cursor-pointer"
                  aria-label="Close add material form"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {addMaterialError && (
                <div className="p-2.5 text-xs text-red-500 bg-red-500/10 border border-red-500/20 rounded-lg font-medium">
                  {addMaterialError}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-[11px] uppercase font-bold text-base-muted mb-1 font-condensed tracking-wider">
                    Material Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Steel Plate A36 12mm"
                    value={newMatName}
                    onChange={(e) => setNewMatName(e.target.value)}
                    className="w-full bg-base-surface2 border border-base-border rounded-lg px-3 py-2 text-xs focus:border-base-accent outline-none font-semibold text-base-text"
                  />
                </div>

                <div>
                  <label className="block text-[11px] uppercase font-bold text-base-muted mb-1 font-condensed tracking-wider">
                    Part Number
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. PN-10293 or AB-FP-001"
                    value={newMatPartNumber}
                    onChange={(e) => setNewMatPartNumber(e.target.value)}
                    className="w-full bg-base-surface2 border border-base-border rounded-lg px-3 py-2 text-xs focus:border-base-accent outline-none font-semibold text-base-text font-mono"
                  />
                </div>

                <div>
                  <label className="block text-[11px] uppercase font-bold text-base-muted mb-1 font-condensed tracking-wider">
                    Stock Type
                  </label>
                  <select
                    value={newMatStockType}
                    onChange={(e) =>
                      setNewMatStockType(
                        e.target.value as
                          | 'raw_material'
                          | 'processed_part'
                          | 'general'
                      )
                    }
                    className="w-full bg-base-surface2 border border-base-border rounded-lg px-3 py-2 text-xs focus:border-base-accent outline-none font-semibold text-base-text"
                  >
                    <option value="raw_material">Raw Material (Plate / Bar / Stock)</option>
                    <option value="processed_part">Processed / Finished Part</option>
                    <option value="general">General Warehouse Item</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] uppercase font-bold text-base-muted mb-1 font-condensed tracking-wider">
                    Stock Unit
                  </label>
                  <select
                    value={newMatUnit}
                    onChange={(e) => setNewMatUnit(e.target.value as MaterialUnit)}
                    className="w-full bg-base-surface2 border border-base-border rounded-lg px-3 py-2 text-xs focus:border-base-accent outline-none font-semibold text-base-text"
                  >
                    {UNITS.map((un) => (
                      <option key={un} value={un}>
                        {un}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] uppercase font-bold text-base-muted mb-1 font-condensed tracking-wider">
                    Current Stock Qty
                  </label>
                  <input
                    type="number"
                    min="0"
                    placeholder="0"
                    value={newMatCurrentStock}
                    onChange={(e) => setNewMatCurrentStock(e.target.value)}
                    className="w-full bg-base-surface2 border border-base-border rounded-lg px-3 py-2 text-xs focus:border-base-accent outline-none font-semibold tabular-nums text-base-text font-mono"
                  />
                </div>

                <div>
                  <label className="block text-[11px] uppercase font-bold text-base-muted mb-1 font-condensed tracking-wider">
                    Min Stock Threshold
                  </label>
                  <input
                    type="number"
                    min="0"
                    placeholder="0"
                    value={newMatMinStock}
                    onChange={(e) => setNewMatMinStock(e.target.value)}
                    className="w-full bg-base-surface2 border border-base-border rounded-lg px-3 py-2 text-xs focus:border-base-accent outline-none font-semibold tabular-nums text-base-text font-mono"
                  />
                </div>

                <div>
                  <label className="block text-[11px] uppercase font-bold text-base-muted mb-1 font-condensed tracking-wider">
                    Storage Location
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Shelf A-3, Workshop 1"
                    value={newMatLocation}
                    onChange={(e) => setNewMatLocation(e.target.value)}
                    className="w-full bg-base-surface2 border border-base-border rounded-lg px-3 py-2 text-xs focus:border-base-accent outline-none font-medium text-base-text"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-[11px] uppercase font-bold text-base-muted mb-1 font-condensed tracking-wider">
                    Specifications / Notes
                  </label>
                  <input
                    type="text"
                    placeholder="Specification codes, supplier info, dimensions..."
                    value={newMatNotes}
                    onChange={(e) => setNewMatNotes(e.target.value)}
                    className="w-full bg-base-surface2 border border-base-border rounded-lg px-3 py-2 text-xs focus:border-base-accent outline-none font-medium text-base-text"
                  />
                </div>

                <div className="md:col-span-3 flex justify-end gap-2 pt-2 border-t border-base-border">
                  <button
                    type="button"
                    onClick={() => setIsAddingMaterial(false)}
                    className="px-4 py-2 border border-base-border hover:bg-base-surface2 rounded-lg text-xs font-condensed font-bold uppercase transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleCreateMaterialSubmit}
                    disabled={isBusy}
                    className="px-4 py-2 bg-base-accent text-white hover:bg-base-accent/90 rounded-lg text-xs font-condensed font-bold uppercase transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Check className="h-4 w-4" />
                    <span>Save Material</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* STOCK FILTER & ACTION BAR */}
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 bg-base-surface border border-base-border p-3.5 rounded-xl">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative w-full sm:w-64">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-base-muted pointer-events-none" />
                <input
                  type="text"
                  placeholder="Search name, part no, project, rack..."
                  value={stockSearch}
                  onChange={(e) => setStockSearch(e.target.value)}
                  className="w-full bg-base-surface2 border border-base-border rounded-lg pl-9 pr-3 py-2 text-xs focus:border-base-accent outline-none font-medium text-base-text"
                />
              </div>

              <div className="inline-flex bg-base-surface2 border border-base-border rounded-lg p-0.5 text-[11px] font-condensed font-bold uppercase tabular-nums shrink-0">
                <button
                  type="button"
                  onClick={() => setStockTypeFilter('all')}
                  className={`px-2.5 py-1.5 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    stockTypeFilter === 'all'
                      ? 'bg-base-accent text-white'
                      : 'text-base-muted hover:text-base-text'
                  }`}
                >
                  All ({stockSummary.total})
                </button>
                <button
                  type="button"
                  onClick={() => setStockTypeFilter('raw_material')}
                  className={`px-2.5 py-1.5 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    stockTypeFilter === 'raw_material'
                      ? 'bg-base-accent text-white'
                      : 'text-base-muted hover:text-base-text'
                  }`}
                >
                  Raw ({stockSummary.rawCount})
                </button>
                <button
                  type="button"
                  onClick={() => setStockTypeFilter('processed_part')}
                  className={`px-2.5 py-1.5 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    stockTypeFilter === 'processed_part'
                      ? 'bg-emerald-600 text-white'
                      : 'text-base-muted hover:text-base-text'
                  }`}
                >
                  Processed ({stockSummary.processedCount})
                </button>
              </div>

              <button
                type="button"
                onClick={() =>
                  setStockHealthFilter((prev) =>
                    prev === 'shortage' ? 'all' : 'shortage'
                  )
                }
                className={`px-3 py-1.5 rounded-lg text-[11px] font-condensed font-bold uppercase tabular-nums border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  stockHealthFilter === 'shortage' ||
                  stockHealthFilter === 'out' ||
                  stockHealthFilter === 'low'
                    ? 'bg-red-600 text-white border-red-600'
                    : 'bg-base-surface2 border-base-border text-base-muted hover:text-base-text'
                }`}
              >
                Low / Out ({stockSummary.low + stockSummary.out})
              </button>

              {hasStockFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setStockSearch('');
                    setStockTypeFilter('all');
                    setStockHealthFilter('all');
                  }}
                  className="text-xs font-semibold text-base-accent hover:underline cursor-pointer whitespace-nowrap shrink-0"
                >
                  Reset
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between xl:justify-end gap-2">
              <span className="text-[11px] font-mono tabular-nums text-base-muted mr-1 whitespace-nowrap">
                Showing {filteredMaterials.length} of {stockSummary.total}
              </span>

              <input
                type="file"
                id="mat-excel-input-file"
                accept=".xlsx,.xls"
                onChange={handleFileChange}
                className="hidden"
              />

              <button
                type="button"
                onClick={handleDownloadTemplate}
                className="px-3 py-2 bg-base-surface2 border border-base-border text-base-text hover:bg-base-surface3 rounded-lg text-xs font-condensed font-bold uppercase tracking-wide flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Template</span>
              </button>

              {canManageMaterials && (
                <>
                  <button
                    type="button"
                    onClick={triggerExcelUpload}
                    className="px-3 py-2 bg-base-surface2 border border-base-border text-base-text hover:bg-base-surface3 rounded-lg text-xs font-condensed font-bold uppercase tracking-wide flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>Import</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsAddingMaterial(true)}
                    className="px-3.5 py-2 bg-base-accent text-white hover:bg-base-accent/90 rounded-lg text-xs font-condensed font-bold uppercase tracking-wide flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Add Material</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {/* TABLET & MOBILE CARD LIST */}
          <div className="lg:hidden grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredMaterials.length === 0 ? (
              <div className="py-10 px-5 text-center bg-base-surface border border-base-border rounded-xl space-y-3">
                <Package className="h-8 w-8 text-base-accent mx-auto opacity-80" />
                <div className="space-y-1">
                  <p className="font-condensed font-bold uppercase text-sm text-base-text tracking-wider">
                    {hasStockFilter ? 'No Matching Stock Items' : 'No Material Stock Yet'}
                  </p>
                  <p className="text-xs text-base-muted">
                    {hasStockFilter
                      ? 'Adjust your active search or filter criteria.'
                      : 'Add a material item or import stock from Excel.'}
                  </p>
                </div>
                {hasStockFilter ? (
                  <button
                    type="button"
                    onClick={() => {
                      setStockSearch('');
                      setStockTypeFilter('all');
                      setStockHealthFilter('all');
                    }}
                    className="px-4 py-2 bg-base-surface2 border border-base-border rounded-lg text-xs font-condensed font-bold uppercase text-base-text cursor-pointer"
                  >
                    Reset Filters
                  </button>
                ) : (
                  canManageMaterials && (
                    <button
                      type="button"
                      onClick={() => setIsAddingMaterial(true)}
                      className="px-4 py-2 bg-base-accent text-white rounded-lg text-xs font-condensed font-bold uppercase inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="h-4 w-4" />
                      <span>Add Material</span>
                    </button>
                  )
                )}
              </div>
            ) : (
              filteredMaterials.map((m) => {
                const health = getStockHealth(m.currentStock, m.minStock);
                const sType = getEffectiveStockType(m);
                const handleMobileFieldChange = (
                  field: keyof MaterialItem,
                  val: any
                ) => {
                  if (!onUpdateMaterial) return;
                  let parsedVal = val;
                  if (field === 'currentStock' || field === 'minStock') {
                    parsedVal = parseFloat(val);
                    if (isNaN(parsedVal) || parsedVal < 0) return;
                  }
                  onUpdateMaterial(m.id, { [field]: parsedVal });
                };

                return (
                  <div
                    key={`mob_${m.id}`}
                    className="bg-base-surface border border-base-border rounded-xl p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-1">
                        <input
                          type="text"
                          value={m.name}
                          onChange={(e) =>
                            handleMobileFieldChange('name', e.target.value)
                          }
                          placeholder="Material Name"
                          className="w-full bg-transparent font-bold text-sm text-base-text outline-none border-b border-transparent focus:border-base-accent pb-0.5"
                        />
                        <div className="flex items-center gap-2 flex-wrap text-[11px] text-base-muted">
                          <span
                            className={
                              sType === 'processed_part'
                                ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                : 'font-semibold text-base-text'
                            }
                          >
                            {sType === 'processed_part' ? 'Processed' : 'Raw Stock'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-base-accent">
                            {m.partNumber || 'No PN'}
                          </span>
                          {m.projectName && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate max-w-[160px]">
                                {m.workOrder ? `${m.workOrder} · ` : ''}
                                {m.projectName}
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`text-[11px] font-bold uppercase ${
                            health === 'out'
                              ? 'text-red-500'
                              : health === 'low'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {health === 'out' ? 'Out' : health === 'low' ? 'Low' : 'OK'}
                        </span>
                        {canRequestMaterial && (
                          <button
                            type="button"
                            onClick={() =>
                              useUIStore.getState().openQuickOrder({
                                items: [
                                  {
                                    materialId: m.id,
                                    qty: Math.max(
                                      1,
                                      (m.minStock > 0 ? m.minStock : 1) -
                                        m.currentStock
                                    ),
                                  },
                                ],
                              })
                            }
                            className="px-2 py-1 rounded-md bg-base-accent/10 text-base-accent hover:bg-base-accent hover:text-white text-[11px] font-condensed font-bold uppercase cursor-pointer"
                          >
                            Order
                          </button>
                        )}
                        {canDeleteMaterials && (
                          <button
                            type="button"
                            onClick={() =>
                              handleDeleteClick(
                                'Delete Material Stock Item',
                                `Are you sure you want to permanently delete "${m.name}" (${m.partNumber ? `PN: ${m.partNumber}` : 'No Part No.'}) from inventory?`,
                                () => onDeleteMaterial(m.id)
                              )
                            }
                            className="p-1.5 text-base-muted hover:text-red-500 rounded-md hover:bg-red-500/10 cursor-pointer"
                            title="Delete Item"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 bg-base-surface2/70 p-2.5 rounded-lg border border-base-border">
                      <div>
                        <span className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted block mb-1">
                          Current Stock ({m.unit})
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              handleMobileFieldChange(
                                'currentStock',
                                Math.max(0, m.currentStock - 1)
                              )
                            }
                            className="w-8 h-8 rounded-md bg-base-surface border border-base-border text-base-text font-bold hover:bg-base-surface3 cursor-pointer shrink-0"
                            aria-label="Decrease stock"
                          >
                            −
                          </button>
                          <input
                            type="number"
                            min="0"
                            value={m.currentStock}
                            onChange={(e) =>
                              handleMobileFieldChange(
                                'currentStock',
                                e.target.value
                              )
                            }
                            className={`w-full h-8 text-center bg-base-surface border border-base-border rounded-md font-mono font-bold tabular-nums text-xs outline-none focus:border-base-accent ${
                              health === 'out'
                                ? 'text-red-500'
                                : health === 'low'
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          />
                          <button
                            type="button"
                            onClick={() =>
                              handleMobileFieldChange(
                                'currentStock',
                                m.currentStock + 1
                              )
                            }
                            className="w-8 h-8 rounded-md bg-base-surface border border-base-border text-base-text font-bold hover:bg-base-surface3 cursor-pointer shrink-0"
                            aria-label="Increase stock"
                          >
                            +
                          </button>
                        </div>
                      </div>

                      <div>
                        <span className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted block mb-1">
                          Min &amp; Location
                        </span>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min="0"
                            value={m.minStock}
                            onChange={(e) =>
                              handleMobileFieldChange('minStock', e.target.value)
                            }
                            className="w-16 h-8 px-2 text-center bg-base-surface border border-base-border rounded-md font-mono tabular-nums text-xs text-base-muted outline-none focus:border-base-accent"
                            title="Min Stock"
                          />
                          <input
                            type="text"
                            value={m.location || ''}
                            onChange={(e) =>
                              handleMobileFieldChange('location', e.target.value)
                            }
                            placeholder="Location..."
                            className="flex-1 min-w-0 h-8 px-2 bg-base-surface border border-base-border rounded-md text-xs text-base-text outline-none focus:border-base-accent"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* DESKTOP INVENTORY TABLE */}
          <div className="hidden lg:block overflow-x-auto overflow-y-auto max-h-[65vh] rounded-xl border border-base-border bg-base-surface">
            <table className="w-full text-left border-collapse text-xs min-w-[920px]">
              <thead className="sticky top-0 z-10 bg-base-surface2">
                <tr className="text-base-muted font-condensed font-bold uppercase tracking-wider border-b border-base-border text-[11px]">
                  <th className="px-3 py-2.5 w-[21%]">Material Name</th>
                  <th className="px-3 py-2.5 w-[13%]">Type &amp; Origin</th>
                  <th className="px-3 py-2.5 w-[12%]">Part Number</th>
                  <th className="px-3 py-2.5 w-[7%]">Unit</th>
                  <th className="px-3 py-2.5 w-[10%] text-right">Stock</th>
                  <th className="px-3 py-2.5 w-[9%] text-right">Min</th>
                  <th className="px-3 py-2.5 w-[7%] text-center">Health</th>
                  <th className="px-3 py-2.5 w-[11%]">Location</th>
                  <th className="px-3 py-2.5 w-[4%] text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-base-border text-base-text">
                {filteredMaterials.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-6 py-12 text-center">
                      <div className="flex flex-col items-center justify-center space-y-2.5">
                        <Package className="h-8 w-8 text-base-accent opacity-80" />
                        <p className="font-condensed font-bold uppercase tracking-wider text-sm text-base-text">
                          {hasStockFilter
                            ? 'No Matching Stock Items'
                            : 'No Material Stock Yet'}
                        </p>
                        <p className="text-xs text-base-muted max-w-md">
                          {stockSearch
                            ? `No stock items match "${stockSearch}".`
                            : stockTypeFilter === 'processed_part'
                              ? 'Completed Material Processing parts (100%) auto-stocked into Warehouse appear here.'
                              : stockHealthFilter !== 'all'
                                ? 'All filtered warehouse items currently meet minimum stock thresholds.'
                                : 'Start tracking warehouse inventory by adding a material or importing from Excel.'}
                        </p>
                        {hasStockFilter ? (
                          <button
                            type="button"
                            onClick={() => {
                              setStockSearch('');
                              setStockTypeFilter('all');
                              setStockHealthFilter('all');
                            }}
                            className="px-3.5 py-1.5 bg-base-surface2 border border-base-border rounded-lg text-xs font-condensed font-bold uppercase text-base-text hover:bg-base-surface3 cursor-pointer"
                          >
                            Reset Filters
                          </button>
                        ) : (
                          canManageMaterials && (
                            <button
                              type="button"
                              onClick={() => setIsAddingMaterial(true)}
                              className="px-4 py-1.5 bg-base-accent text-white rounded-lg text-xs font-condensed font-bold uppercase flex items-center gap-1.5 hover:bg-base-accent/90 cursor-pointer"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              <span>Add First Material</span>
                            </button>
                          )
                        )}
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredMaterials.map((m) => {
                    const health = getStockHealth(m.currentStock, m.minStock);
                    const sType = getEffectiveStockType(m);

                    const handleFieldChange = (
                      field: keyof MaterialItem,
                      val: any
                    ) => {
                      if (!onUpdateMaterial) return;
                      let parsedVal = val;
                      if (field === 'currentStock' || field === 'minStock') {
                        parsedVal = parseFloat(val);
                        if (isNaN(parsedVal) || parsedVal < 0) return;
                      }
                      onUpdateMaterial(m.id, { [field]: parsedVal });
                    };

                    return (
                      <tr
                        key={m.id}
                        className="hover:bg-base-surface2/40 transition-colors focus-within:bg-base-surface2/50"
                      >
                        <td className="px-2 py-1">
                          <input
                            type="text"
                            value={m.name}
                            onChange={(e) =>
                              handleFieldChange('name', e.target.value)
                            }
                            placeholder="Material Name"
                            className="w-full h-8 px-2 bg-transparent hover:bg-base-surface2 focus:bg-base-surface rounded border border-transparent focus:border-base-accent outline-none font-semibold text-base-text text-xs"
                          />
                        </td>

                        <td className="px-3 py-1.5">
                          <div className="flex flex-col gap-0.5 min-w-0">
                            <span
                              className={`text-[11px] font-semibold ${
                                sType === 'processed_part'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-base-text'
                              }`}
                            >
                              {sType === 'processed_part'
                                ? 'Processed'
                                : sType === 'general'
                                  ? 'General'
                                  : 'Raw Stock'}
                            </span>
                            {(m.workOrder || m.projectName) && (
                              <span
                                className="text-[11px] font-mono text-base-muted truncate"
                                title={`${m.workOrder || ''} ${m.projectName || ''}`}
                              >
                                {m.workOrder ? `${m.workOrder} · ` : ''}
                                {m.projectName}
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="px-2 py-1">
                          <input
                            type="text"
                            value={m.partNumber || ''}
                            onChange={(e) =>
                              handleFieldChange('partNumber', e.target.value)
                            }
                            placeholder="Part No..."
                            className="w-full h-8 px-2 bg-transparent hover:bg-base-surface2 focus:bg-base-surface rounded border border-transparent focus:border-base-accent outline-none font-mono font-semibold text-base-accent text-xs"
                          />
                        </td>

                        <td className="px-2 py-1">
                          <select
                            value={m.unit}
                            onChange={(e) =>
                              handleFieldChange('unit', e.target.value)
                            }
                            className="w-full h-8 px-2 bg-transparent hover:bg-base-surface2 focus:bg-base-surface rounded border border-transparent focus:border-base-accent outline-none text-base-muted text-xs cursor-pointer font-mono"
                          >
                            {UNITS.map((u) => (
                              <option
                                key={u}
                                value={u}
                                className="bg-base-surface text-base-text"
                              >
                                {u}
                              </option>
                            ))}
                          </select>
                        </td>

                        <td className="px-2 py-1">
                          <input
                            type="number"
                            min="0"
                            value={m.currentStock}
                            onChange={(e) =>
                              handleFieldChange('currentStock', e.target.value)
                            }
                            className={`w-full h-8 px-2 bg-transparent text-right hover:bg-base-surface2 focus:bg-base-surface rounded border border-transparent focus:border-base-accent outline-none font-mono font-bold tabular-nums text-xs ${
                              health === 'out'
                                ? 'text-red-500'
                                : health === 'low'
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          />
                        </td>

                        <td className="px-2 py-1">
                          <input
                            type="number"
                            min="0"
                            value={m.minStock}
                            onChange={(e) =>
                              handleFieldChange('minStock', e.target.value)
                            }
                            className="w-full h-8 px-2 bg-transparent text-right hover:bg-base-surface2 focus:bg-base-surface rounded border border-transparent focus:border-base-accent outline-none font-mono tabular-nums text-base-muted text-xs"
                          />
                        </td>

                        <td className="px-3 py-1.5 text-center whitespace-nowrap">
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

                        <td className="px-2 py-1">
                          <input
                            type="text"
                            value={m.location || ''}
                            onChange={(e) =>
                              handleFieldChange('location', e.target.value)
                            }
                            placeholder="Rack / Shelf..."
                            title={m.notes || undefined}
                            className="w-full h-8 px-2 bg-transparent hover:bg-base-surface2 focus:bg-base-surface rounded border border-transparent focus:border-base-accent outline-none text-base-text text-xs"
                          />
                        </td>

                        <td className="px-2 py-1 text-center">
                          <div className="inline-flex items-center justify-center gap-1">
                            {canRequestMaterial && (
                              <button
                                type="button"
                                onClick={() =>
                                  useUIStore.getState().openQuickOrder({
                                    items: [
                                      {
                                        materialId: m.id,
                                        qty: Math.max(
                                          1,
                                          (m.minStock > 0 ? m.minStock : 1) -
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
                            {canDeleteMaterials && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleDeleteClick(
                                    'Delete Material Stock Item',
                                    `Are you sure you want to permanently delete "${m.name}" (${m.partNumber ? `PN: ${m.partNumber}` : 'No Part No.'}) from inventory?`,
                                    () => onDeleteMaterial(m.id)
                                  )
                                }
                                className="p-1.5 hover:bg-red-500/10 text-base-muted hover:text-red-500 rounded-md transition-colors cursor-pointer"
                                title="Delete Item"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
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
      )}

      {/* TAB 2 — MATERIAL REQUESTS */}
      {activeTab === 'requests' && (
        <MaterialRequestsTab
          requests={filteredRequests}
          totalRequestsCount={materialRequests.length}
          materials={materials}
          projects={projects}
          activeProjects={activeProjects}
          canRequestMaterial={canRequestMaterial}
          canIssueMaterial={canIssueMaterial}
          canDeleteMaterials={canDeleteMaterials}
          mrStatusFilter={mrStatusFilter}
          onStatusFilterChange={setMrStatusFilter}
          mrProjectFilter={mrProjectFilter}
          onProjectFilterChange={setMrProjectFilter}
          mrSearch={mrSearch}
          onMrSearchChange={setMrSearch}
          isCreatingRequest={isCreatingRequest}
          onSetIsCreatingRequest={setIsCreatingRequest}
          mrProjectId={mrProjectId}
          onMrProjectIdChange={setMrProjectId}
          mrAssemblyId={mrAssemblyId}
          onMrAssemblyIdChange={setMrAssemblyId}
          mrUrgency={mrUrgency}
          onMrUrgencyChange={setMrUrgency}
          mrNotes={mrNotes}
          onMrNotesChange={setMrNotes}
          mrLines={mrLines}
          onSetMrLines={setMrLines}
          mrError={mrError}
          isBusy={isBusy}
          onCreateMRSubmit={handleCreateMRSubmit}
          rejectingMrId={rejectingMrId}
          onSetRejectingMrId={setRejectingMrId}
          rejectReason={rejectReason}
          onRejectReasonChange={setRejectReason}
          onRejectMRSubmit={handleRejectMRSubmit}
          onApproveMR={handleApproveMR}
          onIssueMR={handleIssueMR}
          onDeleteRequest={(mr) =>
            handleDeleteClick(
              'Delete Material Request',
              `Are you sure you want to delete Material Request "${mr.mrNo}"?`,
              () => onDeleteMaterialRequest(mr.id)
            )
          }
        />
      )}

      {/* TAB 3 — CONSUMPTION LOGS */}
      {activeTab === 'logs' && (
        <ConsumptionLogsTab
          logs={filteredLogs}
          totalLogsCount={consumptionLogs.length}
          materials={materials}
          projects={projects}
          currentUser={currentUser}
          canManageMaterials={canManageMaterials}
          logSearch={logSearch}
          onLogSearchChange={setLogSearch}
          isAddingLog={isAddingLog}
          onSetIsAddingLog={setIsAddingLog}
          logDate={logDate}
          onLogDateChange={setLogDate}
          logMaterialId={logMaterialId}
          onLogMaterialIdChange={setLogMaterialId}
          logQty={logQty}
          onLogQtyChange={setLogQty}
          logProjectId={logProjectId}
          onLogProjectIdChange={setLogProjectId}
          logAssemblyId={logAssemblyId}
          onLogAssemblyIdChange={setLogAssemblyId}
          logNotes={logNotes}
          onLogNotesChange={setLogNotes}
          logError={logError}
          stockWarning={stockWarning}
          stockWarningPending={stockWarningPending}
          onCancelWarning={() => {
            setStockWarning(null);
            setStockWarningPending(false);
          }}
          isBusy={isBusy}
          onExportLogs={handleExportLogsCSV}
          onManualLogSubmit={handleManualLogSubmit}
        />
      )}

      {/* DELETE CONFIRM MODAL FALLBACK */}
      {deleteConfirmModal.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-base-surface border border-base-border rounded-xl shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center gap-3 text-red-500">
              <div className="p-2 bg-red-500/10 rounded-lg">
                <AlertTriangle className="h-6 w-6" />
              </div>
              <h3 className="text-lg font-bold font-condensed uppercase tracking-tight text-base-text">
                {deleteConfirmModal.title}
              </h3>
            </div>
            <p className="text-sm text-base-muted">{deleteConfirmModal.message}</p>
            <div className="flex items-center justify-end gap-3 pt-2 border-t border-base-border">
              <button
                type="button"
                onClick={() =>
                  setDeleteConfirmModal((prev) => ({ ...prev, isOpen: false }))
                }
                className="px-4 py-2 bg-base-surface2 hover:bg-base-surface3 text-base-text rounded-lg text-xs font-bold uppercase transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => deleteConfirmModal.onConfirm()}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs font-bold uppercase transition-colors cursor-pointer"
              >
                Delete Permanently
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
