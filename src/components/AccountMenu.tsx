import React, { useEffect } from 'react';
import { Check, LogOut, Monitor, Moon, ShieldCheck, Sun, UserRound, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import type { ThemePreference } from '../utils/theme';

interface AccountMenuProps {
  onClose: () => void;
  themePreference: ThemePreference;
  onSetTheme: (pref: ThemePreference) => void;
}

const THEME_OPTIONS: Array<{ id: ThemePreference; label: string; icon: React.ReactNode }> = [
  { id: 'dark', label: 'Dark', icon: <Moon size={17} /> },
  { id: 'light', label: 'Light', icon: <Sun size={17} /> },
  { id: 'system', label: 'Match device', icon: <Monitor size={17} /> },
];

export const AccountMenu: React.FC<AccountMenuProps> = ({ onClose, themePreference, onSetTheme }) => {
  const { user, signOut } = useAuth();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="modal-layer modal-bottom-mobile" role="dialog" aria-modal="true" aria-labelledby="account-title" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="modal-card account-card">
        <div className="modal-head">
          <h2 id="account-title">Account</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close account menu">
            <X size={18} />
          </button>
        </div>

        <div className="account-profile">
          <div className="avatar avatar-lg">
            {user?.photoURL ? <img src={user.photoURL} alt="" referrerPolicy="no-referrer" /> : <UserRound size={22} />}
          </div>
          <div className="grow">
            <div className="strong">{user?.displayName || 'Lurk builder'}</div>
            <div className="muted small">{user?.email || 'Guest session on this device'}</div>
          </div>
          {user && <span className="badge">Signed in</span>}
        </div>

        <div className="account-section">
          <div className="section-label">Theme</div>
          <div className="theme-options">
            {THEME_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                className={`theme-option ${themePreference === option.id ? 'active' : ''}`}
                onClick={() => onSetTheme(option.id)}
              >
                {option.icon}
                <span>{option.label}</span>
                {themePreference === option.id && <Check size={16} />}
              </button>
            ))}
          </div>
        </div>

        <div className="private-note">
          <ShieldCheck size={18} />
          <p>Lurk is free for everyone. Each account gets its own private browser profile for signed-in websites.</p>
        </div>

        {user && (
          <button type="button" className="btn btn-danger-outline full" onClick={() => { void signOut(); onClose(); }}>
            <LogOut size={16} /> Sign out
          </button>
        )}
      </section>
    </div>
  );
};
