import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import {
  AlarmClock,
  AlertTriangle,
  ArrowLeft,
  Check,
  CircleDot,
  Columns3,
  List,
  ListChecks,
  MessageSquare,
  MoreHorizontal,
  Plus,
  SearchX,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { api } from '../api.js';
import {
  colorMeta,
  cx,
  dueMeta,
  projectInitials,
  projectPalette,
  formatRelative,
} from '../utils.js';
import { plainText } from '../markdown.js';
import Avatar from './Avatar.jsx';
import DueChip from './DueChip.jsx';

const COLUMN_COLORS = ['#f59e0b', '#3b82f6', '#8b5cf6', '#10b981', '#ec4899', '#06b6d4', '#f97316', '#84cc16'];

const FILTERS = [
  { id: 'all', label: 'Alle', icon: CircleDot },
  { id: 'mine', label: 'Meine', icon: User },
  { id: 'overdue', label: 'Überfällig', icon: AlarmClock },
];

function columnColor(index) {
  return COLUMN_COLORS[index % COLUMN_COLORS.length];
}

function sortTasks(list) {
  return [...list].sort((a, b) => (a.position - b.position) || (a.id - b.id));
}

export default function BoardView({
  projectId,
  refreshKey,
  search,
  currentUserId,
  openTask,
  createTask,
  onProjectLoaded,
  onChanged,
  notify,
}) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadTick, setReloadTick] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState('all');
  const [viewMode, setViewMode] = useState(() => {
    try {
      return window.localStorage.getItem('kb.view') || 'board';
    } catch {
      return 'board';
    }
  });
  const [dragState, setDragState] = useState(null);
  const [dropHint, setDropHint] = useState(null);
  const [quickAdd, setQuickAdd] = useState(null);
  const [menuColId, setMenuColId] = useState(null);
  const dataRef = useRef(null);
  dataRef.current = data;

  useEffect(() => {
    setData(null);
    setLoading(true);
    setError('');
    setFilter('all');
    setQuickAdd(null);
    setMenuColId(null);
    setDragState(null);
    setDropHint(null);
  }, [projectId]);

  useEffect(() => {
    let cancelled = false;
    if (!dataRef.current || dataRef.current.project?.id !== Number(projectId)) {
      setLoading(true);
    }
    setRefreshing(true);
    api('project', { params: { project_id: projectId } })
      .then((res) => {
        if (cancelled) return;
        setData(res);
        setError('');
        setLoading(false);
        setRefreshing(false);
        onProjectLoaded?.(res.project, res.permissions);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err.message || 'Projekt konnte nicht geladen werden.');
        setLoading(false);
        setRefreshing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, refreshKey, reloadTick]);

  const reload = useCallback(() => setReloadTick((n) => n + 1), []);

  const changeView = (mode) => {
    setViewMode(mode);
    try {
      window.localStorage.setItem('kb.view', mode);
    } catch {
      // ignore
    }
  };

  if (loading && !data) {
    return <BoardSkeleton />;
  }

  if (error && !data) {
    return (
      <div className="page board-page">
        <div className="panel error-state">
          <AlertTriangle size={30} />
          <h2>Projekt konnte nicht geladen werden</h2>
          <p>{error}</p>
          <button type="button" className="btn primary" onClick={() => { window.location.hash = '#/'; }}>
            <ArrowLeft size={17} />
            Zur Übersicht
          </button>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const { project, columns, tasks, categories, users, permissions } = data;
  const swimlanes = data.swimlanes && data.swimlanes.length
    ? data.swimlanes
    : [{ id: tasks[0]?.swimlane_id || 0, name: 'Standard', description: '', position: 0 }];
  const lanes = swimlanes;
  const multi = lanes.length > 1;
  const pal = projectPalette(project);
  const canManage = Boolean(permissions?.canManageColumns);
  const canCreateTask = Boolean(permissions?.canCreateTask);

  const query = search.trim().toLowerCase();
  const taskMatches = (task) => {
    if (filter === 'mine' && task.owner_id !== currentUserId) return false;
    if (filter === 'overdue') {
      const meta = dueMeta(task.date_due);
      if (!meta || meta.tone !== 'overdue') return false;
    }
    if (query) {
      const haystack = [
        task.title,
        task.reference,
        task.category_name,
        task.owner_name,
        ...(task.tags || []).map((t) => t.name),
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  };

  const dragEnabled = !query && filter === 'all';
  const visibleTasks = tasks.filter(taskMatches);
  const byCell = {};
  visibleTasks.forEach((task) => {
    const key = `${task.swimlane_id}:${task.column_id}`;
    if (!byCell[key]) byCell[key] = [];
    byCell[key].push(task);
  });
  Object.keys(byCell).forEach((key) => {
    byCell[key] = sortTasks(byCell[key]);
  });

  const columnCounts = {};
  columns.forEach((col) => {
    columnCounts[col.id] = tasks.filter((t) => t.column_id === col.id).length;
  });

  // ── Drag & Drop ────────────────────────────────────────────────────────
  const handleDragStart = (event, task, index) => {
    if (!dragEnabled) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.effectAllowed = 'move';
    try {
      event.dataTransfer.setData('text/plain', String(task.id));
    } catch {
      // ignore
    }
    setDragState({
      taskId: task.id,
      fromColumnId: task.column_id,
      fromSwimlaneId: task.swimlane_id,
      fromIndex: index,
    });
  };

  const handleDragEnd = () => {
    setDragState(null);
    setDropHint(null);
  };

  const handleColumnDragOver = (event, columnId, laneId) => {
    if (!dragState) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const body = event.currentTarget;
    const cards = Array.from(body.querySelectorAll(':scope > .task-card'));
    let index = cards.length;
    for (let i = 0; i < cards.length; i += 1) {
      const rect = cards[i].getBoundingClientRect();
      if (event.clientY < rect.top + rect.height / 2) {
        index = i;
        break;
      }
    }
    setDropHint((prev) => {
      if (prev && prev.columnId === columnId && prev.swimlaneId === laneId && prev.index === index) return prev;
      return { columnId, swimlaneId: laneId, index };
    });
  };

  const moveTaskOptimistic = (taskId, toCol, toLane, insertIndex) => {
    const current = dataRef.current;
    if (!current) return;
    const task = current.tasks.find((t) => t.id === taskId);
    if (!task) return;
    const fromCol = task.column_id;
    const fromLane = task.swimlane_id;
    const sameCell = fromCol === toCol && fromLane === toLane;

    const targetList = sortTasks(
      current.tasks.filter((t) => t.column_id === toCol && t.swimlane_id === toLane && t.id !== taskId)
    );
    const idx = Math.max(0, Math.min(insertIndex, targetList.length));
    targetList.splice(idx, 0, { ...task, column_id: toCol, swimlane_id: toLane });

    const targetPos = new Map(targetList.map((t, i) => [t.id, i + 1]));
    const sourceList = sameCell
      ? []
      : sortTasks(current.tasks.filter((t) => t.column_id === fromCol && t.swimlane_id === fromLane && t.id !== taskId));
    const sourcePos = new Map(sourceList.map((t, i) => [t.id, i + 1]));

    setData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        tasks: prev.tasks.map((t) => {
          if (targetPos.has(t.id)) {
            return { ...t, column_id: toCol, swimlane_id: toLane, position: targetPos.get(t.id) };
          }
          if (sourcePos.has(t.id)) {
            return { ...t, position: sourcePos.get(t.id) };
          }
          return t;
        }),
      };
    });

    api('task.move', {
      method: 'POST',
      body: {
        project_id: projectId,
        task_id: taskId,
        column_id: toCol,
        swimlane_id: toLane,
        position: idx + 1,
      },
    })
      .then(() => {
        onChanged?.();
      })
      .catch((err) => {
        notify(err.message || 'Verschieben fehlgeschlagen.', 'error');
        reload();
      });
  };

  const handleDrop = (event, columnId, laneId) => {
    event.preventDefault();
    const drag = dragState;
    const hint = dropHint;
    setDragState(null);
    setDropHint(null);
    if (!drag) return;

    let targetIndex = null;
    if (hint && hint.columnId === columnId && hint.swimlaneId === laneId) {
      targetIndex = hint.index;
    }
    if (targetIndex === null) {
      targetIndex = (byCell[`${laneId}:${columnId}`] || []).length;
    }

    const sameCell = drag.fromColumnId === columnId && drag.fromSwimlaneId === laneId;
    let insertIndex = targetIndex;
    if (sameCell && insertIndex > drag.fromIndex) insertIndex -= 1;
    if (sameCell && insertIndex === drag.fromIndex) return;
    moveTaskOptimistic(drag.taskId, columnId, laneId, insertIndex);
  };

  // ── Spalten-Aktionen ───────────────────────────────────────────────────
  const submitQuickAdd = async (columnId, laneId, title) => {
    await api('task.create', {
      method: 'POST',
      body: { project_id: projectId, column_id: columnId, swimlane_id: laneId, title },
    });
    onChanged?.();
  };

  const updateColumn = async (columnId, title, taskLimit) => {
    await api('column.update', {
      method: 'POST',
      body: { column_id: columnId, title, task_limit: taskLimit },
    });
    notify('Spalte wurde aktualisiert.', 'success');
    reload();
  };

  const deleteColumn = async (columnId) => {
    await api('column.delete', { method: 'POST', body: { column_id: columnId } });
    notify('Spalte wurde gelöscht.', 'success');
    reload();
  };

  const addColumn = async (title) => {
    await api('column.create', { method: 'POST', body: { project_id: projectId, title } });
    notify(`Spalte „${title}“ wurde angelegt.`, 'success');
    reload();
  };

  const gridStyle = {
    gridTemplateColumns: `repeat(${Math.max(columns.length, 1)}, minmax(220px, 1fr))`,
  };

  const openCreateModal = (columnId, swimlaneId) => {
    createTask({
      projectId: project.id,
      columnId: columnId || columns[0]?.id,
      swimlaneId: swimlaneId || lanes[0]?.id,
    });
  };

  return (
    <div className="page board-page">
      <div className="project-header">
        <div className="project-header-top">
          <div className="project-header-main">
            <span
              className="project-icon xl"
              style={{ background: `linear-gradient(135deg, ${pal.from}, ${pal.to})`, color: pal.ink }}
            >
              {projectInitials(project)}
            </span>
            <div className="project-heading">
              <div className="project-kicker">
                Projekt{project.identifier ? ` · ${project.identifier}` : ''}{project.is_private ? ' · Privat' : ''}
              </div>
              <h1>{project.name}</h1>
            </div>
          </div>
          <div className="project-header-actions">
            {canCreateTask && (
              <button type="button" className="btn primary" onClick={() => openCreateModal()}>
                <Plus size={17} />
                Neue Aufgabe
              </button>
            )}
          </div>
        </div>

        {project.description && <p className="project-description">{project.description}</p>}

        <div className="board-toolbar">
          <div className="filter-group">
            {FILTERS.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                className={cx('filter-chip', filter === id && 'active')}
                onClick={() => setFilter(id)}
              >
                <Icon size={14} />
                {label}
              </button>
            ))}
            {query && (
              <span className="search-note">
                Suche: „{search}“
                <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('kb:clear-search'))} aria-label="Suche leeren">
                  <X size={13} />
                </button>
              </span>
            )}
          </div>

          <div className="board-toolbar-right">
            {users.length > 0 && (
              <div className="member-stack" title={users.map((u) => u.name).join(', ')}>
                {users.slice(0, 4).map((u) => (
                  <Avatar key={u.id} name={u.name} size={28} className="stacked" />
                ))}
                {users.length > 4 && <span className="member-more">+{users.length - 4}</span>}
              </div>
            )}
            <div className="segmented" role="group" aria-label="Ansicht">
              <button
                type="button"
                className={cx(viewMode === 'board' && 'active')}
                onClick={() => changeView('board')}
              >
                <Columns3 size={15} />
                Board
              </button>
              <button
                type="button"
                className={cx(viewMode === 'list' && 'active')}
                onClick={() => changeView('list')}
              >
                <List size={15} />
                Liste
              </button>
            </div>
          </div>
        </div>
      </div>

      {columns.length === 0 ? (
        <div className="panel empty-state">
          <ColumnPlaceholder />
          <h2>Noch keine Spalten</h2>
          <p>Füge deinem Board eine erste Spalte hinzu, um Aufgaben anzulegen.</p>
          {canManage && <AddColumnCard style={{}} onAdd={addColumn} standalone />}
        </div>
      ) : viewMode === 'list' ? (
        <ListView
          columns={columns}
          lanes={lanes}
          multi={multi}
          byCell={byCell}
          visibleCount={visibleTasks.length}
          search={search}
          filter={filter}
          openTask={openTask}
        />
      ) : (
        <>
          <div className="board-scroll">
            <div className={cx('board-grid', multi && 'multi')} style={gridStyle}>
              {columns.map((column, index) => (
                <ColumnHead
                  key={`head-${column.id}`}
                  column={column}
                  index={index}
                  count={columnCounts[column.id] || 0}
                  canManage={canManage}
                  menuOpen={menuColId === column.id}
                  onMenuOpen={() => setMenuColId((v) => (v === column.id ? null : column.id))}
                  onMenuClose={() => setMenuColId(null)}
                  onUpdate={updateColumn}
                  onDelete={deleteColumn}
                  style={{ gridColumn: index + 1, gridRow: 1 }}
                  multi={multi}
                />
              ))}

              {!multi ? (
                columns.map((column, index) => (
                  <ColumnBody
                    key={`cell-${column.id}`}
                    column={column}
                    columnIndex={index}
                    lane={lanes[0]}
                    tasks={byCell[`${lanes[0].id}:${column.id}`] || []}
                    multi={false}
                    style={{ gridColumn: index + 1, gridRow: 2 }}
                    canCreateTask={canCreateTask}
                    dragEnabled={dragEnabled}
                    dragState={dragState}
                    dropHint={dropHint}
                    quickAdd={quickAdd}
                    hasFilter={Boolean(query) || filter !== 'all'}
                    onDragStart={handleDragStart}
                    onDragEnd={handleDragEnd}
                    onColumnDragOver={handleColumnDragOver}
                    onDrop={handleDrop}
                    onCardClick={openTask}
                    onOpenQuickAdd={(columnId, laneId) => setQuickAdd({ columnId, swimlaneId: laneId })}
                    onCloseQuickAdd={() => setQuickAdd(null)}
                    onQuickAdd={submitQuickAdd}
                  />
                ))
              ) : (
                lanes.map((lane, laneIndex) => (
                  <Fragment key={`lane-${lane.id}`}>
                    <div
                      className={cx('lane-head', laneIndex === 0 && 'first')}
                      style={{ gridColumn: '1 / -1', gridRow: 2 + laneIndex * 2 }}
                    >
                      <span className="lane-dot" style={{ background: columnColor(laneIndex) }} />
                      <span className="lane-name">{lane.name}</span>
                      <span className="lane-count">
                        {tasks.filter((t) => t.swimlane_id === lane.id).length} Aufgaben
                      </span>
                    </div>
                    {columns.map((column, index) => (
                      <ColumnBody
                        key={`cell-${lane.id}-${column.id}`}
                        column={column}
                        columnIndex={index}
                        lane={lane}
                        tasks={byCell[`${lane.id}:${column.id}`] || []}
                        multi
                        style={{ gridColumn: index + 1, gridRow: 3 + laneIndex * 2 }}
                        canCreateTask={canCreateTask}
                        dragEnabled={dragEnabled}
                        dragState={dragState}
                        dropHint={dropHint}
                        quickAdd={quickAdd}
                        hasFilter={Boolean(query) || filter !== 'all'}
                        onDragStart={handleDragStart}
                        onDragEnd={handleDragEnd}
                        onColumnDragOver={handleColumnDragOver}
                        onDrop={handleDrop}
                        onCardClick={openTask}
                        onOpenQuickAdd={(columnId, laneId) => setQuickAdd({ columnId, swimlaneId: laneId })}
                        onCloseQuickAdd={() => setQuickAdd(null)}
                        onQuickAdd={submitQuickAdd}
                      />
                    ))}
                  </Fragment>
                ))
              )}
            </div>
          </div>
          {canManage && (
            <div className="add-col-below">
              <AddColumnCard onAdd={addColumn} />
            </div>
          )}
        </>
      )}

      {!multi && dragState && (
        <div className="drag-hint">
          <span>Aufgabe in eine Spalte ziehen, um sie zu verschieben</span>
        </div>
      )}
    </div>
  );
}

