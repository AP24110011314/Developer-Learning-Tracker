import { useEffect, useState, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import toast from 'react-hot-toast';
import {
  Plus, LayoutGrid, LayoutList, Filter, Search, ExternalLink,
  Edit3, Trash2, ChevronLeft, ChevronRight, X, Download, Upload,
} from 'lucide-react';
import api from '../api.js';
import useDocumentTitle from '../hooks/useDocumentTitle.js';
import { isSafeHttpUrl } from '../utils/url.js';
import { Button } from '../components/ui/Button.jsx';
import { Badge, TopicTag } from '../components/ui/Badge.jsx';
import { Card, CardBody } from '../components/ui/Card.jsx';
import { Modal } from '../components/ui/Modal.jsx';
import { Input, Select, Textarea } from '../components/ui/Input.jsx';
import { Skeleton } from '../components/ui/Skeleton.jsx';
import { EmptyState } from '../components/ui/EmptyState.jsx';
import { Tabs } from '../components/ui/Tabs.jsx';

const emptyForm = {
  title: '', platform: 'other', url: '', difficulty: 'medium',
  topics: '', status: 'solved', timeMinutes: '', notes: '', solvedAt: '',
};

const DIFF_LABEL = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
const STATUS_LABEL = { solved: 'Solved', revisit: 'Revisit', stuck: 'Stuck' };

const VIEW_TABS = [
  { id: 'table', label: 'Table', icon: LayoutList },
  { id: 'card',  label: 'Cards', icon: LayoutGrid },
];

function toLocalDatetimeValue(dateInput) {
  if (!dateInput) return '';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function ProblemCard({ p, onEdit, onDelete, onStatusChange }) {
  return (
    <motion.div
      layout
      initial={{ opacity: 0, scale: 0.97 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.97 }}
      className="card card-hover p-4 space-y-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex-1 min-w-0">
          {isSafeHttpUrl(p.url) ? (
            <a
              href={p.url}
              target="_blank"
              rel="noreferrer"
              className="font-semibold text-[var(--text-primary)] hover:text-primary-500 transition-colors flex items-start gap-1 group"
            >
              <span className="leading-snug">{p.title}</span>
              <ExternalLink size={12} className="mt-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
            </a>
          ) : (
            <span className="font-semibold text-[var(--text-primary)] leading-snug">{p.title}</span>
          )}
          {p.platform && p.platform !== 'other' && (
            <div className="text-xs text-[var(--text-muted)] mt-0.5 capitalize">{p.platform}</div>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={() => onEdit(p)}
            aria-label={`Edit ${p.title}`}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-input)] hover:text-primary-500 transition-colors"
          >
            <Edit3 size={14} />
          </button>
          <button
            onClick={() => onDelete(p)}
            aria-label={`Delete ${p.title}`}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-input)] hover:text-rose-500 transition-colors"
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Badge variant={p.difficulty} dot>{DIFF_LABEL[p.difficulty]}</Badge>
        <Badge variant={p.status} dot>{STATUS_LABEL[p.status]}</Badge>
      </div>

      {(p.topics || []).length > 0 && (
        <div className="flex flex-wrap gap-1">
          {p.topics.map((t) => <TopicTag key={t} topic={t} />)}
        </div>
      )}

      <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
        <span>{p.solvedAt ? new Date(p.solvedAt).toLocaleDateString() : '—'}</span>
        {p.timeMinutes > 0 && <span>{p.timeMinutes}m</span>}
      </div>

      {/* Quick status toggle */}
      <div className="flex gap-1.5 pt-1 border-t border-[var(--border)]">
        {['solved', 'revisit', 'stuck'].map((s) => (
          <button
            key={s}
            onClick={() => onStatusChange(p, s)}
            className={`text-[10px] font-semibold px-2 py-0.5 rounded-full transition-colors ${
              p.status === s
                ? s === 'solved' ? 'bg-emerald-500 text-white' : s === 'revisit' ? 'bg-amber-500 text-white' : 'bg-rose-500 text-white'
                : 'bg-[var(--bg-input)] text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
            }`}
          >
            {STATUS_LABEL[s]}
          </button>
        ))}
      </div>
    </motion.div>
  );
}

