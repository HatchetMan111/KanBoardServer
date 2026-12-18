import { useEffect, useRef } from 'react';
import { Menu, RefreshCw, Search, X } from 'lucide-react';

export default function Topbar({ title, subtitle, search, onSearch, onMenu, actions, onRefresh, refreshing, placeholder = 'Suchen…' }) {
  const inputRef = useRef(null);

  useEffect(() => {
    const handler = (event) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target;
      const tag = (target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable) return;
      event.preventDefault();
      inputRef.current?.focus();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button type="button" className="icon-btn topbar-menu" onClick={onMenu} aria-label="Menü öffnen">
          <Menu size={20} />
        </button>
        <div className="topbar-title-wrap">
          {subtitle && <span className="topbar-subtitle">{subtitle}</span>}
          <span className="topbar-title">{title}</span>
        </div>
      </div>

      <div className="topbar-search">
        <Search size={17} className="search-icon" />
        <input
          ref={inputRef}
          type="search"
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          placeholder={placeholder}
          aria-label="Suchen"
        />
        {search ? (
          <button type="button" className="search-clear" onClick={() => onSearch('')} aria-label="Suche leeren">
            <X size={15} />
          </button>
        ) : (
          <kbd>/</kbd>
        )}
      </div>

      <div className="topbar-actions">
        {onRefresh && (
          <button
            type="button"
            className={cnRefresh(refreshing)}
            onClick={onRefresh}
            title="Aktualisieren"
            aria-label="Aktualisieren"
          >
            <RefreshCw size={18} />
          </button>
        )}
        {actions}
      </div>
    </header>
  );
}

function cnRefresh(refreshing) {
  return `icon-btn ${refreshing ? 'spin' : ''}`;
}