// ── Spaltenkopf ────────────────────────────────────────────────────────────
function ColumnHead({ column, index, count, canManage, menuOpen, onMenuOpen, onMenuClose, onUpdate, onDelete, style, multi }) {
  const overLimit = column.task_limit > 0 && count > column.task_limit;
  const [anchor, setAnchor] = useState(null);
  return (
    <div className={cx('col-head', multi && 'multi')} style={style}>
      <div className="col-head-row">
        <div className="col-title-wrap">
          <span className="col-dot" style={{ background: columnColor(index) }} />
          <h2 className="col-title" title={column.title}>{column.title}</h2>
          <span className={cx('col-count', overLimit && 'over')}>
            {count}{column.task_limit > 0 ? ` / ${column.task_limit}` : ''}
          </span>
        </div>
        {canManage && (
          <button
            type="button"
            className="icon-btn subtle sm"
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              setAnchor({ top: rect.bottom, right: Math.max(8, window.innerWidth - rect.right) });
              onMenuOpen();
            }}
            aria-label={`Spalte ${column.title} bearbeiten`}
            aria-expanded={menuOpen}
          >
            <MoreHorizontal size={17} />
          </button>
        )}
      </div>
      {overLimit && (
        <div className="wip-warning">
          <AlertTriangle size={13} />
          WIP-Limit überschritten
        </div>
      )}
      {menuOpen && (
        <ColumnMenu column={column} anchor={anchor} onSave={onUpdate} onDelete={onDelete} onClose={onMenuClose} />
      )}
    </div>
  );
}

