import { useState } from 'react';
import { ArrowRight, Eye, EyeOff, LockKeyhole, Moon, ShieldCheck, Sparkles, Sun, User } from 'lucide-react';
import { boot, loginRequest } from '../api.js';
import BrandMark from './Brand.jsx';

export default function Login({ theme, onToggleTheme }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    if (loading) return;
    setError('');
    if (!username.trim() || !password) {
      setError('Bitte Benutzername und Passwort eingeben.');
      return;
    }
    setLoading(true);
    try {
      await loginRequest(username.trim(), password);
      window.location.assign(boot.modernUrl || '/modern');
    } catch (err) {
      setError(err.message || 'Anmeldung fehlgeschlagen.');
      setLoading(false);
    }
  };

  return (
    <div className="login-screen">
      <button
        type="button"
        className="icon-btn login-theme-toggle"
        onClick={onToggleTheme}
        title={theme === 'dark' ? 'Zum hellen Design wechseln' : 'Zum dunklen Design wechseln'}
        aria-label="Design wechseln"
      >
        {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
      </button>

      <section className="login-hero">
        <div className="login-brand">
          <BrandMark size={38} />
          <span>KanBoard</span>
        </div>

        <div className="login-hero-body">
          <span className="hero-badge"><Sparkles size={14} /> Moderne Oberfläche</span>
          <h1>
            Projekte im Griff.
            <br />
            <span>Ohne Ballast.</span>
          </h1>
          <p className="hero-text">
            Dein Kanban-Board, neu gedacht: aufgeräumt, schnell und angenehm zu bedienen –
            auf dem Desktop genauso wie auf dem Smartphone.
          </p>

          <div className="hero-preview" aria-hidden="true">
            <div className="hero-preview-bar">
              <span className="hero-dot" />
              <span className="hero-dot" />
              <span className="hero-dot" />
              <span className="hero-preview-title">Produktlaunch Q1</span>
            </div>
            <div className="hero-board">
              <div className="hero-col">
                <div className="hero-col-head"><span className="hero-col-dot amber" /> Backlog <em>3</em></div>
                <div className="hero-card">
                  <span className="hero-tag amber">Konzept</span>
                  <strong>Wireframes freigeben</strong>
                  <div className="hero-card-foot"><span className="hero-avatar">A</span><span className="hero-date">12. Jan</span></div>
                </div>
                <div className="hero-card">
                  <span className="hero-tag blue">Research</span>
                  <strong>Wettbewerbsanalyse</strong>
                  <div className="hero-card-foot"><span className="hero-avatar alt">M</span><span className="hero-date">15. Jan</span></div>
                </div>
              </div>
              <div className="hero-col">
                <div className="hero-col-head"><span className="hero-col-dot blue" /> In Arbeit <em>2</em></div>
                <div className="hero-card raised">
                  <span className="hero-tag green">Design</span>
                  <strong>Neues Dashboard gestalten</strong>
                  <div className="hero-progress"><span /></div>
                  <div className="hero-card-foot"><span className="hero-avatar">S</span><span className="hero-chat">2 Teilaufgaben</span></div>
                </div>
                <div className="hero-card">
                  <span className="hero-tag purple">Frontend</span>
                  <strong>Komponenten bauen</strong>
                  <div className="hero-card-foot"><span className="hero-avatar alt">L</span><span className="hero-date">Heute</span></div>
                </div>
              </div>
              <div className="hero-col">
                <div className="hero-col-head"><span className="hero-col-dot green" /> Erledigt <em>4</em></div>
                <div className="hero-card muted">
                  <span className="hero-tag grey">Setup</span>
                  <strong>Projekt angelegt</strong>
                  <div className="hero-card-foot"><span className="hero-date">Erledigt</span></div>
                </div>
                <div className="hero-card muted">
                  <span className="hero-tag grey">Planung</span>
                  <strong>Meilensteine definiert</strong>
                  <div className="hero-card-foot"><span className="hero-date">Erledigt</span></div>
                </div>
              </div>
            </div>
          </div>

          <ul className="hero-features">
            <li><span className="feature-icon"><Sparkles size={15} /></span> Dashboard mit deinen Aufgaben auf einen Blick</li>
            <li><span className="feature-icon"><ShieldCheck size={15} /></span> Läuft komplett auf deinem eigenen Server</li>
            <li><span className="feature-icon"><LockKeyhole size={15} /></span> Anmeldung über dein bestehendes Kanboard-Konto</li>
          </ul>
        </div>

        <div className="login-foot">
          Selfhosted · Powered by Kanboard {boot.appVersion ? `v${boot.appVersion}` : ''}
        </div>
      </section>

      <section className="login-panel-wrap">
        <div className="login-mobile-brand">
          <BrandMark size={34} />
          <span>KanBoard</span>
        </div>
        <form className="login-card" onSubmit={submit} noValidate>
          <div className="login-card-head">
            <h2>Willkommen zurück</h2>
            <p>Melde dich an, um zu deinen Projekten zu gelangen.</p>
          </div>

          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}

          <label className="field">
            <span className="field-label">Benutzername</span>
            <div className="input-icon-wrap">
              <User size={17} className="input-icon" />
              <input
                type="text"
                name="username"
                autoComplete="username"
                autoFocus
                placeholder="z. B. admin"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                disabled={loading}
              />
            </div>
          </label>

          <label className="field">
            <span className="field-label">Passwort</span>
            <div className="input-icon-wrap">
              <LockKeyhole size={17} className="input-icon" />
              <input
                type={showPassword ? 'text' : 'password'}
                name="password"
                autoComplete="current-password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={loading}
              />
              <button
                type="button"
                className="input-action"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Passwort verbergen' : 'Passwort anzeigen'}
                tabIndex={-1}
              >
                {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
          </label>

          <button type="submit" className="btn primary lg block login-submit" disabled={loading}>
            {loading ? 'Anmelden…' : 'Anmelden'}
            {!loading && <ArrowRight size={18} />}
          </button>

          <div className="login-divider"><span>oder</span></div>

          <a className="btn ghost block" href={boot.classicUrl || '/dashboard'}>
            Klassische Kanboard-Oberfläche öffnen
          </a>
        </form>

        <p className="login-copy">
          Deine Zugangsdaten werden direkt an deine Kanboard-Instanz übermittelt – ohne Umwege über Dritte.
        </p>
      </section>
    </div>
  );
}
