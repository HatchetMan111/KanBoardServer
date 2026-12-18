import { useEffect, useRef, useState } from 'react';
import { FolderPlus, Lock, X } from 'lucide-react';
import { api } from '../api.js';
import { projectPalette, projectInitials } from '../utils.js';

function suggestIdentifier(name) {
  const words = String(name || '')
    .split(/\s+/)
    .map((w) => w.replace(/[^A-Za-z0-9ÄÖÜäöüß]/g, ''))
    .filter(Boolean);
  if (!words.length) return '';
  let code = words.length === 1 ? words[0].slice(0, 4) : words.map((w) => w[0]).join('');
  code = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return code.slice(0, 6);
}

export default function ProjectModal({ canPrivate, onClose, onCreated, notify }) {
  const [name, setName] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [identifierTouched, setIdentifierTouched] = useState(false);
  const [description, setDescription] = useState('');
  const [isPrivate, setIsPrivate] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const nameRef = useRef(null);

  useEffect(() => {
    nameRef.current?.focus();
    const handler = (e) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose, saving]);

  const handleName = (value) => {
    setName(value);
    if (!identifierTouched) setIdentifier(suggestIdentifier(value));
  };

  const submit = async (event) => {
    event.preventDefault();
    if (saving) return;
    setError('');
    if (!name.trim()) {
      setError('Bitte einen Projektnamen eingeben.');
      nameRef.current?.focus();
      return;
    }
    setSaving(true);
    try {
      const res = await api('project.create', {
        method: 'POST',
        body: {
          name: name.trim(),
          identifier: identifier.trim(),
          description: description.trim(),
          is_private: isPrivate,
        },
      });
      notify('Projekt wurde erstellt.', 'success');
      onCreated(res.project_id);
    } catch (err) {
      setError(err.message || 'Projekt konnte nicht erstellt werden.');
      setSaving(false);
    }
  };

  const preview = { id: 1, identifier: identifier || name };
  const previewPal = projectPalette(preview);

  return (
    <div className="modal-root" role="presentation">
      <div className="modal-backdrop" onClick={() => !saving && onClose()} />
      <form className="modal-card project-modal" onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="project-modal-title">
        <div className="modal-head">
          <div className="modal-head-main">
            <span
              className="project-icon lg"
              style={{
                background: `linear-gradient(135deg, ${previewPal.from}, ${previewPal.to})`,
                color: previewPal.ink,
              }}
            >
              {projectInitials(preview)}
            </span>
            <div>
              <span className="modal-kicker">Neues Board</span>
              <h2 id="project-modal-title">Projekt erstellen</h2>
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} disabled={saving} aria-label="Dialog schließen">
            <X size={19} />
          </button>
        </div>

        <div className="modal-body">
          {error && <div className="form-error" role="alert">{error}</div>}

          <label className="field">
            <span className="field-label">Projektname <em>*</em></span>
            <input
              ref={nameRef}
              type="text"
              value={name}
              onChange={(e) => handleName(e.target.value)}
              placeholder="z. B. Produktlaunch Q1"
              maxLength={120}
              disabled={saving}
            />
          </label>

          <div className="field-row">
            <label className="field">
              <span className="field-label">Kürzel</span>
              <input
                type="text"
                value={identifier}
                onChange={(e) => {
                  setIdentifierTouched(true);
                  setIdentifier(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12));
                }}
                placeholder="z. B. MKT"
                maxLength={12}
                disabled={saving}
              />
              <span className="field-hint">Optional · alphanumerisch, wird für Referenzen genutzt</span>
            </label>
          </div>

          <label className="field">
            <span className="field-label">Beschreibung</span>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Worum geht es in diesem Projekt?"
              rows={3}
              disabled={saving}
            />
          </label>

          {canPrivate && (
            <label className="switch-row">
              <span className="switch-text">
                <span className="switch-title"><Lock size={14} /> Privates Projekt</span>
                <span className="switch-hint">Nur für dich und eingeladene Personen sichtbar</span>
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={isPrivate}
                className={`switch ${isPrivate ? 'on' : ''}`}
                onClick={() => setIsPrivate((v) => !v)}
                disabled={saving}
              >
                <span className="switch-thumb" />
              </button>
            </label>
          )}

          <div className="info-note">
            <FolderPlus size={16} />
            <span>Kanboard legt automatisch die Standard-Spalten <strong>Backlog</strong>, <strong>Bereit</strong>, <strong>In Arbeit</strong> und <strong>Erledigt</strong> an. Spalten kannst du später jederzeit anpassen.</span>
          </div>
        </div>

        <div className="modal-foot">
          <button type="button" className="btn ghost" onClick={onClose} disabled={saving}>
            Abbrechen
          </button>
          <button type="submit" className="btn primary" disabled={saving || !name.trim()}>
            {saving ? 'Erstelle Projekt…' : 'Projekt erstellen'}
          </button>
        </div>
      </form>
    </div>
  );
}