function ColumnMenu({ column, anchor, onSave, onDelete, onClose }) {
  const [title, setTitle] = useState(column.title);
  const [limit, setLimit] = useState(column.task_limit > 0 ? String(column.task_limit) : '');
  const [mode, setMode] = useState('edit');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inputRef = useRef(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const save = async () => {
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError('Der Spaltentitel darf nicht leer sein.');
      return;
    }
    const parsed = limit.trim() === '' ? 0 : parseInt(limit, 10);
    if (Number.isNaN(parsed) || parsed < 0) {
      setError('Bitte ein gültiges WIP-Limit (0 oder größer) eingeben.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onSave(column.id, cleanTitle, parsed);
      onClose();
    } catch (err) {
      setError(err.message || 'Speichern fehlgeschlagen.');
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    setError('');
    try {
      await onDelete(column.id);
      onClose();
    } catch (err) {
      setError(err.message || 'Löschen fehlgeschlagen.');
      setBusy(false);
    }
  };

  const popoverStyle = anchor
    ? {
        position: 'fixed',
        top: Math.max(8, Math.min(anchor.top + 6, window.innerHeight - 310)),
        right: anchor.right,
      }
    : undefined;

  return (
    <>
      <div className="popover-backdrop" onClick={onClose} />
      <div className="column-popover" style={popoverStyle} role="dialog" aria-label="Spalte bearbeiten">
        {mode === 'edit' ? (
          <>
            <div className="popover-title">Spalte bearbeiten</div>
            <label className="field compact">
              <span className="field-label">Titel</span>
              <input
                ref={inputRef}
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    save();
                  } else if (e.key === 'Escape') {
                    e.stopPropagation();
                    onClose();
                  }
                }}
                maxLength={120}
              />
            </label>
            <label className="field compact">
              <span className="field-label">WIP-Limit</span>
              <input
                type="number"
                min={0}
                step={1}
                value={limit}
                placeholder="Kein Limit"
                onChange={(e) => setLimit(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    save();
                  }
                }}
              />
              <span className="field-hint">Maximal offene Aufgaben (leer / 0 = unbegrenzt)</span>
            </label>
            {error && <div className="form-error small">{error}</div>}
            <div className="popover-actions">
              <button type="button" className="btn ghost sm" onClick={onClose} disabled={busy}>
                Abbrechen
              </button>
              <button type="button" className="btn primary sm" onClick={save} disabled={busy}>
                {busy ? 'Speichere…' : 'Speichern'}
              </button>
            </div>
            <div className="popover-divider" />
            <button type="button" className="menu-danger" onClick={() => { setMode('confirm'); setError(''); }}>
              <Trash2 size={15} />
              Spalte löschen
            </button>
          </>
        ) : (
          <>
            <div className="popover-title danger">Spalte löschen?</div>
            <p className="popover-text">
              „{column.title}“ wird entfernt. Das ist nur möglich, wenn keine Aufgaben mehr in der Spalte liegen.
            </p>
            {error && <div className="form-error small">{error}</div>}
            <div className="popover-actions">
              <button type="button" className="btn ghost sm" onClick={() => setMode('edit')} disabled={busy}>
                Zurück
              </button>
              <button type="button" className="btn danger sm" onClick={remove} disabled={busy}>
                {busy ? 'Lösche…' : 'Endgültig löschen'}
              </button>
            </div>
          </>
        )}
      </div>
    </>
  );
}

