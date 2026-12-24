import React from 'react';
import { Database, RefreshCw, Trash2 } from 'lucide-react';
import type { ProjectBackendInspection, ProjectSecretMeta } from '../types/lurk';

interface DataInspectorProps {
  data: ProjectBackendInspection | null;
  secrets?: ProjectSecretMeta[];
  loading: boolean;
  error: string | null;
  busy?: boolean;
  onRefresh: () => void;
  onDeleteRecord: (collection: string, recordId: string) => void;
  onDeleteKv: (key: string) => void;
  onReset: () => void;
  onSaveSecret?: (name: string, value: string) => void | Promise<void>;
  onDeleteSecret?: (name: string) => void | Promise<void>;
}

function cellValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function recordColumns(records: Array<Record<string, unknown>>): string[] {
  const keys = new Set<string>(['id']);
  for (const record of records) {
    for (const key of Object.keys(record)) keys.add(key);
  }
  return [...keys];
}

export const DataInspector: React.FC<DataInspectorProps> = ({
  data,
  secrets = [],
  loading,
  error,
  busy,
  onRefresh,
  onDeleteRecord,
  onDeleteKv,
  onReset,
  onSaveSecret,
  onDeleteSecret,
}) => {
  const collections = data?.collections || [];
  const kv = data?.kv || [];
  const users = data?.users || [];

  return (
    <div className="data-pane">
      <div className="pane-toolbar">
        <div>
          <div className="strong">Live app data</div>
          <div className="muted tiny">Collections, key-value entries, and registered app users for this project.</div>
        </div>
        <div className="row gap-2">
          <button type="button" className="icon-btn" onClick={onRefresh} disabled={loading || busy} aria-label="Refresh data" title="Refresh">
            <RefreshCw size={16} />
          </button>
          <button type="button" className="icon-btn" onClick={onReset} disabled={loading || busy} aria-label="Reset data" title="Reset data">
            <Trash2 size={16} />
          </button>
        </div>
      </div>
      {error && <div className="notice notice-error file-action-error" role="alert">{error}</div>}
      {loading && <p className="muted small data-status">Loading live data…</p>}
      {!loading && !collections.length && !kv.length && !users.length && !secrets.length && (
        <div className="preview-empty">
          <Database size={26} />
          <h3>No live data yet</h3>
          <p>When the previewed app writes records, keys, or users, they will show up here.</p>
        </div>
      )}

      {collections.map((collection) => {
        const columns = recordColumns(collection.records);
        return (
          <section key={collection.name} className="data-section">
            <div className="data-section-head">
              <h3>{collection.name}</h3>
              <span className="muted tiny">{collection.count} record{collection.count === 1 ? '' : 's'}</span>
            </div>
            {collection.records.length === 0 ? (
              <p className="muted small">This collection is empty.</p>
            ) : (
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      {columns.map((column) => <th key={column}>{column}</th>)}
                      <th> </th>
                    </tr>
                  </thead>
                  <tbody>
                    {collection.records.map((record) => (
                      <tr key={record.id}>
                        {columns.map((column) => <td key={column}>{cellValue(record[column])}</td>)}
                        <td>
                          <button
                            type="button"
                            className="icon-btn icon-btn-sm"
                            aria-label={`Delete ${collection.name} ${record.id}`}
                            disabled={busy}
                            onClick={() => onDeleteRecord(collection.name, record.id)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })}

      <section className="data-section">
        <div className="data-section-head">
          <h3>Key-value store</h3>
          <span className="muted tiny">{kv.length} entr{kv.length === 1 ? 'y' : 'ies'}</span>
        </div>
        {kv.length === 0 ? (
          <p className="muted small">No keys stored.</p>
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Key</th>
                  <th>Value</th>
                  <th> </th>
                </tr>
              </thead>
              <tbody>
                {kv.map((entry) => (
                  <tr key={entry.key}>
                    <td>{entry.key}</td>
                    <td>{cellValue(entry.value)}</td>
                    <td>
                      <button
                        type="button"
                        className="icon-btn icon-btn-sm"
                        aria-label={`Delete key ${entry.key}`}
                        disabled={busy}
                        onClick={() => onDeleteKv(entry.key)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="data-section">
        <div className="data-section-head">
          <h3>Secrets</h3>
          <span className="muted tiny">{secrets.length} secret{secrets.length === 1 ? '' : 's'}</span>
        </div>
        <p className="muted small">Values stay on the server. Generated apps can use a secret without seeing it.</p>
        {onSaveSecret && (
          <form
            className="secret-form"
            onSubmit={(event) => {
              event.preventDefault();
              const form = event.currentTarget;
              const name = String(new FormData(form).get('name') || '');
              const value = String(new FormData(form).get('value') || '');
              if (!name || !value) return;
              void onSaveSecret(name, value);
              form.reset();
            }}
          >
            <input name="name" placeholder="API_KEY" aria-label="Secret name" />
            <input name="value" type="password" placeholder="Secret value" aria-label="Secret value" />
            <button type="submit" className="icon-btn" disabled={busy} aria-label="Save secret" title="Save secret">+</button>
          </form>
        )}
        {secrets.length === 0 ? (
          <p className="muted small">No secrets stored.</p>
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Updated</th>
                  <th> </th>
                </tr>
              </thead>
              <tbody>
                {secrets.map((secret) => (
                  <tr key={secret.name}>
                    <td>{secret.name}</td>
                    <td>{new Date(secret.updatedAt).toLocaleString()}</td>
                    <td>
                      {onDeleteSecret && (
                        <button type="button" className="icon-btn icon-btn-sm" aria-label={`Delete secret ${secret.name}`} disabled={busy} onClick={() => void onDeleteSecret(secret.name)}>
                          <Trash2 size={14} />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="data-section">
        <div className="data-section-head">
          <h3>App users</h3>
          <span className="muted tiny">{users.length} user{users.length === 1 ? '' : 's'}</span>
        </div>
        {users.length === 0 ? (
          <p className="muted small">No app users registered.</p>
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Id</th>
                  <th>Email</th>
                  <th>Username</th>
                  <th>Created</th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => (
                  <tr key={user.id}>
                    <td>{user.id}</td>
                    <td>{user.email || ''}</td>
                    <td>{user.username || ''}</td>
                    <td>{new Date(user.createdAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
