import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ExternalLink,
  ListChecks,
  MessageSquare,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { api, boot } from '../api.js';
import {
  TASK_COLOR_IDS,
  colorMeta,
  cx,
  formatDate,
  formatRelative,
  fromDateInput,
  toDateInput,
} from '../utils.js';
import { renderMarkdown } from '../markdown.js';
import Avatar from './Avatar.jsx';

export default function TaskPanel({ panel, currentUser, onClose, onChanged, notify }) {
  const isCreate = panel.type === 'create';
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [ctx, setCtx] = useState(null);
  const [task, setTask] = useState(null);
  const [tags, setTags] = useState([]);
  const [subtasks, setSubtasks] = useState([]);
  const [comments, setComments] = useState([]);

  const [titleDraft, setTitleDraft] = useState('');
  const [descriptionDraft, setDescriptionDraft] = useState('');
  const [descTab, setDescTab] = useState('edit');
  const [tagInput, setTagInput] = useState('');

  const [newSubtask, setNewSubtask] = useState('');
  const [addingSubtask, setAddingSubtask] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [sendingComment, setSendingComment] = useState(false);

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const [createForm, setCreateForm] = useState(null);
  const [createError, setCreateError] = useState('');
  const [busyCreate, setBusyCreate] = useState(false);

  const taskRef = useRef(null);
  taskRef.current = task;
  const createTitleRef = useRef(null);
  const commentsEndRef = useRef(null);

  // ── Laden ────────────────────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    setCtx(null);
    setTask(null);
    setTags([]);
    setSubtasks([]);
    setComments([]);
    setTitleDraft('');
    setDescriptionDraft('');
    setDescTab('edit');
    setTagInput('');
    setNewSubtask('');
    setCommentText('');
    setConfirmDelete(false);
    setCreateError('');
    setBusyCreate(false);

    if (panel.type === 'task') {
      api('task', { params: { task_id: panel.taskId } })
        .then((res) => {
          if (cancelled) return;
          setTask(res.task);
          setTags(res.task.tags || []);
          setSubtasks(res.task.subtasks || []);
          setComments(res.task.comments || []);
          setCtx({
            project: res.project,
            columns: res.columns,
            swimlanes: res.swimlanes,
            categories: res.categories,
            users: res.users,
            colors: res.colors || {},
            permissions: res.permissions || {},
            role: res.role,
          });
          setTitleDraft(res.task.title);
          setDescriptionDraft(res.task.description || '');
          setLoading(false);
        })
        .catch((err) => {
          if (cancelled) return;
          setError(err.message || 'Aufgabe konnte nicht geladen werden.');
          setLoading(false);
        });
    } else {
      api('project', { params: { project_id: panel.projectId } })
        .then((res) => {
          if (cancelled) return;
          const colors = res.colors || {};
          const colorKeys = Object.keys(colors);
          const defaultColor = colorKeys.includes('yellow') ? 'yellow' : colorKeys[0] || 'yellow';
          setCtx({
            project: res.project,
            columns: res.columns,
            swimlanes: res.swimlanes,
            categories: res.categories,
            users: res.users,
            colors,
            permissions: res.permissions || {},
            role: res.role,
          });
          setCreateForm({
            title: '',
            description: '',
            column_id: panel.columnId || res.columns[0]?.id || 0,
            swimlane_id: panel.swimlaneId || res.swimlanes[0]?.id || 0,
            owner_id: 0,
            category_id: 0,
            date_due: '',
            color_id: defaultColor,
            tags: [],
          });
          setLoading(false);
        })
        .catch((err) => {
          if (cancelled) return;
          setError(err.message || 'Projekt konnte nicht geladen werden.');
          setLoading(false);
        });
    }

    return () => {
      cancelled = true;
    };
  }, [panel]);

  // Body-Scroll sperren + Escape
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handler = (event) => {
      if (event.key !== 'Escape') return;
      if (confirmDelete) {
        setConfirmDelete(false);
        return;
      }
      onClose();
    };
    window.addEventListener('keydown', handler);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handler);
    };
  }, [onClose, confirmDelete]);

  useEffect(() => {
    if (!loading && isCreate) createTitleRef.current?.focus();
  }, [loading, isCreate]);

  // ── Aufgabe aktualisieren ────────────────────────────────────────────────
  const updateTask = async (serverPatch, localPatch = serverPatch) => {
    const before = taskRef.current;
    if (!before) return false;
    setTask((t) => (t ? { ...t, ...localPatch } : t));
    try {
      const res = await api('task.update', {
        method: 'POST',
        body: { task_id: before.id, ...serverPatch },
      });
      if (res.task && res.task.date_modification) {
        setTask((t) => (t ? { ...t, date_modification: res.task.date_modification } : t));
      }
      onChanged?.();
      return true;
    } catch (err) {
      setTask((t) => {
        if (!t) return t;
        const reverted = { ...t };
        Object.keys(localPatch).forEach((key) => {
          if (JSON.stringify(reverted[key]) === JSON.stringify(localPatch[key])) {
            reverted[key] = before[key];
          }
        });
        return reverted;
      });
      notify(err.message || 'Änderungen konnten nicht gespeichert werden.', 'error');
      return false;
    }
  };

  const commitTitle = async () => {
    const current = taskRef.current;
    if (!current) return;
    const clean = titleDraft.trim();
    if (!clean) {
      setTitleDraft(current.title);
      return;
    }
    if (clean === current.title) {
      setTitleDraft(clean);
      return;
    }
    const previousTitle = current.title;
    const ok = await updateTask({ title: clean }, { title: clean });
    if (!ok) setTitleDraft(previousTitle);
  };

  const commitDescription = async () => {
    const current = taskRef.current;
    if (!current) return;
    if (descriptionDraft === current.description) return;
    await updateTask({ description: descriptionDraft }, { description: descriptionDraft });
  };

  const handleStatusToggle = async () => {
    const current = taskRef.current;
    if (!current) return;
    const close = current.is_active === 1;
    try {
      const res = await api('task.status', {
        method: 'POST',
        body: { task_id: current.id, close },
      });
      setTask((t) => (t ? { ...t, is_active: res.is_active, date_modification: Math.floor(Date.now() / 1000) } : t));
      notify(close ? 'Aufgabe als erledigt markiert.' : 'Aufgabe wieder geöffnet.', 'success');
      onChanged?.();
    } catch (err) {
      notify(err.message || 'Status konnte nicht geändert werden.', 'error');
    }
  };

  const handleMove = async (columnId, swimlaneId) => {
    const current = taskRef.current;
    if (!current) return;
    if (columnId === current.column_id && swimlaneId === current.swimlane_id) return;
    const before = { column_id: current.column_id, swimlane_id: current.swimlane_id };
    setTask((t) => (t ? { ...t, column_id: columnId, swimlane_id: swimlaneId } : t));
    try {
      await api('task.move', {
        method: 'POST',
        body: {
          project_id: current.project_id,
          task_id: current.id,
          column_id: columnId,
          swimlane_id: swimlaneId,
          position: 0,
        },
      });
      notify('Aufgabe wurde verschoben.', 'success');
      onChanged?.();
    } catch (err) {
      setTask((t) => (t ? { ...t, ...before } : t));
      notify(err.message || 'Verschieben fehlgeschlagen.', 'error');
    }
  };

  const handleDueChange = (value) => {
    updateTask(
      { date_due: value },
      { date_due: value ? fromDateInput(value) : 0 }
    );
  };

  const deleteTask = async () => {
    const current = taskRef.current;
    if (!current || deleting) return;
    setDeleting(true);
    try {
      await api('task.delete', { method: 'POST', body: { task_id: current.id } });
      notify('Aufgabe wurde gelöscht.', 'success');
      onChanged?.();
      onClose();
    } catch (err) {
      setDeleting(false);
      setConfirmDelete(false);
      notify(err.message || 'Aufgabe konnte nicht gelöscht werden.', 'error');
    }
  };

  // ── Tags ──────────────────────────────────────────────────────────────────
  const persistTags = async (next, previous) => {
    const current = taskRef.current;
    if (!current) return;
    setTags(next);
    try {
      await api('task.update', {
        method: 'POST',
        body: { task_id: current.id, tags: next.map((t) => t.name) },
      });
      onChanged?.();
    } catch (err) {
      setTags(previous);
      notify(err.message || 'Tags konnten nicht gespeichert werden.', 'error');
    }
  };

  const addTags = (raw) => {
    const names = raw.split(',').map((s) => s.trim()).filter(Boolean);
    if (!names.length) return;
    const existing = new Set(tags.map((t) => t.name.toLowerCase()));
    const added = [];
    names.forEach((name) => {
      const key = name.toLowerCase();
      if (!existing.has(key)) {
        existing.add(key);
        added.push({ id: `new-${name}-${Date.now()}-${added.length}`, name: name.slice(0, 64), color_id: '' });
      }
    });
    if (!added.length) return;
    persistTags([...tags, ...added], tags);
  };

  const removeTag = (tag) => {
    persistTags(tags.filter((t) => t !== tag), tags);
  };

  // ── Teilaufgaben ─────────────────────────────────────────────────────────
  const addSubtask = async (event) => {
    event.preventDefault();
    const clean = newSubtask.trim();
    if (!clean || addingSubtask) return;
    setAddingSubtask(true);
    try {
      const res = await api('subtask.create', {
        method: 'POST',
        body: { task_id: panel.taskId, title: clean },
      });
      setSubtasks(res.subtasks || []);
      setNewSubtask('');
      onChanged?.();
    } catch (err) {
      notify(err.message || 'Teilaufgabe konnte nicht angelegt werden.', 'error');
    } finally {
      setAddingSubtask(false);
    }
  };

  const toggleSubtask = async (subtask) => {
    const done = subtask.status !== 2;
    const previous = subtasks;
    setSubtasks((list) => list.map((s) => (s.id === subtask.id ? { ...s, status: done ? 2 : 0 } : s)));
    try {
      const res = await api('subtask.toggle', {
        method: 'POST',
        body: { subtask_id: subtask.id, done },
      });
      setSubtasks(res.subtasks || []);
      onChanged?.();
    } catch (err) {
      setSubtasks(previous);
      notify(err.message || 'Teilaufgabe konnte nicht aktualisiert werden.', 'error');
    }
  };

  const removeSubtask = async (id) => {
    const previous = subtasks;
    setSubtasks((list) => list.filter((s) => s.id !== id));
    try {
      const res = await api('subtask.delete', { method: 'POST', body: { subtask_id: id } });
      setSubtasks(res.subtasks || []);
      onChanged?.();
    } catch (err) {
      setSubtasks(previous);
      notify(err.message || 'Teilaufgabe konnte nicht gelöscht werden.', 'error');
    }
  };

  // ── Kommentare ───────────────────────────────────────────────────────────
  const submitComment = async () => {
    const content = commentText.trim();
    if (!content || sendingComment) return;
    setSendingComment(true);
    try {
      const res = await api('comment.create', {
        method: 'POST',
        body: { task_id: panel.taskId, content },
      });
      setComments(res.comments || []);
      setCommentText('');
      setTask((t) => (t ? { ...t, nb_comments: (res.comments || []).length } : t));
      onChanged?.();
      window.setTimeout(() => {
        commentsEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 60);
    } catch (err) {
      notify(err.message || 'Kommentar konnte nicht gespeichert werden.', 'error');
    } finally {
      setSendingComment(false);
    }
  };

  const removeComment = async (id) => {
    const previous = comments;
    setComments((list) => list.filter((c) => c.id !== id));
    try {
      const res = await api('comment.delete', { method: 'POST', body: { comment_id: id } });
      setComments(res.comments || []);
      setTask((t) => (t ? { ...t, nb_comments: (res.comments || []).length } : t));
      onChanged?.();
    } catch (err) {
      setComments(previous);
      notify(err.message || 'Kommentar konnte nicht gelöscht werden.', 'error');
    }
  };

  // ── Neue Aufgabe ─────────────────────────────────────────────────────────
  const createTagsAdd = (raw) => {
    const names = raw.split(',').map((s) => s.trim()).filter(Boolean);
    if (!names.length || !createForm) return;
    const next = [...createForm.tags];
    names.forEach((name) => {
      if (!next.some((t) => t.toLowerCase() === name.toLowerCase())) next.push(name.slice(0, 64));
    });
    setCreateForm((f) => ({ ...f, tags: next }));
  };

  const submitCreate = async (event) => {
    event?.preventDefault?.();
    if (!createForm || busyCreate) return;
    const clean = createForm.title.trim();
    if (!clean) {
      setCreateError('Bitte einen Titel eingeben.');
      createTitleRef.current?.focus();
      return;
    }
    setBusyCreate(true);
    setCreateError('');
    try {
      await api('task.create', {
        method: 'POST',
        body: {
          project_id: panel.projectId,
          column_id: createForm.column_id,
          swimlane_id: createForm.swimlane_id,
          title: clean,
          description: createForm.description,
          owner_id: createForm.owner_id,
          category_id: createForm.category_id,
          date_due: createForm.date_due,
          color_id: createForm.color_id,
          tags: createForm.tags,
        },
      });
      notify('Aufgabe wurde erstellt.', 'success');
      onChanged?.();
      onClose();
    } catch (err) {
      setCreateError(err.message || 'Aufgabe konnte nicht erstellt werden.');
      setBusyCreate(false);
    }
  };

  const subtaskStats = useMemo(() => {
    const done = subtasks.filter((s) => s.status === 2).length;
    return { total: subtasks.length, done, pct: subtasks.length ? Math.round((done / subtasks.length) * 100) : 0 };
  }, [subtasks]);

  const colorKeys = useMemo(() => {
    const keys = Object.keys(ctx?.colors || {});
    if (keys.length) return keys;
    return TASK_COLOR_IDS;
  }, [ctx]);

  const colorLabel = (key) => colorMeta(key).label;

  // ── Render-Helfer ────────────────────────────────────────────────────────
  const renderShell = (content, opts = {}) => (
    <div className="drawer-root">
      <div className="drawer-backdrop" onClick={onClose} />
      <aside
        className={cx('drawer', opts.wide && 'wide')}
        role="dialog"
        aria-modal="true"
        aria-label={isCreate ? 'Neue Aufgabe erstellen' : 'Aufgabe bearbeiten'}
      >
        {content}
      </aside>
      {confirmDelete && task && (
        <div className="confirm-root">
          <div className="modal-backdrop" onClick={() => setConfirmDelete(false)} />
          <div className="confirm-card" role="alertdialog" aria-modal="true" aria-labelledby="confirm-delete-title">
            <div className="confirm-icon"><Trash2 size={20} /></div>
            <h3 id="confirm-delete-title">Aufgabe löschen?</h3>
            <p>
              „{task.title}“ wird endgültig gelöscht – inklusive Beschreibung, Kommentaren und Teilaufgaben.
              Das kann nicht rückgängig gemacht werden.
            </p>
            <div className="confirm-actions">
              <button type="button" className="btn ghost" onClick={() => setConfirmDelete(false)} disabled={deleting}>
                Abbrechen
              </button>
              <button type="button" className="btn danger" onClick={deleteTask} disabled={deleting}>
                {deleting ? 'Lösche…' : 'Endgültig löschen'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  if (loading) {
    return renderShell(
      <>
        <header className="drawer-head">
          <div className="drawer-head-left">
            <span className="drawer-kicker">{isCreate ? 'Neue Aufgabe' : 'Aufgabe'}</span>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Schließen">
            <X size={20} />
          </button>
        </header>
        <div className="drawer-loading">
          <div className="spinner" />
          <span>Wird geladen…</span>
        </div>
      </>,
      { wide: isCreate }
    );
  }

  if (error) {
    return renderShell(
      <>
        <header className="drawer-head">
          <div className="drawer-head-left">
            <span className="drawer-kicker">Fehler</span>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Schließen">
            <X size={20} />
          </button>
        </header>
        <div className="drawer-error">
          <p>{error}</p>
          <button type="button" className="btn primary" onClick={onClose}>Schließen</button>
        </div>
      </>,
      { wide: isCreate }
    );
  }

  if (!ctx) return null;

  // ── Neue Aufgabe: Formular ───────────────────────────────────────────────
  if (isCreate && createForm) {
    return renderShell(
      <form className="drawer-form" onSubmit={submitCreate}>
        <header className="drawer-head">
          <div className="drawer-head-left">
            <span className="drawer-kicker">Neues Board · {ctx.project.name}</span>
            <span className="drawer-title-static">Neue Aufgabe</span>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Schließen">
            <X size={20} />
          </button>
        </header>

        <div className="drawer-body">
          {createError && <div className="form-error" role="alert">{createError}</div>}

          <label className="field">
            <span className="field-label">Titel <em>*</em></span>
            <input
              ref={createTitleRef}
              type="text"
              className="drawer-title-input"
              value={createForm.title}
              onChange={(e) => setCreateForm((f) => ({ ...f, title: e.target.value }))}
              placeholder="Was ist zu tun?"
              maxLength={255}
              disabled={busyCreate}
            />
          </label>

          <label className="field">
            <span className="field-label">Beschreibung</span>
            <textarea
              value={createForm.description}
              onChange={(e) => setCreateForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="Details, Akzeptanzkriterien, Links … (Markdown wird unterstützt)"
              rows={4}
              disabled={busyCreate}
            />
          </label>

          <div className="prop-card">
            <div className="prop-grid">
              <label className="prop-field">
                <span>Spalte</span>
                <select
                  value={createForm.column_id}
                  onChange={(e) => setCreateForm((f) => ({ ...f, column_id: Number(e.target.value) }))}
                  disabled={busyCreate}
                >
                  {ctx.columns.map((c) => (
                    <option key={c.id} value={c.id}>{c.title}</option>
                  ))}
                </select>
              </label>

              {ctx.swimlanes.length > 1 && (
                <label className="prop-field">
                  <span>Swimlane</span>
                  <select
                    value={createForm.swimlane_id}
                    onChange={(e) => setCreateForm((f) => ({ ...f, swimlane_id: Number(e.target.value) }))}
                    disabled={busyCreate}
                  >
                    {ctx.swimlanes.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </label>
              )}

              <label className="prop-field">
                <span>Zuständig</span>
                <select
                  value={createForm.owner_id}
                  onChange={(e) => setCreateForm((f) => ({ ...f, owner_id: Number(e.target.value) }))}
                  disabled={busyCreate}
                >
                  <option value={0}>Nicht zugewiesen</option>
                  {ctx.users.map((u) => (
                    <option key={u.id} value={u.id}>{u.name}</option>
                  ))}
                </select>
              </label>

              <label className="prop-field">
                <span>Fällig am</span>
                <input
                  type="date"
                  value={createForm.date_due}
                  onChange={(e) => setCreateForm((f) => ({ ...f, date_due: e.target.value }))}
                  disabled={busyCreate}
                />
              </label>

              {ctx.categories.length > 0 && (
                <label className="prop-field">
                  <span>Kategorie</span>
                  <select
                    value={createForm.category_id}
                    onChange={(e) => setCreateForm((f) => ({ ...f, category_id: Number(e.target.value) }))}
                    disabled={busyCreate}
                  >
                    <option value={0}>Keine Kategorie</option>
                    {ctx.categories.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </label>
              )}
            </div>

            <div className="prop-color-row">
              <span className="prop-label">Farbe</span>
              <div className="color-swatches">
                {colorKeys.map((key) => (
                  <button
                    key={key}
                    type="button"
                    className={cx('color-swatch', createForm.color_id === key && 'selected')}
                    style={{ background: colorMeta(key).hex }}
                    onClick={() => setCreateForm((f) => ({ ...f, color_id: key }))}
                    title={colorLabel(key)}
                    aria-label={`Farbe ${colorLabel(key)}`}
                    aria-pressed={createForm.color_id === key}
                  >
                    {createForm.color_id === key && <Check size={12} />}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="drawer-section">
            <div className="section-head">
              <h3>Tags</h3>
            </div>
            <div className="tags-field">
              {createForm.tags.map((name) => (
                <span key={name} className="tag editable">
                  {name}
                  <button
                    type="button"
                    onClick={() => setCreateForm((f) => ({ ...f, tags: f.tags.filter((t) => t !== name) }))}
                    aria-label={`Tag ${name} entfernen`}
                  >
                    <X size={12} />
                  </button>
                </span>
              ))}
              <input
                type="text"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ',') {
                    e.preventDefault();
                    createTagsAdd(tagInput);
                    setTagInput('');
                  } else if (e.key === 'Backspace' && !tagInput && createForm.tags.length) {
                    setCreateForm((f) => ({ ...f, tags: f.tags.slice(0, -1) }));
                  }
                }}
                onBlur={() => {
                  if (tagInput.trim()) {
                    createTagsAdd(tagInput);
                    setTagInput('');
                  }
                }}
                placeholder={createForm.tags.length ? 'Weiterer Tag…' : 'Tag hinzufügen und Enter drücken'}
                disabled={busyCreate}
              />
            </div>
          </div>
        </div>

        <footer className="drawer-foot">
          <button type="button" className="btn ghost" onClick={onClose} disabled={busyCreate}>
            Abbrechen
          </button>
          <button type="submit" className="btn primary" disabled={busyCreate || !createForm.title.trim()}>
            {busyCreate ? 'Erstelle Aufgabe…' : 'Aufgabe erstellen'}
          </button>
        </footer>
      </form>,
      { wide: true }
    );
  }

  if (!task) return null;

  const perms = ctx.permissions || {};
  const canUpdate = perms.canUpdateTask !== false;
  const canAssign = perms.canChangeAssignee !== false;
  const canStatus = perms.canChangeStatus !== false;
  const ownerInList = ctx.users.some((u) => u.id === task.owner_id);
  const categoryInList = ctx.categories.some((c) => c.id === task.category_id);
  const classicBoardUrl = `${boot.classicUrl}?controller=BoardViewController&action=show&project_id=${task.project_id}`;

  return renderShell(
    <>
      <header className="drawer-head">
        <div className="drawer-head-left">
          <span className="drawer-kicker">
            {ctx.project.name}
            {task.reference ? ` · ${task.reference}` : ''}
            {` · #${task.id}`}
          </span>
          <span className={cx('status-pill', task.is_active ? 'open' : 'closed')}>
            {task.is_active ? 'Offen' : 'Erledigt'}
          </span>
        </div>
        <div className="drawer-head-actions">
          {perms.canRemoveTask && (
            <button
              type="button"
              className="icon-btn danger-hover"
              onClick={() => setConfirmDelete(true)}
              title="Aufgabe löschen"
              aria-label="Aufgabe löschen"
            >
              <Trash2 size={18} />
            </button>
          )}
          <button type="button" className="icon-btn" onClick={onClose} title="Schließen (Esc)" aria-label="Schließen">
            <X size={20} />
          </button>
        </div>
      </header>

      <div className="drawer-body">
        <input
          type="text"
          className="drawer-title-input"
          value={titleDraft}
          onChange={(e) => setTitleDraft(e.target.value)}
          onBlur={commitTitle}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              e.currentTarget.blur();
            }
          }}
          placeholder="Titel der Aufgabe"
          maxLength={255}
          disabled={!canUpdate}
          aria-label="Titel der Aufgabe"
        />

        <div className="drawer-section">
          <div className="section-head">
            <h3>Beschreibung</h3>
            <div className="mini-tabs" role="tablist">
              <button
                type="button"
                className={cx(descTab === 'edit' && 'active')}
                onClick={() => setDescTab('edit')}
              >
                Bearbeiten
              </button>
              <button
                type="button"
                className={cx(descTab === 'preview' && 'active')}
                onClick={async () => {
                  await commitDescription();
                  setDescTab('preview');
                }}
              >
                Vorschau
              </button>
            </div>
          </div>

          {descTab === 'edit' ? (
            <>
              <textarea
                className="desc-editor"
                value={descriptionDraft}
                onChange={(e) => setDescriptionDraft(e.target.value)}
                onBlur={commitDescription}
                placeholder="Beschreibe die Aufgabe … Markdown wird unterstützt (Listen, **fett**, `Code`, Links)."
                rows={5}
                disabled={!canUpdate}
              />
              <div className="field-hint">Markdown möglich · speichert automatisch beim Verlassen des Feldes</div>
            </>
          ) : (
            <div className="desc-preview">
              {descriptionDraft.trim() ? (
                <div
                  className="markdown-body"
                  dangerouslySetInnerHTML={{ __html: renderMarkdown(descriptionDraft) }}
                />
              ) : (
                <p className="muted-note">Keine Beschreibung vorhanden.</p>
              )}
            </div>
          )}
        </div>

        <div className="prop-card">
          <div className="prop-grid">
            <label className="prop-field">
              <span>Zuständig</span>
              <select
                value={task.owner_id || 0}
                onChange={(e) => {
                  const ownerId = Number(e.target.value);
                  const owner = ctx.users.find((u) => u.id === ownerId);
                  updateTask(
                    { owner_id: ownerId },
                    { owner_id: ownerId, owner_name: owner ? owner.name : '' }
                  );
                }}
                disabled={!canAssign || !canUpdate}
              >
                <option value={0}>Nicht zugewiesen</option>
                {ctx.users.map((u) => (
                  <option key={u.id} value={u.id}>{u.name}</option>
                ))}
                {task.owner_id > 0 && !ownerInList && (
                  <option value={task.owner_id}>{task.owner_name || `Benutzer #${task.owner_id}`}</option>
                )}
              </select>
            </label>

            <label className="prop-field">
              <span>Fällig am</span>
              <input
                type="date"
                value={toDateInput(task.date_due)}
                onChange={(e) => handleDueChange(e.target.value)}
                disabled={!canUpdate}
              />
            </label>

            <label className="prop-field">
              <span>Spalte</span>
              <select
                value={task.column_id}
                onChange={(e) => handleMove(Number(e.target.value), task.swimlane_id)}
                disabled={!canUpdate}
              >
                {ctx.columns.map((c) => (
                  <option key={c.id} value={c.id}>{c.title}</option>
                ))}
              </select>
            </label>

            {ctx.swimlanes.length > 1 && (
              <label className="prop-field">
                <span>Swimlane</span>
                <select
                  value={task.swimlane_id}
                  onChange={(e) => handleMove(task.column_id, Number(e.target.value))}
                  disabled={!canUpdate}
                >
                  {ctx.swimlanes.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </label>
            )}

            {ctx.categories.length > 0 && (
              <label className="prop-field">
                <span>Kategorie</span>
                <select
                  value={task.category_id || 0}
                  onChange={(e) => {
                    const categoryId = Number(e.target.value);
                    const category = ctx.categories.find((c) => c.id === categoryId);
                    updateTask(
                      { category_id: categoryId },
                      {
                        category_id: categoryId,
                        category_name: category ? category.name : '',
                        category_color_id: category ? category.color_id : '',
                      }
                    );
                  }}
                  disabled={!canUpdate}
                >
                  <option value={0}>Keine Kategorie</option>
                  {ctx.categories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                  {task.category_id > 0 && !categoryInList && (
                    <option value={task.category_id}>{task.category_name || `Kategorie #${task.category_id}`}</option>
                  )}
                </select>
              </label>
            )}

            <div className="prop-field">
              <span>Status</span>
              <button
                type="button"
                className={cx('status-toggle', task.is_active ? 'open' : 'closed')}
                onClick={handleStatusToggle}
                disabled={!canStatus}
              >
                {task.is_active ? (
                  <>
                    <CheckCircle2 size={16} />
                    Als erledigt markieren
                  </>
                ) : (
                  <>
                    <RotateCcw size={15} />
                    Wieder öffnen
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="prop-color-row">
            <span className="prop-label">Farbe</span>
            <div className="color-swatches">
              {colorKeys.map((key) => (
                <button
                  key={key}
                  type="button"
                  className={cx('color-swatch', task.color_id === key && 'selected')}
                  style={{ background: colorMeta(key).hex }}
                  onClick={() => updateTask({ color_id: key }, { color_id: key })}
                  title={colorLabel(key)}
                  aria-label={`Farbe ${colorLabel(key)}`}
                  aria-pressed={task.color_id === key}
                  disabled={!canUpdate}
                >
                  {task.color_id === key && <Check size={12} />}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="drawer-section">
          <div className="section-head">
            <h3>Tags</h3>
          </div>
          <div className="tags-field">
            {tags.map((tag) => (
              <span
                key={tag.id || tag.name}
                className="tag editable"
                style={tag.color_id ? {
                  background: colorMeta(tag.color_id).soft,
                  color: colorMeta(tag.color_id).ink,
                } : undefined}
              >
                {tag.name}
                {canUpdate && (
                  <button type="button" onClick={() => removeTag(tag)} aria-label={`Tag ${tag.name} entfernen`}>
                    <X size={12} />
                  </button>
                )}
              </span>
            ))}
            {canUpdate && (
              <input
                type="text"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ',') {
                    e.preventDefault();
                    addTags(tagInput);
                    setTagInput('');
                  } else if (e.key === 'Backspace' && !tagInput && tags.length) {
                    removeTag(tags[tags.length - 1]);
                  }
                }}
                onBlur={() => {
                  if (tagInput.trim()) {
                    addTags(tagInput);
                    setTagInput('');
                  }
                }}
                placeholder={tags.length ? 'Weiterer Tag…' : 'Tag hinzufügen und Enter drücken'}
              />
            )}
            {!canUpdate && tags.length === 0 && <span className="muted-note">Keine Tags</span>}
          </div>
        </div>

        <div className="drawer-section">
          <div className="section-head">
            <h3><ListChecks size={16} /> Teilaufgaben</h3>
            {subtaskStats.total > 0 && (
              <span className="section-count">{subtaskStats.done} von {subtaskStats.total} erledigt</span>
            )}
          </div>

          {subtaskStats.total > 0 && (
            <div className="subtask-progress" aria-hidden="true">
              <span style={{ width: `${subtaskStats.pct}%` }} />
            </div>
          )}

          {subtasks.length > 0 && (
            <ul className="subtask-list">
              {subtasks.map((subtask) => {
                const done = subtask.status === 2;
                return (
                  <li key={subtask.id} className={cx('subtask-row', done && 'done')}>
                    <button
                      type="button"
                      className={cx('subtask-check', done && 'checked')}
                      onClick={() => toggleSubtask(subtask)}
                      role="checkbox"
                      aria-checked={done}
                      aria-label={`Teilaufgabe ${subtask.title} ${done ? 'als offen markieren' : 'als erledigt markieren'}`}
                      disabled={!canUpdate}
                    >
                      {done && <Check size={13} />}
                    </button>
                    <span className="subtask-title">{subtask.title}</span>
                    {canUpdate && (
                      <button
                        type="button"
                        className="subtask-del"
                        onClick={() => removeSubtask(subtask.id)}
                        aria-label={`Teilaufgabe ${subtask.title} löschen`}
                        title="Löschen"
                      >
                        <X size={14} />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {canUpdate && (
            <form className="subtask-add" onSubmit={addSubtask}>
              <input
                type="text"
                value={newSubtask}
                onChange={(e) => setNewSubtask(e.target.value)}
                placeholder="Teilaufgabe hinzufügen…"
                maxLength={200}
                disabled={addingSubtask}
              />
              <button type="submit" className="btn ghost sm" disabled={!newSubtask.trim() || addingSubtask}>
                <Plus size={15} />
                Hinzufügen
              </button>
            </form>
          )}
        </div>

        <div className="drawer-section">
          <div className="section-head">
            <h3><MessageSquare size={16} /> Kommentare</h3>
            <span className="section-count">{comments.length}</span>
          </div>

          {comments.length === 0 ? (
            <p className="muted-note">Noch keine Kommentare. Starte die Diskussion.</p>
          ) : (
            <div className="comment-list">
              {comments.map((comment) => {
                const canDelete = comment.user_id === currentUser.id || currentUser.isAdmin;
                return (
                  <article key={comment.id} className="comment-card">
                    <div className="comment-head">
                      <Avatar name={comment.name || comment.username} size={28} />
                      <div className="comment-meta">
                        <strong>{comment.name || comment.username}</strong>
                        <span>{formatRelative(comment.date_creation)}</span>
                      </div>
                      {canDelete && (
                        <button
                          type="button"
                          className="icon-btn subtle sm"
                          onClick={() => removeComment(comment.id)}
                          title="Kommentar löschen"
                          aria-label="Kommentar löschen"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                    <div
                      className="markdown-body comment-body"
                      dangerouslySetInnerHTML={{ __html: renderMarkdown(comment.comment) }}
                    />
                  </article>
                );
              })}
              <div ref={commentsEndRef} />
            </div>
          )}

          <div className="comment-composer">
            <textarea
              rows={3}
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault();
                  submitComment();
                }
              }}
              placeholder="Kommentar schreiben … (Markdown möglich, Strg+Enter sendet)"
              disabled={sendingComment}
            />
            <div className="composer-actions">
              <span className="hint">Markdown unterstützt</span>
              <button
                type="button"
                className="btn primary sm"
                onClick={submitComment}
                disabled={!commentText.trim() || sendingComment}
              >
                {sendingComment ? 'Sende…' : 'Kommentieren'}
              </button>
            </div>
          </div>
        </div>
      </div>

      <footer className="drawer-foot meta-foot">
        <div className="meta-line">
          Erstellt {formatDate(task.date_creation)}
          {task.creator_username ? ` von ${task.creator_username}` : ''} · Geändert {formatRelative(task.date_modification)}
        </div>
        <a className="classic-link" href={classicBoardUrl} target="_blank" rel="noopener noreferrer">
          Klassische Ansicht
          <ExternalLink size={13} />
        </a>
      </footer>
    </>,
    { wide: true }
  );
}