// ── Spaltenkörper ──────────────────────────────────────────────────────────
function ColumnBody({
  column,
  columnIndex,
  lane,
  tasks,
  multi,
  style,
  canCreateTask,
  dragEnabled,
  dragState,
  dropHint,
  quickAdd,
  hasFilter,
  onDragStart,
  onDragEnd,
  onColumnDragOver,
  onDrop,
  onCardClick,
  onOpenQuickAdd,
  onCloseQuickAdd,
  onQuickAdd,
}) {
  const showHint = dragState && dropHint && dropHint.columnId === column.id && dropHint.swimlaneId === lane.id;
  const hintIndex = showHint ? dropHint.index : -1;
  const quickOpen = quickAdd && quickAdd.columnId === column.id && quickAdd.swimlaneId === lane.id;

  return (
    <div
      className={cx('col-body', multi && 'multi', showHint && 'drag-over')}
      style={style}
      onDragOver={(e) => onColumnDragOver(e, column.id, lane.id)}
      onDrop={(e) => onDrop(e, column.id, lane.id)}
      data-column-id={column.id}
      data-swimlane-id={lane.id}
    >
      {tasks.map((task, idx) => (
        <Fragment key={task.id}>
          {showHint && hintIndex === idx && <div className="drop-indicator" />}
          <TaskCard
            task={task}
            index={idx}
            dragEnabled={dragEnabled}
            dragging={dragState?.taskId === task.id}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
            onClick={onCardClick}
          />
        </Fragment>
      ))}

      {showHint && hintIndex >= tasks.length && <div className="drop-indicator" />}

      {tasks.length === 0 && !showHint && (
        <div className="col-empty">
          {dragState ? 'Hier ablegen' : hasFilter ? 'Keine passenden Aufgaben' : 'Noch keine Aufgaben'}
        </div>
      )}

      {quickOpen ? (
        <QuickAdd onAdd={(title) => onQuickAdd(column.id, lane.id, title)} onClose={onCloseQuickAdd} />
      ) : (
        canCreateTask && (
          <button
            type="button"
            className={cx('col-add', multi && 'multi')}
            onClick={() => onOpenQuickAdd(column.id, lane.id)}
          >
            <Plus size={15} />
            Aufgabe hinzufügen
          </button>
        )
      )}
    </div>
  );
}

