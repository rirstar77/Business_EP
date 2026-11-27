import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Calendar, CheckCircle2, Edit3, Plus, Search, Wrench } from 'lucide-react';
import { apiRequest, formatBDT, type ErpBootstrapPayload } from '../lib/api';
import { filterCategoriesByType } from '../shared/commissionEngine';
import type { ServiceItem, ServiceJob, ServiceJobStatus } from '../shared/types';
import { DataTable, type DataTableColumn } from './ui/DataTable';
import { FormModal } from './ui/FormModal';

interface ServicesViewProps {
  data: ErpBootstrapPayload;
  activePath?: string;
  activeBranchId?: string;
  onNavigate?: (path: string) => void;
  onRefresh: () => Promise<void>;
  onToast?: (msg: string, tone?: 'success' | 'error') => void;
}

const JOB_STATUS_LABELS: Record<ServiceJobStatus, string> = {
  queued: 'Pending',
  in_progress: 'Working',
  completed: 'Ready',
  billed: 'Delivered / Billed',
};

const JOB_STATUS_COLORS: Record<ServiceJobStatus, string> = {
  queued: 'bg-amber-50 text-amber-800 border-amber-200',
  in_progress: 'bg-sky-50 text-sky-800 border-sky-200',
  completed: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  billed: 'bg-slate-100 text-slate-700 border-slate-200',
};

