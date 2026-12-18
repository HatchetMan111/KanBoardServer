import {
  AlarmClock,
  CheckCircle2,
  ChevronRight,
  CircleDot,
  FolderKanban,
  ListTodo,
  Plus,
  SearchX,
  UserCheck,
} from 'lucide-react';
import { colorMeta, greeting, projectInitials, projectPalette, todayLabel } from '../utils.js';
import { plainText } from '../markdown.js';
import DueChip from './DueChip.jsx';

function projectProgress(project) {
  const total = project.total_tasks || 0;
  if (!total) return 0;
  return Math.round(((project.closed_tasks || 0) / total) * 100);
}

function ProjectCard({ project, onOpen }) {
  const pal = projectPalette(project);
  const pct = projectProgress(project);
  return (
    <button type="button" className="project-card" onClick={() => onOpen(project.id)}>
      <div className="project-card-top">
        <span
          className="project-icon"
          style={{ background: `linear-gradient(135deg, ${pal.from}, ${pal.to})`, color: pal.ink }}
        >
          {projectInitials(project)}
        </span>
        <span className="project-card-meta">
          {project.identifier || `Projekt #${project.id}`}
          {project.is_private ? ' · Privat' : ''}
        </span>
        <ChevronRight size={18} className="project-arrow" />
      </div>

      <h3 className="project-card-name">{project.name}</h3>
      <p className="project-card-desc">
        {project.description ? plainText(project.description, 110) : 'Keine Beschreibung'}
      </p>

      <div className="progress-row">
        <div className="progress" aria-hidden="true">
          <span style={{ width: `${pct}%` }} />
        </div>
        <span className="progress-value">{pct}%</span>
      </div>
      <div className="progress-caption">
        {project.closed_tasks} von {project.total_tasks} Aufgaben erledigt
      </div>

      <div className="project-card-foot">
        <span className="meta-item"><CircleDot size={14} /> {project.open_tasks} offen</span>
        {project.overdue_tasks > 0 ? (
          <span className="meta-item danger"><AlarmClock size={13} /> {project.overdue_tasks} überfällig</span>
        ) : (
          <span className="meta-item"><CheckCircle2 size={14} /> {project.closed_tasks} erledigt</span>
        )}
        {project.my_open_tasks > 0 && (
          <span className="meta-item accent"><UserCheck size={14} /> {project.my_open_tasks} meine</span>
        )}
      </div>
    </button>
  );
}