function QuickAdd({ onAdd, onClose }) {
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ref = useRef(null);

  useEffect(() => {
    ref.current?.focus();
  }, []);

  const submit = async () => {
    const clean = title.trim();
    if (!clean || busy) return;
    setBusy(true);
    setError('');
    try {
      await onAdd(clean);
      setTitle('');
      setBusy(false);
      ref.current?.focus();
    } catch (err) {
      setError(err.message || 'Aufgabe konnte nicht angelegt werden.');
      setBusy(false);
    }
  };

  return (
    <div className="quick-add">
      <textarea
        ref={ref}
        rows={2}
        value={title}
        placeholder="Was ist zu tun?"
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            submit();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
          }
        }}
        disabled={busy}
      />
      {error && <div className="form-error small">{error}</div>}
      <div className="quick-add-actions">
        <span className="quick-add-hint">Enter = speichern</span>
        <div className="quick-add-buttons">
          <button type="button" className="btn ghost sm" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="button" className="btn primary sm" onClick={submit} disabled={busy || !title.trim()}>
            {busy ? 'Speichere…' : 'Hinzufügen'}
          </button>
        </div>
      </div>
    </div>
  );
}

function TaskCard({ task, index, dragEnabled, dragging, onDragStart, onDragEnd, onClick }) {
  const meta = colorMeta(task.color_id);
  const tags = task.tags || [];
  const visibleTags = tags.slice(0, 2);
  const due = dueMeta(task.date_due);

  return (
    <article
      className={cx('task-card', dragging && 'dragging', !dragEnabled && 'no-drag')}
      style={{ '--card-accent': meta.hex }}
      draggable={dragEnabled}
      onDragStart={(e) => onDragStart(e, task, index)}
      onDragEnd={onDragEnd}
      onClick={() => onClick(task.id)}
      onKeyDown={(e) => {
        if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) {
          e.preventDefault();
          onClick(task.id);
        }
      }}
      tabIndex={0}
      role="button"
      aria-label={`Aufgabe öffnen: ${task.title}`}
    >
      {(task.category_name || visibleTags.length > 0) && (
        <div className="task-card-top">
          <div className="task-tags">
            {task.category_name && (
              <span
                className="tag tag-cat"
                style={{
                  background: colorMeta(task.category_color_id).soft,
                  color: colorMeta(task.category_color_id).ink,
                }}
              >
                {task.category_name}
              </span>
            )}
            {visibleTags.map((tag) => (
              <span key={tag.id || tag.name} className="tag">{tag.name}</span>
            ))}
            {tags.length > 2 && <span className="tag tag-more">+{tags.length - 2}</span>}
          </div>
          <span className="task-color-dot" style={{ background: meta.hex }} title={`Farbe: ${meta.label}`} />
        </div>
      )}

      <h3 className="task-title">{task.title}</h3>
      {task.description && <p className="task-excerpt">{plainText(task.description, 100)}</p>}

      {(task.date_due || task.nb_comments > 0 || task.nb_subtasks > 0 || task.owner_name || task.reference) && (
        <div className="task-foot">
          <div className="task-foot-left">
            {due && <DueChip ts={task.date_due} />}
            {task.nb_comments > 0 && (
              <span className="task-ind" title={`${task.nb_comments} Kommentare`}>
                <MessageSquare size={13} />
                {task.nb_comments}
              </span>
            )}
            {task.nb_subtasks > 0 && (
              <span className="task-ind" title="Teilaufgaben">
                <ListChecks size={14} />
                {task.nb_completed_subtasks}/{task.nb_subtasks}
              </span>
            )}
            {task.reference && <span className="task-ind ref">{task.reference}</span>}
          </div>
          <div className="task-foot-right">
            {task.owner_name ? <Avatar name={task.owner_name} size={25} /> : null}
          </div>
        </div>
      )}
    </article>
  );
}

