import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Plus, RefreshCw } from 'lucide-react';
import { api, boot, logoutRequest, onUnauthorized } from './api.js';
import Login from './components/Login.jsx';
import Sidebar from './components/Sidebar.jsx';
import Topbar from './components/Topbar.jsx';
import Dashboard from './components/Dashboard.jsx';
import BoardView from './components/Board.jsx';
import TaskPanel from './components/TaskPanel.jsx';
import ProjectModal from './components/ProjectModal.jsx';
import Toasts from './components/Toasts.jsx';
import BrandMark from './components/Brand.jsx';

function parseHash() {
  const raw = window.location.hash.replace(/^#\/?/, '');
  const match = raw.match(/^p\/(\d+)/);
  if (match) return { name: 'board', projectId: Number(match[1]) };
  return { name: 'dashboard' };
}

function initialTheme() {
  try {
    const saved = window.localStorage.getItem('kb.theme');
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // ignore
  }
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export default function App() {
  const [theme, setTheme] = useState(initialTheme);
  const [user, setUser] = useState(boot.user || null);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(Boolean(boot.user));
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [route, setRoute] = useState(parseHash);
  const [search, setSearch] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [panel, setPanel] = useState(null);
  const [projectModal, setProjectModal] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [toasts, setToasts] = useState([]);
  const [projectName, setProjectName] = useState('');
  const [boardPermissions, setBoardPermissions] = useState(null);

  // Theme
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem('kb.theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((t) => (t === 'dark' ? 'light' : 'dark'));
  }, []);

  // Toasts
  const dismissToast = useCallback((id) => {
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback((message, type = 'success') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((list) => [...list.slice(-3), { id, message, type }]);
    window.setTimeout(() => {
      setToasts((list) => list.filter((t) => t.id !== id));
    }, type === 'error' ? 5500 : 3200);
  }, []);

  // Session abgelaufen → Login
  useEffect(() => {
    onUnauthorized(() => {
      setUser(null);
      setData(null);
      setPanel(null);
    });
  }, []);

  // Bootstrap-Daten
  const loadBootstrap = useCallback(async ({ silent = false } = {}) => {
    if (!silent) {
      setLoading(true);
      setRefreshing(true);
    }
    try {
      const res = await api('bootstrap');
      setData(res);
      setLoadError('');
      if (res.user) setUser(res.user);
    } catch (err) {
      if (err.status !== 401) {
        setLoadError(err.message || 'Daten konnten nicht geladen werden.');
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const userId = user?.id;
  useEffect(() => {
    if (userId) loadBootstrap();
  }, [userId, loadBootstrap]);

  // Routing
  useEffect(() => {
    const handler = () => {
      setRoute(parseHash());
      setSearch('');
      setPanel(null);
      setSidebarOpen(false);
      setProjectName('');
      setBoardPermissions(null);
    };
    window.addEventListener('hashchange', handler);
    return () => window.removeEventListener('hashchange', handler);
  }, []);

  useEffect(() => {
    const handler = () => setSearch('');
    window.addEventListener('kb:clear-search', handler);
    return () => window.removeEventListener('kb:clear-search', handler);
  }, []);

  const navigate = useCallback((hash) => {
    setSidebarOpen(false);
    if (window.location.hash === hash) {
      setRoute(parseHash());
    } else {
      window.location.hash = hash;
    }
  }, []);

  const openProject = useCallback((projectId) => {
    setSearch('');
    if (window.location.hash === `#/p/${projectId}`) {
      setRoute({ name: 'board', projectId });
    } else {
      window.location.hash = `#/p/${projectId}`;
    }
  }, []);

  // Datenänderungen (Aufgabe gespeichert, Spalte geändert, …)
  const handleDataChanged = useCallback(() => {
    setRefreshKey((k) => k + 1);
    loadBootstrap({ silent: true });
  }, [loadBootstrap]);

  const closePanel = useCallback(() => {
    setPanel(null);
    handleDataChanged();
  }, [handleDataChanged]);

  const openTask = useCallback((taskId) => {
    setPanel({ type: 'task', taskId });
  }, []);

  const openCreateTask = useCallback((target) => {
    setPanel({
      type: 'create',
      projectId: target.projectId,
      columnId: target.columnId,
      swimlaneId: target.swimlaneId,
    });
  }, []);

  const handleProjectLoaded = useCallback((project, permissions) => {
    setProjectName(project.name);
    setBoardPermissions(permissions || null);
  }, []);

  const handleProjectCreated = useCallback((projectId) => {
    setProjectModal(false);
    setSearch('');
    loadBootstrap({ silent: true });
    setRefreshKey((k) => k + 1);
    const hash = `#/p/${projectId}`;
    if (window.location.hash === hash) {
      setRoute({ name: 'board', projectId });
    } else {
      window.location.hash = hash;
    }
  }, [loadBootstrap]);

  const handleLogout = useCallback(async () => {
    await logoutRequest();
    window.location.assign(boot.modernUrl || '/modern');
  }, []);

  const manualRefresh = useCallback(() => {
    setRefreshKey((k) => k + 1);
    loadBootstrap();
  }, [loadBootstrap]);

  // ── Login-Ansicht ────────────────────────────────────────────────────────
  if (!user) {
    return <Login theme={theme} onToggleTheme={toggleTheme} />;
  }

  // ── Initiales Laden ──────────────────────────────────────────────────────
  if (loading && !data) {
    return (
      <div className="boot-screen">
        <BrandMark size={48} />
        <div className="boot-spinner" />
        <span>Workspace wird geladen…</span>
      </div>
    );
  }

  if (loadError && !data) {
    return (
      <div className="boot-screen">
        <div className="boot-error-icon"><AlertTriangle size={26} /></div>
        <h2>Workspace konnte nicht geladen werden</h2>
        <p>{loadError}</p>
        <button type="button" className="btn primary" onClick={() => loadBootstrap()}>
          <RefreshCw size={16} />
          Erneut versuchen
        </button>
      </div>
    );
  }

  const activeUser = data?.user || user;
  const isBoard = route.name === 'board';

  return (
    <div className="app-shell">
      <Sidebar
        projects={data?.projects || []}
        route={route}
        user={activeUser}
        theme={theme}
        onToggleTheme={toggleTheme}
        onNavigate={navigate}
        onNewProject={() => { setSidebarOpen(false); setProjectModal(true); }}
        onClose={() => setSidebarOpen(false)}
        onLogout={handleLogout}
        open={sidebarOpen}
        canCreateProject={Boolean(data?.permissions?.canCreateProject)}
        classicUrl={boot.classicUrl}
        appVersion={boot.appVersion}
      />

      <div className="app-main">
        <Topbar
          title={isBoard ? projectName || 'Projektboard' : 'Übersicht'}
          subtitle={isBoard ? 'Projekt' : 'Dashboard'}
          search={search}
          onSearch={setSearch}
          placeholder={isBoard ? 'Aufgaben durchsuchen…' : 'Projekte & Aufgaben durchsuchen…'}
          onMenu={() => setSidebarOpen(true)}
          onRefresh={manualRefresh}
          refreshing={refreshing}
          actions={
            isBoard && boardPermissions?.canCreateTask ? (
              <button
                type="button"
                className="btn primary sm topbar-primary"
                onClick={() => openCreateTask({ projectId: route.projectId })}
              >
                <Plus size={16} />
                <span className="btn-label">Neue Aufgabe</span>
              </button>
            ) : null
          }
        />

        <main className="app-content">
          {isBoard ? (
            <BoardView
              key={route.projectId}
              projectId={route.projectId}
              refreshKey={refreshKey}
              search={search}
              currentUserId={activeUser.id}
              openTask={openTask}
              createTask={openCreateTask}
              onProjectLoaded={handleProjectLoaded}
              onChanged={handleDataChanged}
              notify={notify}
            />
          ) : data ? (
            <Dashboard
              data={data}
              search={search}
              onOpenTask={openTask}
              onOpenProject={openProject}
              onNewProject={() => setProjectModal(true)}
            />
          ) : null}
        </main>
      </div>

      {panel && (
        <TaskPanel
          panel={panel}
          currentUser={activeUser}
          onClose={closePanel}
          onChanged={handleDataChanged}
          notify={notify}
        />
      )}

      {projectModal && (
        <ProjectModal
          canPrivate={Boolean(data?.permissions?.canCreatePrivateProject)}
          onClose={() => setProjectModal(false)}
          onCreated={handleProjectCreated}
          notify={notify}
        />
      )}

      <Toasts toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