export default function Dashboard({ data, search, onOpenTask, onOpenProject, onNewProject }) {
  const projects = data.projects || [];
  const myTasks = data.my_tasks || [];
  const canCreate = Boolean(data.permissions?.canCreateProject);
  const query = search.trim().toLowerCase();

  const filteredProjects = query
    ? projects.filter((p) =>
        [p.name, p.identifier, p.description].some((v) => String(v || '').toLowerCase().includes(query))
      )
    : projects;

  const filteredTasks = query
    ? myTasks.filter((t) =>
        [t.title, t.project_name, t.category_name, t.column_name, t.reference].some((v) =>
          String(v || '').toLowerCase().includes(query)
        )
      )
    : myTasks;

  const totalOpen = projects.reduce((sum, p) => sum + (p.open_tasks || 0), 0);
  const totalClosed = projects.reduce((sum, p) => sum + (p.closed_tasks || 0), 0);
  const totalOverdue = projects.reduce((sum, p) => sum + (p.overdue_tasks || 0), 0);
  const firstName = (data.user?.name || data.user?.username || '').split(/\s+/)[0];

  const stats = [
    {
      label: 'Offene Aufgaben',
      value: totalOpen,
      hint: `${totalClosed} erledigt`,
      icon: ListTodo,
      tone: 'amber',
    },
    {
      label: 'Projekte',
      value: projects.length,
      hint: projects.length === 1 ? '1 Projekt' : `${projects.length} Projekte`,
      icon: FolderKanban,
      tone: 'blue',
    },
    {
      label: 'Überfällig',
      value: totalOverdue,
      hint: totalOverdue > 0 ? 'Handlungsbedarf' : 'Alles im Plan',
      icon: AlarmClock,
      tone: totalOverdue > 0 ? 'red' : 'green',
    },
    {
      label: 'Meine Aufgaben',
      value: myTasks.length,
      hint: myTasks.length === 1 ? 'dir zugewiesen' : 'dir zugewiesen',
      icon: UserCheck,
      tone: 'purple',
    },
  ];

  return (
    <div className="page dashboard-page">
      <div className="page-head">
        <div>
          <div className="eyebrow">{todayLabel()}</div>
          <h1>{greeting()}{firstName ? `, ${firstName}` : ''}</h1>
          <p className="page-lead">Hier ist dein Überblick über Projekte und anstehende Aufgaben.</p>
        </div>
        {canCreate && (
          <button type="button" className="btn primary lg" onClick={onNewProject}>
            <Plus size={18} />
            Neues Projekt
          </button>
        )}
      </div>

      {projects.length === 0 ? (
        <div className="panel empty-state">
          <div className="empty-art">
            <span className="empty-ring ring-one" />
            <span className="empty-ring ring-two" />
            <FolderKanban size={34} />
          </div>
          <h2>Dein Workspace ist startklar</h2>
          <p>
            Es gibt noch keine Projekte. Lege dein erstes Board an – die Standard-Spalten
            <em> Backlog</em>, <em>Bereit</em>, <em>In Arbeit</em> und <em>Erledigt</em> werden automatisch eingerichtet.
          </p>
          {canCreate && (
            <button type="button" className="btn primary lg" onClick={onNewProject}>
              <Plus size={18} />
              Erstes Projekt erstellen
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="stat-grid">
            {stats.map((stat) => {
              const Icon = stat.icon;
              return (
                <div key={stat.label} className={`stat-card tone-${stat.tone}`}>
                  <div className="stat-icon"><Icon size={20} /></div>
                  <div className="stat-body">
                    <span className="stat-label">{stat.label}</span>
                    <span className="stat-value">{stat.value}</span>
                    <span className="stat-hint">{stat.hint}</span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="dash-grid">
            <section className="panel projects-panel">
              <div className="panel-head">
                <h2>Meine Projekte</h2>
                <span className="pill-count">{filteredProjects.length}</span>
              </div>
              {filteredProjects.length === 0 ? (
                <div className="inline-empty">
                  <SearchX size={20} />
                  <span>Keine Projekte passen zu „{search}“.</span>
                </div>
              ) : (
                <div className="project-grid">
                  {filteredProjects.map((project) => (
                    <ProjectCard key={project.id} project={project} onOpen={onOpenProject} />
                  ))}
                </div>
              )}
            </section>

            <section className="panel tasks-panel">
              <div className="panel-head">
                <h2>Meine Aufgaben</h2>
                <span className="pill-count">{filteredTasks.length}</span>
              </div>
              {filteredTasks.length === 0 ? (
                <div className="inline-empty column">
                  {query ? <SearchX size={20} /> : <CheckCircle2 size={22} />}
                  <span>
                    {query
                      ? `Keine Aufgaben passen zu „${search}“.`
                      : 'Dir sind aktuell keine offenen Aufgaben zugewiesen.'}
                  </span>
                </div>
              ) : (
                <div className="my-task-list">
                  {filteredTasks.map((task) => {
                    const meta = colorMeta(task.color_id);
                    return (
                      <button
                        key={task.id}
                        type="button"
                        className="my-task-row"
                        onClick={() => onOpenTask(task.id)}
                      >
                        <span className="my-task-bar" style={{ background: meta.hex }} />
                        <span className="my-task-main">
                          <span className="my-task-title">{task.title}</span>
                          <span className="my-task-sub">
                            {task.project_name}
                            {task.column_name ? ` · ${task.column_name}` : ''}
                            {task.category_name ? ` · ${task.category_name}` : ''}
                          </span>
                        </span>
                        <DueChip ts={task.date_due} />
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