// ── Spalte hinzufügen ──────────────────────────────────────────────────────
function AddColumnCard({ onAdd, style, spanning, standalone }) {
  const [editing, setEditing] = useState(standalone);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inputRef = useRef(null);

  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  const submit = async (event) => {
    event.preventDefault();
    const clean = title.trim();
    if (!clean || busy) return;
    setBusy(true);
    setError('');
    try {
      await onAdd(clean);
      setTitle('');
      setBusy(false);
      if (!standalone) setEditing(false);
    } catch (err) {
      setError(err.message || 'Spalte konnte nicht angelegt werden.');
      setBusy(false);
    }
  };

  if (!editing) {
    return (
      <div className="add-col-card" style={style}>
        <button type="button" className="add-col-btn" onClick={() => setEditing(true)}>
          <Plus size={17} />
          Spalte hinzufügen
        </button>
      </div>
    );
  }

  return (
    <div className={cx('add-col-card', 'editing', standalone && 'standalone')} style={style}>
      <form className="add-col-form" onSubmit={submit}>
        <div className="add-col-form-head">
          <Plus size={16} />
          <span>Neue Spalte</span>
        </div>
        <input
          ref={inputRef}
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="z. B. Review"
          maxLength={120}
          disabled={busy}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              if (!standalone) setEditing(false);
              setError('');
            }
          }}
        />
        {error && <div className="form-error small">{error}</div>}
        <div className="add-col-actions">
          {!standalone && (
            <button type="button" className="btn ghost sm" onClick={() => { setEditing(false); setError(''); }} disabled={busy}>
              Abbrechen
            </button>
          )}
          <button type="submit" className="btn primary sm" disabled={busy || !title.trim()}>
            {busy ? 'Lege an…' : 'Hinzufügen'}
          </button>
        </div>
      </form>
    </div>
  );
}