export function ServicesView({
  data,
  activePath = '/admin/services',
  onNavigate,
  onRefresh,
  onToast,
}: ServicesViewProps) {
  const derivedTab: 'jobs' | 'new_job' | 'catalog' =
    activePath === '/admin/services/new'
      ? 'new_job'
      : activePath === '/admin/service-catalog'
      ? 'catalog'
      : 'jobs';

  const [activeTab, setActiveTab] = useState<'jobs' | 'new_job' | 'catalog'>(derivedTab);
  const [selectedServiceId, setSelectedServiceId] = useState<string | null>(null);
  const [jobSearch, setJobSearch] = useState('');
  const [jobStatusFilter, setJobStatusFilter] = useState<'all' | ServiceJobStatus>('all');
  const [catalogSearch, setCatalogSearch] = useState('');

  // Add / Edit Service Modal state
  const [serviceModalOpen, setServiceModalOpen] = useState(false);
  const [editingService, setEditingService] = useState<ServiceItem | null>(null);
  const [svcName, setSvcName] = useState('');
  const [svcCategory, setSvcCategory] = useState('');
  const [svcDescription, setSvcDescription] = useState('');
  const [svcPrice, setSvcPrice] = useState('');
  const [svcCommission, setSvcCommission] = useState('20');
  const [svcActive, setSvcActive] = useState(true);

  // New Service Job Form state
  const [jobServiceId, setJobServiceId] = useState(data.services[0]?.id || '');
  const [jobCustomerId, setJobCustomerId] = useState(data.customers[0]?.id || '');
  const [jobTechnician, setJobTechnician] = useState(data.users[0]?.name || 'Rashedul Karim');
  const [jobFee, setJobFee] = useState(String(data.services[0]?.price || ''));
  const [jobDeviceDetails, setJobDeviceDetails] = useState('');
  const [jobEstimatedDelivery, setJobEstimatedDelivery] = useState(
    new Date(Date.now() + 86400000).toISOString().slice(0, 10)
  );
  const [jobSpareProductId, setJobSpareProductId] = useState('');
  const [jobSpareQty, setJobSpareQty] = useState('1');
  const [jobNotes, setJobNotes] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setActiveTab(derivedTab);
    setSelectedServiceId(null);
    setError(null);
  }, [derivedTab]);

  const serviceCategoryOptions = useMemo(
    () => filterCategoriesByType(data.productCategories, 'SERVICE', true),
    [data.productCategories]
  );

  const selectedService = useMemo(
    () => data.services.find((s) => s.id === selectedServiceId) || null,
    [data.services, selectedServiceId]
  );

  const filteredJobs = useMemo(() => {
    const q = jobSearch.trim().toLowerCase();
    return data.serviceJobs.filter((j) => {
      if (jobStatusFilter !== 'all' && j.status !== jobStatusFilter) return false;
      if (!q) return true;
      return (
        j.jobNo.toLowerCase().includes(q) ||
        j.serviceName.toLowerCase().includes(q) ||
        j.customerName.toLowerCase().includes(q) ||
        j.technicianName.toLowerCase().includes(q) ||
        (j.notes || '').toLowerCase().includes(q)
      );
    });
  }, [data.serviceJobs, jobSearch, jobStatusFilter]);

  const filteredServices = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return data.services.filter(
      (s) =>
        !q ||
        s.name.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q) ||
        (s.description || '').toLowerCase().includes(q)
    );
  }, [data.services, catalogSearch]);

  const relatedJobs = useMemo(
    () =>
      selectedService
        ? data.serviceJobs.filter((j) => j.serviceId === selectedService.id)
        : [],
    [data.serviceJobs, selectedService]
  );

  function switchTab(next: 'jobs' | 'new_job' | 'catalog') {
    setActiveTab(next);
    setSelectedServiceId(null);
    setError(null);
    setNotice(null);
    if (onNavigate) {
      if (next === 'jobs') onNavigate('/admin/services');
      else if (next === 'new_job') onNavigate('/admin/services/new');
      else onNavigate('/admin/service-catalog');
    }
  }

  function openCreateServiceModal() {
    setEditingService(null);
    setSvcName('');
    setSvcCategory(serviceCategoryOptions[0]?.name || 'Phone Repair');
    setSvcDescription('');
    setSvcPrice('');
    setSvcCommission('20');
    setSvcActive(true);
    setError(null);
    setServiceModalOpen(true);
  }

  function openEditServiceModal(svc: ServiceItem) {
    setEditingService(svc);
    setSvcName(svc.name);
    setSvcCategory(svc.category);
    setSvcDescription(svc.description || '');
    setSvcPrice(String(svc.price));
    setSvcCommission(String(svc.staffCommissionPercent));
    setSvcActive(svc.active);
    setError(null);
    setServiceModalOpen(true);
  }

  async function handleSaveService(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (editingService) {
        await apiRequest(`/api/erp/services/${editingService.id}`, {
          method: 'PATCH',
          body: {
            name: svcName.trim(),
            category: svcCategory,
            description: svcDescription.trim(),
            price: Number(svcPrice) || 0,
            staffCommissionPercent: Number(svcCommission) || 0,
            active: svcActive,
          },
        });
        const msg = `Updated service "${svcName.trim()}".`;
        setNotice(msg);
        onToast?.(msg);
      } else {
        await apiRequest<{ service: ServiceItem }>('/api/erp/services', {
          method: 'POST',
          body: {
            name: svcName.trim(),
            category: svcCategory,
            description: svcDescription.trim(),
            price: Number(svcPrice) || 0,
            staffCommissionPercent: Number(svcCommission) || 0,
            active: svcActive,
          },
        });
        const msg = `Added service "${svcName.trim()}" to Service List.`;
        setNotice(msg);
        onToast?.(msg);
      }
      setServiceModalOpen(false);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save service.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateJob(e: React.FormEvent) {
    e.preventDefault();
    const targetServiceId = selectedService?.id || jobServiceId;
    if (!targetServiceId) {
      setError('Select a service from the catalog first.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const combinedNotes = [
        jobDeviceDetails.trim() ? `Device/Item: ${jobDeviceDetails.trim()}` : '',
        jobEstimatedDelivery ? `Est. Delivery: ${jobEstimatedDelivery}` : '',
        jobNotes.trim(),
      ]
        .filter(Boolean)
        .join(' · ');

      const res = await apiRequest<{ job: ServiceJob }>('/api/erp/services/jobs', {
        method: 'POST',
        body: {
          serviceId: targetServiceId,
          customerId: jobCustomerId || undefined,
          technicianName: jobTechnician.trim() || 'Counter Technician',
          fee: Number(jobFee) > 0 ? Number(jobFee) : undefined,
          spareProductId: jobSpareProductId || undefined,
          spareQty: jobSpareProductId ? Math.max(1, Number(jobSpareQty) || 1) : 0,
          notes: combinedNotes || 'Walk-in repair & service order',
        },
      });
      setJobDeviceDetails('');
      setJobNotes('');
      setJobSpareProductId('');
      const msg = `Service Job ${res.job.jobNo} created for ${res.job.customerName}.`;
      setNotice(msg);
      onToast?.(msg);
      await onRefresh();
      if (activeTab === 'new_job') {
        switchTab('jobs');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create service job.');
    } finally {
      setBusy(false);
    }
  }

  async function handleJobStatus(jobId: string, status: ServiceJobStatus) {
    setBusy(true);
    setError(null);
    try {
      await apiRequest(`/api/erp/services/jobs/${jobId}`, {
        method: 'PATCH',
        body: { status },
      });
      onToast?.(`Job status updated to ${JOB_STATUS_LABELS[status]}.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update job status.');
    } finally {
      setBusy(false);
    }
  }

  const jobColumns: DataTableColumn<ServiceJob>[] = [
    {
      key: 'jobNo',
      header: 'Job Ticket #',
      render: (j) => (
        <div>
          <div className="font-mono font-bold text-slate-900">{j.jobNo}</div>
          <div className="text-[11px] text-slate-500">{j.createdAt.slice(0, 10)}</div>
        </div>
      ),
    },
    {
      key: 'serviceName',
      header: 'Service & Details',
      render: (j) => (
        <div>
          <div className="font-semibold text-slate-900">{j.serviceName}</div>
          <div className="text-[11px] text-slate-500 truncate max-w-[260px]">{j.notes}</div>
        </div>
      ),
    },
    {
      key: 'customerName',
      header: 'Customer',
      render: (j) => <span className="font-medium text-slate-800">{j.customerName}</span>,
    },
    {
      key: 'technicianName',
      header: 'Assigned Technician',
      render: (j) => <span className="text-slate-700">{j.technicianName}</span>,
    },
    {
      key: 'fee',
      header: 'Service Charge',
      align: 'right',
      render: (j) => (
        <div>
          <div className="font-mono font-bold text-slate-900">{formatBDT(j.fee)}</div>
          <div className="text-[10px] text-slate-500">
            Staff comm: {formatBDT(j.staffCommissionAmount)}
          </div>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Job Status',
      align: 'right',
      render: (j) => (
        <select
          aria-label={`Status for ${j.jobNo}`}
          disabled={busy}
          value={j.status}
          onChange={(e) => handleJobStatus(j.id, e.target.value as ServiceJobStatus)}
          className={`rounded-lg border px-2.5 py-1 text-xs font-semibold cursor-pointer ${JOB_STATUS_COLORS[j.status]}`}
        >
          <option value="queued">Pending</option>
          <option value="in_progress">Working</option>
          <option value="completed">Ready</option>
          <option value="billed">Delivered / Billed</option>
        </select>
      ),
    },
  ];

  const serviceColumns: DataTableColumn<ServiceItem>[] = [
    {
      key: 'name',
      header: 'Service Name',
      render: (s) => (
        <div>
          <button
            type="button"
            onClick={() => setSelectedServiceId(s.id)}
            className="font-semibold text-slate-900 hover:text-teal-700 text-left cursor-pointer"
          >
            {s.name}
          </button>
          {s.description && (
            <div className="text-[11px] text-slate-500 truncate max-w-[280px]">{s.description}</div>
          )}
        </div>
      ),
    },
    {
      key: 'category',
      header: 'Service Category',
      render: (s) => (
        <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
          {s.category}
        </span>
      ),
    },
    {
      key: 'price',
      header: 'Default Charge',
      align: 'right',
      render: (s) => <span className="font-mono font-bold text-slate-900">{formatBDT(s.price)}</span>,
    },
    {
      key: 'comm',
      header: 'Staff Commission',
      align: 'right',
      render: (s) => <span className="font-mono text-slate-700">{s.staffCommissionPercent}%</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (s) => (
        <span
          className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
            s.active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
          }`}
        >
          {s.active ? 'Active' : 'Inactive'}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (s) => (
        <div className="inline-flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setJobServiceId(s.id);
              setJobFee(String(s.price));
              switchTab('new_job');
            }}
            className="rounded border border-teal-300 bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-800 hover:bg-teal-100 cursor-pointer"
          >
            New Job
          </button>
          <button
            type="button"
            onClick={() => openEditServiceModal(s)}
            className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            Edit
          </button>
        </div>
      ),
    },
  ];

  const openJobsCount = data.serviceJobs.filter((j) => j.status === 'queued' || j.status === 'in_progress').length;
  const readyJobsCount = data.serviceJobs.filter((j) => j.status === 'completed').length;

  return (
    <div className="space-y-6">
      {/* Header & Section Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            {activeTab === 'new_job'
              ? 'Create New Service Job'
              : activeTab === 'catalog'
              ? selectedService
                ? `Service Details — ${selectedService.name}`
                : 'Service List (Catalog)'
              : 'All Service & Repair Jobs'}
          </h1>
          <p className="text-xs text-slate-600">
            Manage service catalog pricing, open repair/service tickets, assign technicians, track spare parts, and update job statuses.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg bg-slate-100 p-1 text-xs">
            <button
              type="button"
              onClick={() => switchTab('jobs')}
              className={`rounded-md px-3 py-1.5 font-semibold cursor-pointer ${
                activeTab === 'jobs' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              All Jobs ({data.serviceJobs.length})
            </button>
            <button
              type="button"
              onClick={() => switchTab('new_job')}
              className={`rounded-md px-3 py-1.5 font-semibold cursor-pointer ${
                activeTab === 'new_job' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              + New Job
            </button>
            <button
              type="button"
              onClick={() => switchTab('catalog')}
              className={`rounded-md px-3 py-1.5 font-semibold cursor-pointer ${
                activeTab === 'catalog' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Service List ({data.services.length})
            </button>
          </div>

          {activeTab === 'catalog' && (
            <button
              type="button"
              onClick={openCreateServiceModal}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Service
            </button>
          )}
          {activeTab === 'jobs' && (
            <button
              type="button"
              onClick={() => switchTab('new_job')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              New Service Job
            </button>
          )}
        </div>
      </div>

      {notice && (
        <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs text-teal-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0" />
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800">
          {error}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 rounded-xl bg-white divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <div className="p-4">
          <div className="text-xs text-slate-500">Total Service Jobs</div>
          <div className="mt-1 font-mono text-lg font-bold text-slate-900">{data.serviceJobs.length}</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Pending / Working</div>
          <div className="mt-1 font-mono text-lg font-bold text-amber-700">{openJobsCount}</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Ready for Delivery</div>
          <div className="mt-1 font-mono text-lg font-bold text-emerald-700">{readyJobsCount}</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Active Service Catalog</div>
          <div className="mt-1 font-mono text-lg font-bold text-teal-800">
            {data.services.filter((s) => s.active).length} services
          </div>
        </div>
      </div>

      {/* VIEW 1: ALL SERVICE JOBS */}
      {activeTab === 'jobs' && (
        <DataTable
          rows={filteredJobs}
          columns={jobColumns}
          getRowKey={(j) => j.id}
          searchValue={jobSearch}
          onSearchChange={setJobSearch}
          searchPlaceholder="Search by job #, customer, technician, or service..."
          emptyMessage="No service jobs found. Click '+ New Service Job' to create your first repair ticket."
          toolbarRight={
            <select
              aria-label="Filter jobs by status"
              value={jobStatusFilter}
              onChange={(e) => setJobStatusFilter(e.target.value as 'all' | ServiceJobStatus)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
            >
              <option value="all">All Statuses</option>
              <option value="queued">Pending</option>
              <option value="in_progress">Working</option>
              <option value="completed">Ready</option>
              <option value="billed">Delivered / Billed</option>
            </select>
          }
        />
      )}

      {/* VIEW 2: NEW SERVICE JOB */}
      {activeTab === 'new_job' && (
        <form
          onSubmit={handleCreateJob}
          className="rounded-xl border border-slate-200 bg-white p-6 space-y-5 text-xs max-w-3xl"
        >
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <div className="flex items-center gap-2">
              <Wrench className="w-4 h-4 text-teal-700" />
              <h2 className="font-display text-sm font-bold text-slate-900">
                New Repair / Service Work Order
              </h2>
            </div>
            <button
              type="button"
              onClick={openCreateServiceModal}
              className="text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
            >
              + Add New Service to Catalog
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="new-job-service" className="block font-semibold text-slate-700 mb-1">
                Service Type <span className="text-red-500">*</span>
              </label>
              <select
                id="new-job-service"
                required
                value={jobServiceId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setJobServiceId(nextId);
                  const found = data.services.find((s) => s.id === nextId);
                  if (found) setJobFee(String(found.price));
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-medium"
              >
                <option value="">Select a service...</option>
                {data.services
                  .filter((s) => s.active)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.category}) — {formatBDT(s.price)}
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label htmlFor="new-job-customer" className="block font-semibold text-slate-700 mb-1">
                Customer
              </label>
              <select
                id="new-job-customer"
                value={jobCustomerId}
                onChange={(e) => setJobCustomerId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
              >
                <option value="">Walk-in Customer</option>
                {data.customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.phone})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="new-job-tech" className="block font-semibold text-slate-700 mb-1">
                Assigned Technician / Staff <span className="text-red-500">*</span>
              </label>
              <select
                id="new-job-tech"
                required
                value={jobTechnician}
                onChange={(e) => setJobTechnician(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
              >
                {data.users.map((u) => (
                  <option key={u.id} value={u.name}>
                    {u.name}
                  </option>
                ))}
                {!data.users.some((u) => u.name === jobTechnician) && jobTechnician && (
                  <option value={jobTechnician}>{jobTechnician}</option>
                )}
              </select>
            </div>

            <div>
              <label htmlFor="new-job-fee" className="block font-semibold text-slate-700 mb-1">
                Service Charge (BDT) <span className="text-red-500">*</span>
              </label>
              <input
                id="new-job-fee"
                type="number"
                min="1"
                step="0.01"
                required
                value={jobFee}
                onChange={(e) => setJobFee(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono font-semibold"
              />
            </div>

            <div>
              <label htmlFor="new-job-device" className="block font-semibold text-slate-700 mb-1">
                Device / Item Details
              </label>
              <input
                id="new-job-device"
                type="text"
                value={jobDeviceDetails}
                onChange={(e) => setJobDeviceDetails(e.target.value)}
                placeholder="e.g., Samsung A54 · Broken glass / IMEI"
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>

            <div>
              <label htmlFor="new-job-date" className="block font-semibold text-slate-700 mb-1">
                Estimated Delivery Date
              </label>
              <div className="relative">
                <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                <input
                  id="new-job-date"
                  type="date"
                  value={jobEstimatedDelivery}
                  onChange={(e) => setJobEstimatedDelivery(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 pl-8 pr-3 py-2 font-mono"
                />
              </div>
            </div>

            <div>
              <label htmlFor="new-job-part" className="block font-semibold text-slate-700 mb-1">
                Spare Part Used (Optional — Auto Deducts Stock)
              </label>
              <select
                id="new-job-part"
                value={jobSpareProductId}
                onChange={(e) => setJobSpareProductId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
              >
                <option value="">No spare part consumed</option>
                {data.products
                  .filter((p) => p.stockQty > 0)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} (Stock: {p.stockQty} {p.unit})
                    </option>
                  ))}
              </select>
            </div>

            {jobSpareProductId && (
              <div>
                <label htmlFor="new-job-part-qty" className="block font-semibold text-slate-700 mb-1">
                  Spare Part Quantity
                </label>
                <input
                  id="new-job-part-qty"
                  type="number"
                  min="1"
                  value={jobSpareQty}
                  onChange={(e) => setJobSpareQty(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
                />
              </div>
            )}

            <div className="sm:col-span-2">
              <label htmlFor="new-job-notes" className="block font-semibold text-slate-700 mb-1">
                Problem Description &amp; Customer Instructions
              </label>
              <textarea
                id="new-job-notes"
                rows={3}
                value={jobNotes}
                onChange={(e) => setJobNotes(e.target.value)}
                placeholder="Describe repair steps, password/SIM tray status, or delivery instructions..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => switchTab('jobs')}
              className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-teal-700 px-5 py-2 font-semibold text-white hover:bg-teal-800 cursor-pointer"
            >
              {busy ? 'Creating Job...' : 'Create Service Job'}
            </button>
          </div>
        </form>
      )}

      {/* VIEW 3: SERVICE LIST (CATALOG) */}
      {activeTab === 'catalog' && !selectedService && (
        <DataTable
          rows={filteredServices}
          columns={serviceColumns}
          getRowKey={(s) => s.id}
          searchValue={catalogSearch}
          onSearchChange={setCatalogSearch}
          searchPlaceholder="Search services by name or category..."
          emptyMessage="No services in catalog yet. Click 'Add Service' to create one."
        />
      )}

      {/* SERVICE DETAILS SUB-VIEW */}
      {activeTab === 'catalog' && selectedService && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setSelectedServiceId(null)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Service List
            </button>
            <button
              type="button"
              onClick={() => openEditServiceModal(selectedService)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              <Edit3 className="h-3.5 w-3.5" />
              Edit Service
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
              <div className="flex items-center gap-2 font-display text-sm font-bold text-slate-900">
                <Wrench className="h-4 w-4 text-teal-700" />
                {selectedService.name}
              </div>
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div>
                  <div className="text-slate-500">Category</div>
                  <div className="font-semibold text-slate-900">{selectedService.category}</div>
                </div>
                <div>
                  <div className="text-slate-500">Default Charge</div>
                  <div className="font-mono text-base font-bold text-teal-800">
                    {formatBDT(selectedService.price)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Technician Commission</div>
                  <div className="font-mono font-semibold text-slate-900">
                    {selectedService.staffCommissionPercent}%
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Status</div>
                  <div className="font-semibold text-slate-900">
                    {selectedService.active ? 'Active' : 'Inactive'}
                  </div>
                </div>
              </div>
              {selectedService.description && (
                <p className="border-t border-slate-100 pt-2 text-slate-600">
                  {selectedService.description}
                </p>
              )}
              <button
                type="button"
                onClick={() => {
                  setJobServiceId(selectedService.id);
                  setJobFee(String(selectedService.price));
                  switchTab('new_job');
                }}
                className="w-full rounded-lg bg-teal-700 py-2 font-semibold text-white hover:bg-teal-800 cursor-pointer"
              >
                Open New Job for This Service
              </button>
            </div>

            <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="border-b border-slate-200 px-5 py-3.5 text-sm font-bold text-slate-900">
                Service Jobs History ({relatedJobs.length})
              </div>
              <div className="divide-y divide-slate-100 text-xs">
                {relatedJobs.length === 0 ? (
                  <div className="px-5 py-10 text-center text-slate-400">
                    No job tickets created for this service yet.
                  </div>
                ) : (
                  relatedJobs.map((j) => (
                    <div key={j.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="font-mono font-bold text-slate-900">
                          {j.jobNo} · {j.customerName}
                        </div>
                        <div className="text-[11px] text-slate-600">
                          Technician: {j.technicianName} · Charge {formatBDT(j.fee)} · Commission{' '}
                          {formatBDT(j.staffCommissionAmount)}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">{j.notes}</div>
                      </div>
                      <select
                        aria-label={`Status for ${j.jobNo}`}
                        value={j.status}
                        onChange={(e) => handleJobStatus(j.id, e.target.value as ServiceJobStatus)}
                        className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${JOB_STATUS_COLORS[j.status]}`}
                      >
                        <option value="queued">Pending</option>
                        <option value="in_progress">Working</option>
                        <option value="completed">Ready</option>
                        <option value="billed">Delivered / Billed</option>
                      </select>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ADD / EDIT SERVICE MODAL */}
      <FormModal
        open={serviceModalOpen}
        onClose={() => setServiceModalOpen(false)}
        title={editingService ? `Edit Service — ${editingService.name}` : 'Add New Service'}
        subtitle="Services use SERVICE-type categories and appear immediately in POS and New Job forms."
        size="md"
        onSubmit={handleSaveService}
        submitLabel={editingService ? 'Save Service Changes' : 'Create Service'}
        submitting={busy}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
          <div className="sm:col-span-2">
            <label htmlFor="m-svc-name" className="block font-semibold text-slate-700 mb-1">
              Service Name <span className="text-red-500">*</span>
            </label>
            <input
              id="m-svc-name"
              type="text"
              required
              value={svcName}
              onChange={(e) => setSvcName(e.target.value)}
              placeholder="e.g., Smartphone Display Replacement"
              className="w-full rounded-lg border border-slate-300 px-3 py-2"
            />
          </div>

          <div>
            <label htmlFor="m-svc-cat" className="block font-semibold text-slate-700 mb-1">
              Service Category <span className="text-red-500">*</span>
            </label>
            <select
              id="m-svc-cat"
              required
              value={svcCategory}
              onChange={(e) => setSvcCategory(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
            >
              {svcCategory && !serviceCategoryOptions.some((c) => c.name === svcCategory) && (
                <option value={svcCategory}>{svcCategory}</option>
              )}
              {serviceCategoryOptions.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="m-svc-price" className="block font-semibold text-slate-700 mb-1">
              Default Service Charge (BDT) <span className="text-red-500">*</span>
            </label>
            <input
              id="m-svc-price"
              type="number"
              min="1"
              step="0.01"
              required
              value={svcPrice}
              onChange={(e) => setSvcPrice(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
            />
          </div>

          <div>
            <label htmlFor="m-svc-comm" className="block font-semibold text-slate-700 mb-1">
              Technician Commission (%)
            </label>
            <input
              id="m-svc-comm"
              type="number"
              min="0"
              max="80"
              value={svcCommission}
              onChange={(e) => setSvcCommission(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
            />
          </div>

          <div className="flex items-end pb-2">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={svcActive}
                onChange={(e) => setSvcActive(e.target.checked)}
              />
              <span className="font-semibold text-slate-700">Active in POS &amp; Jobs</span>
            </label>
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="m-svc-desc" className="block font-semibold text-slate-700 mb-1">
              Estimated Duration / Notes
            </label>
            <textarea
              id="m-svc-desc"
              rows={2}
              value={svcDescription}
              onChange={(e) => setSvcDescription(e.target.value)}
              placeholder="e.g., Est. 45 mins · Includes 30-day fitting warranty"
              className="w-full rounded-lg border border-slate-300 px-3 py-2"
            />
          </div>
        </div>
      </FormModal>
    </div>
  );
}