function TableRow({ p, onEdit, onDelete, onStatusChange }) {
  return (
    <motion.tr
      layout
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="border-t border-[var(--border)] hover:bg-[var(--bg-card-hover)] transition-colors group"
    >
      <td className="px-3 sm:px-4 py-3 text-sm max-w-xs">
        {isSafeHttpUrl(p.url) ? (
          <a
            href={p.url}
            target="_blank"
            rel="noreferrer"
            className="font-medium text-[var(--text-primary)] hover:text-primary-500 transition-colors flex items-center gap-1 group/link"
          >
            <span className="truncate">{p.title}</span>
            <ExternalLink size={11} className="opacity-0 group-hover/link:opacity-100 transition-opacity shrink-0" />
          </a>
        ) : (
          <span className="font-medium text-[var(--text-primary)] truncate">{p.title}</span>
        )}
      </td>
      <td className="px-3 sm:px-4 py-3 whitespace-nowrap">
        <Badge variant={p.difficulty} dot>{DIFF_LABEL[p.difficulty]}</Badge>
      </td>
      <td className="px-3 sm:px-4 py-3 whitespace-nowrap">
        <select
          value={p.status}
          onChange={(e) => onStatusChange(p, e.target.value)}
          className="text-xs font-semibold rounded-full px-2.5 py-1 border-0 cursor-pointer focus:ring-2 focus:ring-primary-500 shadow-2xs"
          style={{
            background: p.status === 'solved' ? 'var(--color-solved-bg)' : p.status === 'revisit' ? 'var(--color-revisit-bg)' : 'var(--color-stuck-bg)',
            color: p.status === 'solved' ? 'var(--color-solved)' : p.status === 'revisit' ? 'var(--color-revisit)' : 'var(--color-stuck)',
          }}
        >
          <option value="solved">Solved</option>
          <option value="revisit">Revisit</option>
          <option value="stuck">Stuck</option>
        </select>
      </td>
      <td className="px-3 sm:px-4 py-3 max-w-[180px]">
        <div className="flex flex-wrap gap-1">
          {(p.topics || []).slice(0, 3).map((t) => <TopicTag key={t} topic={t} />)}
          {(p.topics || []).length > 3 && (
            <span className="text-xs text-[var(--text-muted)]">+{p.topics.length - 3}</span>
          )}
        </div>
      </td>
      <td className="px-3 sm:px-4 py-3 text-xs text-[var(--text-muted)] whitespace-nowrap">
        {p.solvedAt ? new Date(p.solvedAt).toLocaleDateString() : '—'}
      </td>
      <td className="px-3 sm:px-4 py-3 text-xs text-[var(--text-muted)] whitespace-nowrap">
        {p.timeMinutes > 0 ? `${p.timeMinutes}m` : '—'}
      </td>
      <td className="px-3 sm:px-4 py-3 whitespace-nowrap">
        <div className="flex gap-1.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
          <button
            onClick={() => onEdit(p)}
            aria-label={`Edit ${p.title}`}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-input)] hover:text-primary-500 transition-colors"
          >
            <Edit3 size={15} />
          </button>
          <button
            onClick={() => onDelete(p)}
            aria-label={`Delete ${p.title}`}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-input)] hover:text-rose-500 transition-colors"
          >
            <Trash2 size={15} />
          </button>
        </div>
      </td>
    </motion.tr>
  );
}