function ColumnPlaceholder() {
  return (
    <div className="empty-art">
      <Columns3 size={32} />
    </div>
  );
}

// ── Listenansicht ──────────────────────────────────────────────────────────
function ListView({ columns, lanes, multi, byCell, visibleCount, search, filter, openTask }) {
  const hasRows = columns.some((col) =>
    lanes.some((lane) => (byCell[`${lane.id}:${col.id}`] || []).length > 0)
  );

  return (
    <div className="list-view">
      {!hasRows ? (
        <div className="panel inline-empty column list-empty">
          {search || filter !== 'all' ? <SearchX size={22} /> : <Check size={22} />}
          <span>
            {search || filter !== 'all'
              ? 'Keine Aufgaben passen zu Suche oder Filter.'
              : 'Noch keine Aufgaben in diesem Projekt.'}
          </span>
        </div>
      ) : (
        <>
          <div className="list-summary">
            <span className="pill-count">{visibleCount}</span> Aufgaben in {columns.length} Spalten
            {lanes.length > 1 ? ` · ${lanes.length} Swimlanes` : ''}
          </div>
          {columns.map((column, colIndex) => {
            const rows = lanes.flatMap((lane) =>
              (byCell[`${lane.id}:${column.id}`] || []).map((task) => ({ task, lane }))
            );
            if (!rows.length) return null;
            return (
              <section key={column.id} className="list-section">
                <header className="list-section-head">
                  <span className="col-dot" style={{ background: columnColor(colIndex) }} />
                  <h2>{column.title}</h2>
                  <span className="pill-count">{rows.length}</span>
                </header>
                <div className="list-rows">
                  {rows.map(({ task, lane }) => (
                    <button
                      key={task.id}
                      type="button"
                      className="list-row"
                      onClick={() => openTask(task.id)}
                    >
                      <span className="list-cell list-title-cell">
                        <span className="list-title">{task.title}</span>
                        <span className="list-sub">
                          {multi ? `${lane.name} · ` : ''}
                          {task.reference ? `${task.reference} · ` : ''}
                          {formatRelative(task.date_modification)}
                        </span>
                      </span>
                      <span className="list-cell list-cat">
                        {task.category_name ? (
                          <span
                            className="tag tag-cat"
                            style={{
                              background: colorMeta(task.category_color_id).soft,
                              color: colorMeta(task.category_color_id).ink,
                            }}
                          >
                            {task.category_name}
                          </span>
                        ) : (
                          <span className="list-none">–</span>
                        )}
                      </span>
                      <span className="list-cell list-assignee">
                        {task.owner_name ? (
                          <>
                            <Avatar name={task.owner_name} size={24} />
                            <span>{task.owner_name}</span>
                          </>
                        ) : (
                          <span className="list-none">Nicht zugewiesen</span>
                        )}
                      </span>
                      <span className="list-cell list-due">
                        {task.date_due ? <DueChip ts={task.date_due} /> : <span className="list-none">–</span>}
                      </span>
                      <span className="list-cell list-icons">
                        {task.nb_comments > 0 && (
                          <span className="task-ind"><MessageSquare size={13} />{task.nb_comments}</span>
                        )}
                        {task.nb_subtasks > 0 && (
                          <span className="task-ind"><ListChecks size={14} />{task.nb_completed_subtasks}/{task.nb_subtasks}</span>
                        )}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            );
          })}
        </>
      )}
    </div>
  );
}

// ── Lade-Skelett ───────────────────────────────────────────────────────────
function BoardSkeleton() {
  return (
    <div className="page board-page">
      <div className="project-header skeleton-head">
        <div className="skeleton skeleton-icon" />
        <div>
          <div className="skeleton skeleton-line w120" />
          <div className="skeleton skeleton-line w240 tall" />
        </div>
      </div>
      <div className="skeleton-board">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="skeleton-col">
            <div className="skeleton skeleton-line w100" />
            <div className="skeleton skeleton-card" />
            <div className="skeleton skeleton-card short" />
          </div>
        ))}
      </div>
    </div>
  );
}
