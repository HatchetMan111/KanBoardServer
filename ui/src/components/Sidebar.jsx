import { useEffect, useRef } from 'react';
import {
  CircleDot,
  ExternalLink,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Moon,
  Plus,
  Sun,
  X,
} from 'lucide-react';
import { projectPalette, projectInitials, cx } from '../utils.js';
import Avatar from './Avatar.jsx';
import BrandMark from './Brand.jsx';

function roleLabel(role) {
  if (role === 'app-admin') return 'Administrator';
  if (role === 'app-manager') return 'Manager';
  return 'Mitglied';
}

export default function Sidebar({
  projects,
  route,
  user,
  theme,
  onToggleTheme,
  onNavigate,
  onNewProject,
  onClose,
  onLogout,
  open,
  canCreateProject,
  classicUrl,
  appVersion,
}) {
  const sidebarRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const handler = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, onClose]);

  const activeProjectId = route.name === 'board' ? route.projectId : null;

  return (
    <>
      <div className={cx('sidebar-overlay', open && 'visible')} onClick={onClose} aria-hidden="true" />
      <aside ref={sidebarRef} className={cx('sidebar', open && 'open')} aria-label="Seitennavigation">
        <div className="sidebar-head">
          <button type="button" className="brand" onClick={() => onNavigate('#/')} title="Zur Übersicht">
            <BrandMark size={34} />
            <span className="brand-text">
              <span className="brand-name">KanBoard</span>
              <span className="brand-sub">Workspace</span>
            </span>
          </button>
          <button type="button" className="icon-btn sidebar-close" onClick={onClose} aria-label="Menü schließen">
            <X size={19} />
          </button>
        </div>

        <nav className="sidebar-nav" aria-label="Hauptnavigation">
          <button
            type="button"
            className={cx('nav-item', route.name === 'dashboard' && 'active')}
            onClick={() => onNavigate('#/')}
          >
            <LayoutDashboard size={18} />
            <span>Übersicht</span>
          </button>
        </nav>

        <div className="sidebar-section-head">
          <span>Projekte</span>
          {canCreateProject && (
            <button
              type="button"
              className="icon-btn subtle"
              onClick={onNewProject}
              title="Neues Projekt"
              aria-label="Neues Projekt"
            >
              <Plus size={17} />
            </button>
          )}
        </div>

        <div className="project-list">
          {projects.length === 0 && (
            <div className="sidebar-empty">
              <FolderKanban size={18} />
              <span>Noch keine Projekte</span>
            </div>
          )}
          {projects.map((project) => {
            const pal = projectPalette(project);
            const active = activeProjectId === project.id;
            return (
              <button
                key={project.id}
                type="button"
                className={cx('project-link', active && 'active')}
                onClick={() => onNavigate(`#/p/${project.id}`)}
                title={project.name}
              >
                <span
                  className="project-dot"
                  style={{ background: `linear-gradient(135deg, ${pal.from}, ${pal.to})`, color: pal.ink }}
                >
                  {projectInitials(project)}
                </span>
                <span className="project-link-body">
                  <span className="project-link-name">{project.name}</span>
                  <span className="project-link-meta">
                    {project.identifier ? `${project.identifier} · ` : ''}
                    {project.open_tasks} offen
                  </span>
                </span>
                {project.overdue_tasks > 0 ? (
                  <span className="count-badge urgent" title={`${project.overdue_tasks} überfällige Aufgaben`}>
                    {project.overdue_tasks}
                  </span>
                ) : project.my_open_tasks > 0 ? (
                  <span className="count-badge">{project.my_open_tasks}</span>
                ) : (
                  <span className="project-indicator"><CircleDot size={14} /></span>
                )}
              </button>
            );
          })}
        </div>

        <div className="sidebar-foot">
          <div className="user-card">
            <Avatar name={user.name || user.username} size={36} />
            <div className="user-meta">
              <span className="user-name">{user.name || user.username}</span>
              <span className="user-role">{roleLabel(user.role)}</span>
            </div>
            <button
              type="button"
              className="icon-btn subtle"
              onClick={onToggleTheme}
              title={theme === 'dark' ? 'Helles Design' : 'Dunkles Design'}
              aria-label="Design wechseln"
            >
              {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
            </button>
            <button
              type="button"
              className="icon-btn subtle"
              onClick={onLogout}
              title="Abmelden"
              aria-label="Abmelden"
            >
              <LogOut size={17} />
            </button>
          </div>
          <a className="sidebar-classic" href={classicUrl || '/dashboard'} title="Zur klassischen Kanboard-Oberfläche">
            <ExternalLink size={13} />
            <span>Klassische Ansicht</span>
            {appVersion && <em>v{appVersion}</em>}
          </a>
        </div>
      </aside>
    </>
  );
}