export default function Problems() {
  useDocumentTitle('Problems');
  const [items, setItems] = useState([]);
  const [meta, setMeta] = useState({ page: 1, totalPages: 1, total: 0 });
  const [availableTopics, setAvailableTopics] = useState([]);
  const [filters, setFilters] = useState({
    difficulty: '', status: '', topic: '', q: '', from: '', to: '', sort: 'date_desc', page: 1, limit: 20,
  });
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [view, setView] = useState(() => (typeof window !== 'undefined' && window.innerWidth < 640 ? 'card' : 'table'));
  const [searchInput, setSearchInput] = useState('');
  const [exporting, setExporting] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importCsvText, setImportCsvText] = useState('');
  const [importPreview, setImportPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const searchRef = useRef(null);
  const debounceTimer = useRef(null);
  const filtersRef = useRef(filters);
  filtersRef.current = filters;

  // Keyboard shortcuts
  useEffect(() => {
    const handler = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
      if (e.key === 'n' || e.key === 'N') openAdd();
      if (e.key === '/') { e.preventDefault(); searchRef.current?.focus(); }
      if (e.key === 'Escape') { setModalOpen(false); setDeleteTarget(null); setImportModalOpen(false); }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  const fetchProblems = useCallback(async (f = filtersRef.current) => {
    setLoading(true);
    try {
      const params = {};
      for (const [k, v] of Object.entries(f)) if (v !== '' && v != null) params[k] = v;
      const { data } = await api.get('/problems', { params });
      setItems(data.items);
      setMeta({ page: data.page, totalPages: data.totalPages, total: data.total });
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to load problems');
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchTopics = useCallback(async () => {
    try {
      const { data } = await api.get('/stats/topics');
      setAvailableTopics((data || []).map((t) => t.topic).filter(Boolean));
    } catch {
      // Non-blocking: filter still works even if topics fail to load
    }
  }, []);

  useEffect(() => {
    fetchProblems(filtersRef.current);
    fetchTopics();
  }, [fetchProblems, fetchTopics]);

  const applyFilters = (patch = {}) => {
    const f = { ...filters, ...patch, page: 1 };
    filtersRef.current = f;
    setFilters(f);
    fetchProblems(f);
  };

  const handleSearchChange = (val) => {
    setSearchInput(val);
    if (debounceTimer.current) clearTimeout(debounceTimer.current);
    debounceTimer.current = setTimeout(() => {
      applyFilters({ q: val.trim() });
    }, 300);
  };

  const clearSearch = () => {
    setSearchInput('');
    if (debounceTimer.current) clearTimeout(debounceTimer.current);
    applyFilters({ q: '' });
    searchRef.current?.focus();
  };

  const changePage = (delta) => {
    const next = Math.min(Math.max(1, filters.page + delta), Math.max(1, meta.totalPages));
    const f = { ...filters, page: next };
    filtersRef.current = f;
    setFilters(f);
    fetchProblems(f);
  };

  const openAdd = () => { setEditing(null); setForm(emptyForm); setModalOpen(true); };

  const openEdit = (p) => {
    setEditing(p);
    setForm({
      title: p.title || '',
      platform: p.platform || 'other',
      url: p.url || '',
      difficulty: p.difficulty || 'medium',
      topics: (p.topics || []).join(', '),
      status: p.status || 'solved',
      timeMinutes: p.timeMinutes ?? '',
      notes: p.notes || '',
      solvedAt: toLocalDatetimeValue(p.solvedAt),
    });
    setModalOpen(true);
  };

  const toPayload = () => {
    const payload = {
      title: form.title.trim(),
      platform: form.platform || 'other',
      difficulty: form.difficulty,
      status: form.status,
      url: form.url.trim(),
      topics: form.topics.split(',').map((t) => t.trim()).filter(Boolean),
      timeMinutes: form.timeMinutes === '' ? 0 : Number(form.timeMinutes),
      notes: form.notes,
    };
    if (form.solvedAt) payload.solvedAt = new Date(form.solvedAt).toISOString();
    return payload;
  };

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await api.put(`/problems/${editing._id}`, toPayload());
        toast.success('Problem updated!');
      } else {
        await api.post('/problems', toPayload());
        toast.success('Problem added!');
      }
      setModalOpen(false);
      fetchProblems(filtersRef.current);
      fetchTopics();
    } catch (err) {
      const data = err.response?.data;
      const details = data?.errors
        ? Object.values(data.errors).flat().filter((m) => typeof m === 'string').join('; ')
        : '';
      toast.error(details || data?.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    try {
      await api.delete(`/problems/${deleteTarget._id}`);
      toast.success('Problem deleted');
      setDeleteTarget(null);
      fetchProblems(filtersRef.current);
      fetchTopics();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Delete failed');
    }
  };

  const onStatusChange = async (p, newStatus) => {
    try {
      await api.put(`/problems/${p._id}`, { status: newStatus });
      toast.success(`Marked as ${newStatus}`);
      fetchProblems(filtersRef.current);
    } catch {
      toast.error('Failed to update status');
    }
  };

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const params = {};
      for (const [k, v] of Object.entries(filtersRef.current)) {
        if (k !== 'page' && k !== 'limit' && v !== '' && v != null) params[k] = v;
      }
      const { data } = await api.get('/problems/export', { params, responseType: 'blob' });
      const url = URL.createObjectURL(new Blob([data], { type: 'text/csv;charset=utf-8;' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'bigo-problems.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success('Exported CSV');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Export failed');
    } finally {
      setExporting(false);
    }
  };

  const openImportModal = () => {
    setImportCsvText('');
    setImportPreview(null);
    setImportModalOpen(true);
  };

  const runPreview = async (csvText) => {
    if (!csvText.trim()) {
      setImportPreview(null);
      return;
    }
    setPreviewLoading(true);
    try {
      const { data } = await api.post('/problems/import/preview', { csv: csvText });
      setImportPreview(data);
    } catch (err) {
      setImportPreview(null);
      toast.error(err.response?.data?.message || 'Failed to parse CSV');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleCsvFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setImportCsvText(text);
    await runPreview(text);
  };

  const confirmImportCsv = async () => {
    if (!importCsvText.trim()) return;
    setImporting(true);
    try {
      const { data } = await api.post('/problems/import', { csv: importCsvText });
      toast.success(
        `Imported ${data.imported} ${data.imported === 1 ? 'problem' : 'problems'}` +
        (data.skippedDuplicates ? ` (${data.skippedDuplicates} duplicates skipped)` : '')
      );
      setImportModalOpen(false);
      fetchProblems(filtersRef.current);
      fetchTopics();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Import failed');
    } finally {
      setImporting(false);
    }
  };

  // Active filter chips
  const activeFilters = Object.entries({
    difficulty: filters.difficulty,
    status: filters.status,
    topic: filters.topic,
    from: filters.from,
    to: filters.to,
    q: filters.q,
    sort: filters.sort !== 'date_desc' ? filters.sort : '',
  })
    .filter(([, v]) => v)
    .map(([k, v]) => ({ key: k, value: v }));

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-[var(--text-primary)] tracking-tight">Problems</h1>
          <p className="text-sm text-[var(--text-muted)] mt-0.5">
            {meta.total} {meta.total === 1 ? 'problem' : 'problems'} logged
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={openImportModal} id="import-csv-btn">
            <Upload size={15} />
            <span>Import CSV</span>
          </Button>
          <Button variant="secondary" size="sm" onClick={handleExportCsv} loading={exporting} id="export-csv-btn">
            <Download size={15} />
            <span>Export CSV</span>
          </Button>
          <Button onClick={openAdd} id="add-problem-btn" className="shadow-md shadow-primary-500/20">
            <Plus size={16} />
            <span>Add Problem</span>
            <span className="hidden sm:inline bg-white/20 text-white text-[11px] font-bold px-1.5 py-0.5 rounded-md ml-1">N</span>
          </Button>
        </div>
      </div>

      {/* Quick-add search + filters */}
      <div className="card p-4 space-y-3.5 shadow-sm">
        <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center">
          <div className="relative flex-1 group">
            <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] group-focus-within:text-primary-500 transition-colors pointer-events-none">
              <Search size={18} />
            </div>
            <input
              ref={searchRef}
              placeholder="Search by title, topic, or platform…"
              value={searchInput}
              onChange={(e) => handleSearchChange(e.target.value)}
              className="w-full h-11 pl-11 pr-20 bg-[var(--bg-input)] hover:bg-[var(--bg-card)] focus:bg-[var(--bg-card)] border border-[var(--border)] focus:border-primary-500 rounded-xl text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] transition-all shadow-sm focus:outline-none focus:ring-2 focus:ring-primary-500/20"
              id="problems-search"
            />
            <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
              {searchInput && (
                <button
                  type="button"
                  onClick={clearSearch}
                  className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-card-hover)] transition-colors"
                  title="Clear search"
                >
                  <X size={15} />
                </button>
              )}
              <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)] bg-[var(--bg-card)] border border-[var(--border)] rounded-md shadow-2xs pointer-events-none">
                /
              </kbd>
            </div>
          </div>
          <div className="flex-shrink-0 self-end sm:self-auto">
            <Tabs tabs={VIEW_TABS} active={view} onChange={setView} />
          </div>
        </div>

        {/* Filter chips */}
        <div className="flex items-center gap-1.5 sm:gap-2 pt-1 border-t border-[var(--border)] overflow-x-auto pb-1 sm:pb-0 sm:flex-wrap">
          <span className="text-xs font-medium text-[var(--text-muted)] mr-1 flex items-center gap-1 shrink-0">
            <Filter size={12} /> Filters:
          </span>
          {['easy', 'medium', 'hard'].map((d) => (
            <button
              key={d}
              onClick={() => applyFilters({ difficulty: filters.difficulty === d ? '' : d })}
              className={`px-2.5 sm:px-3 py-1 rounded-lg text-xs font-semibold border transition-all shrink-0 ${
                filters.difficulty === d
                  ? d === 'easy' ? 'bg-emerald-500 text-white border-emerald-500 shadow-xs'
                  : d === 'medium' ? 'bg-amber-500 text-white border-amber-500 shadow-xs'
                  : 'bg-rose-500 text-white border-rose-500 shadow-xs'
                  : 'bg-[var(--bg-input)] text-[var(--text-secondary)] border-[var(--border)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
              }`}
            >
              {d.charAt(0).toUpperCase() + d.slice(1)}
            </button>
          ))}
          <div className="w-px h-4 bg-[var(--border)] mx-0.5 shrink-0" />
          {['solved', 'revisit', 'stuck'].map((s) => (
            <button
              key={s}
              onClick={() => applyFilters({ status: filters.status === s ? '' : s })}
              className={`px-2.5 sm:px-3 py-1 rounded-lg text-xs font-semibold border transition-all shrink-0 ${
                filters.status === s
                  ? s === 'solved' ? 'bg-emerald-500 text-white border-emerald-500 shadow-xs'
                  : s === 'revisit' ? 'bg-amber-500 text-white border-amber-500 shadow-xs'
                  : 'bg-rose-500 text-white border-rose-500 shadow-xs'
                  : 'bg-[var(--bg-input)] text-[var(--text-secondary)] border-[var(--border)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
              }`}
            >
              {STATUS_LABEL[s]}
            </button>
          ))}

          {/* Clear chips */}
          {activeFilters.length > 0 && (
            <button
              onClick={() => {
                setSearchInput('');
                applyFilters({ difficulty: '', status: '', topic: '', q: '', from: '', to: '', sort: 'date_desc' });
              }}
              className="text-xs text-[var(--text-muted)] hover:text-rose-500 flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-rose-500/10 transition-colors ml-auto font-medium shrink-0"
            >
              <X size={13} /> Reset
            </button>
          )}
        </div>

        {/* Topic, Date Range & Sort controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-2 border-t border-[var(--border)]">
          <div>
            <label htmlFor="filter-topic" className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">
              Topic
            </label>
            <select
              id="filter-topic"
              value={filters.topic}
              onChange={(e) => applyFilters({ topic: e.target.value })}
              className="w-full h-9 px-2.5 bg-[var(--bg-input)] border border-[var(--border)] rounded-lg text-xs text-[var(--text-primary)] focus:outline-none focus:border-primary-500"
            >
              <option value="">All topics</option>
              {availableTopics.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="filter-from" className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">
              From date
            </label>
            <input
              id="filter-from"
              type="date"
              value={filters.from}
              onChange={(e) => applyFilters({ from: e.target.value })}
              className="w-full h-9 px-2.5 bg-[var(--bg-input)] border border-[var(--border)] rounded-lg text-xs text-[var(--text-primary)] focus:outline-none focus:border-primary-500"
            />
          </div>
          <div>
            <label htmlFor="filter-to" className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">
              To date
            </label>
            <input
              id="filter-to"
              type="date"
              value={filters.to}
              onChange={(e) => applyFilters({ to: e.target.value })}
              className="w-full h-9 px-2.5 bg-[var(--bg-input)] border border-[var(--border)] rounded-lg text-xs text-[var(--text-primary)] focus:outline-none focus:border-primary-500"
            />
          </div>
          <div>
            <label htmlFor="filter-sort" className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">
              Sort by
            </label>
            <select
              id="filter-sort"
              value={filters.sort}
              onChange={(e) => applyFilters({ sort: e.target.value })}
              className="w-full h-9 px-2.5 bg-[var(--bg-input)] border border-[var(--border)] rounded-lg text-xs text-[var(--text-primary)] focus:outline-none focus:border-primary-500"
            >
              <option value="date_desc">Date: Newest first</option>
              <option value="date_asc">Date: Oldest first</option>
              <option value="difficulty_asc">Difficulty: Easy → Hard</option>
              <option value="difficulty_desc">Difficulty: Hard → Easy</option>
              <option value="time_desc">Time spent: Longest</option>
              <option value="time_asc">Time spent: Shortest</option>
            </select>
          </div>
        </div>
      </div>

      {/* Content */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-14 w-full" />)}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={activeFilters.length > 0 ? 'search' : 'empty'}
          title={activeFilters.length > 0 ? 'No problems match your filters' : 'No problems logged yet'}
          description={activeFilters.length > 0 ? 'Try adjusting your filters.' : 'Start logging problems to track your progress!'}
          action={activeFilters.length === 0 ? { label: 'Add your first problem', onClick: openAdd } : undefined}
        />
      ) : view === 'card' ? (
        <motion.div layout className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <AnimatePresence>
            {items.map((p) => (
              <ProblemCard key={p._id} p={p} onEdit={openEdit} onDelete={setDeleteTarget} onStatusChange={onStatusChange} />
            ))}
          </AnimatePresence>
        </motion.div>
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto -webkit-overflow-scrolling-touch">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-[var(--bg-input)] text-left">
                  <th className="px-3 sm:px-4 py-3 text-xs font-semibold text-[var(--text-muted)] uppercase tracking-wide whitespace-nowrap">Title</th>
                  <th className="px-3 sm:px-4 py-3 text-xs font-semibold text-[var(--text-muted)] uppercase tracking-wide whitespace-nowrap">Difficulty</th>
                  <th className="px-3 sm:px-4 py-3 text-xs font-semibold text-[var(--text-muted)] uppercase tracking-wide whitespace-nowrap">Status</th>
                  <th className="px-3 sm:px-4 py-3 text-xs font-semibold text-[var(--text-muted)] uppercase tracking-wide whitespace-nowrap">Topics</th>
                  <th className="px-3 sm:px-4 py-3 text-xs font-semibold text-[var(--text-muted)] uppercase tracking-wide whitespace-nowrap">Date</th>
                  <th className="px-3 sm:px-4 py-3 text-xs font-semibold text-[var(--text-muted)] uppercase tracking-wide whitespace-nowrap">Time</th>
                  <th className="px-3 sm:px-4 py-3 text-xs font-semibold text-[var(--text-muted)] uppercase tracking-wide whitespace-nowrap sr-only">Actions</th>
                </tr>
              </thead>
              <tbody>
                <AnimatePresence>
                  {items.map((p) => (
                    <TableRow key={p._id} p={p} onEdit={openEdit} onDelete={setDeleteTarget} onStatusChange={onStatusChange} />
                  ))}
                </AnimatePresence>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Pagination */}
      {meta.totalPages > 1 && (
        <div className="flex items-center justify-between text-sm">
          <span className="text-[var(--text-muted)]">
            Page {meta.page} of {meta.totalPages}
          </span>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={() => changePage(-1)} disabled={filters.page <= 1}>
              <ChevronLeft size={16} /> Prev
            </Button>
            <Button variant="secondary" size="sm" onClick={() => changePage(1)} disabled={filters.page >= meta.totalPages}>
              Next <ChevronRight size={16} />
            </Button>
          </div>
        </div>
      )}

      {/* Add / Edit Modal */}
      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'Edit Problem' : 'Add Problem'}>
        <form onSubmit={save} className="space-y-4">
          <Input
            id="problem-title"
            label="Title"
            placeholder="Two Sum"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            required
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              id="problem-platform"
              label="Platform"
              value={form.platform}
              onChange={(e) => setForm({ ...form, platform: e.target.value })}
            >
              <option value="leetcode">LeetCode</option>
              <option value="codeforces">Codeforces</option>
              <option value="hackerrank">HackerRank</option>
              <option value="other">Other</option>
            </Select>
            <Select
              id="problem-difficulty"
              label="Difficulty"
              value={form.difficulty}
              onChange={(e) => setForm({ ...form, difficulty: e.target.value })}
            >
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="hard">Hard</option>
            </Select>
            <Select
              id="problem-status"
              label="Status"
              value={form.status}
              onChange={(e) => setForm({ ...form, status: e.target.value })}
            >
              <option value="solved">Solved</option>
              <option value="revisit">Revisit</option>
              <option value="stuck">Stuck</option>
            </Select>
            <Input
              id="problem-time"
              label="Time (minutes)"
              type="number"
              min="0"
              placeholder="30"
              value={form.timeMinutes}
              onChange={(e) => setForm({ ...form, timeMinutes: e.target.value })}
            />
          </div>
          <Input
            id="problem-url"
            label="URL"
            placeholder="https://leetcode.com/problems/…"
            value={form.url}
            onChange={(e) => setForm({ ...form, url: e.target.value })}
          />
          <Input
            id="problem-topics"
            label="Topics"
            placeholder="arrays, binary search, dp"
            value={form.topics}
            onChange={(e) => setForm({ ...form, topics: e.target.value })}
            hint="Comma-separated"
          />
          <Input
            id="problem-solvedat"
            label="Solved At"
            type="datetime-local"
            value={form.solvedAt}
            onChange={(e) => setForm({ ...form, solvedAt: e.target.value })}
          />
          <Textarea
            id="problem-notes"
            label="Notes"
            placeholder="Approach, complexity, lessons…"
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
            rows={3}
          />
          <div className="flex gap-3 justify-end pt-2">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>
              {editing ? 'Update' : 'Add Problem'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete confirm */}
      <Modal open={!!deleteTarget} onClose={() => setDeleteTarget(null)} title="Delete Problem?" size="sm">
        <p className="text-sm text-[var(--text-secondary)] mb-5">
          Are you sure you want to delete <strong className="text-[var(--text-primary)]">"{deleteTarget?.title}"</strong>? This cannot be undone.
        </p>
        <div className="flex gap-3 justify-end">
          <Button variant="secondary" onClick={() => setDeleteTarget(null)}>Cancel</Button>
          <Button variant="danger" onClick={confirmDelete}>Delete</Button>
        </div>
      </Modal>

      {/* Import CSV Modal */}
      <Modal open={importModalOpen} onClose={() => setImportModalOpen(false)} title="Import Problems from CSV" size="lg">
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="csv-file-input" className="block text-xs font-semibold text-[var(--text-secondary)]">
              Choose a CSV file (columns: title, platform, url, difficulty, topics, status, timeMinutes, solvedAt, notes)
            </label>
            <input
              id="csv-file-input"
              type="file"
              accept=".csv,text/csv"
              onChange={handleCsvFileChange}
              className="block w-full text-xs text-[var(--text-secondary)] file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-[var(--border)] file:bg-[var(--bg-input)] file:text-xs file:font-semibold file:text-[var(--text-primary)] hover:file:bg-[var(--bg-card-hover)]"
            />
          </div>

          <Textarea
            id="csv-text-input"
            label="Or paste CSV content"
            placeholder="title,platform,url,difficulty,topics,status,timeMinutes,solvedAt,notes"
            value={importCsvText}
            onChange={(e) => {
              setImportCsvText(e.target.value);
              setImportPreview(null);
            }}
            rows={5}
          />

          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-[var(--text-muted)]">
              Duplicates (matching title & platform) are skipped automatically.
            </span>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={previewLoading}
              disabled={!importCsvText.trim()}
              onClick={() => runPreview(importCsvText)}
            >
              Preview Rows
            </Button>
          </div>

          {importPreview && (
            <div className="space-y-3 border-t border-[var(--border)] pt-3">
              <div className="flex flex-wrap gap-2 text-xs">
                <Badge variant="green">{importPreview.validCount} valid</Badge>
                <Badge variant="amber">{importPreview.duplicateCount} duplicates skipped</Badge>
                <Badge variant={importPreview.errorCount > 0 ? 'hard' : 'default'}>
                  {importPreview.errorCount} errors
                </Badge>
              </div>

              <div className="max-h-56 overflow-y-auto rounded-xl border border-[var(--border)]">
                <table className="w-full text-xs">
                  <thead className="bg-[var(--bg-input)] sticky top-0">
                    <tr className="text-left text-[var(--text-muted)]">
                      <th className="px-3 py-2">Row</th>
                      <th className="px-3 py-2">Title</th>
                      <th className="px-3 py-2">State</th>
                      <th className="px-3 py-2">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {importPreview.rows.map((r) => (
                      <tr key={r.rowNumber}>
                        <td className="px-3 py-2 text-[var(--text-muted)]">#{r.rowNumber}</td>
                        <td className="px-3 py-2 font-medium text-[var(--text-primary)]">{r.title}</td>
                        <td className="px-3 py-2">
                          <Badge variant={r.state === 'valid' ? 'green' : r.state === 'duplicate' ? 'amber' : 'hard'}>
                            {r.state}
                          </Badge>
                        </td>
                        <td className="px-3 py-2 text-[var(--text-secondary)]">
                          {r.errors.length > 0 ? r.errors.join('; ') : `${r.difficulty} · ${r.status}`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="flex gap-3 justify-end pt-2">
            <Button type="button" variant="secondary" onClick={() => setImportModalOpen(false)}>Cancel</Button>
            <Button
              type="button"
              loading={importing}
              disabled={!importPreview || importPreview.validCount === 0}
              onClick={confirmImportCsv}
            >
              Import {importPreview ? importPreview.validCount : 0} Problems
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
