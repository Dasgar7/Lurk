export const PREVIEW_RUNTIME_ATTR = 'data-lurk-preview-runtime';

const LOCAL_STORAGE_SHIM = `(function(){
  if (window.__lurkStorageShim) return;
  window.__lurkStorageShim = true;
  var available = false;
  try { window.localStorage.getItem('__lurk_probe__'); available = true; } catch (e) { available = false; }
  if (available) return;
  var match = String(location.pathname || '').match(/\\/api\\/preview\\/([^/]+)/);
  var token = '';
  if (match) { try { token = decodeURIComponent(match[1]); } catch (e) { token = match[1]; } }
  var NAME_PREFIX = 'lurk-ls:';
  var cache = null;
  function parse(text){
    try { var data = JSON.parse(text); return data && typeof data === 'object' ? data : {}; } catch (e) { return {}; }
  }
  function load(){
    if (cache) return cache;
    cache = {};
    if (token) {
      try {
        var xhr = new XMLHttpRequest();
        xhr.open('GET', '/api/app/' + encodeURIComponent(token) + '/kv/lurk-local-storage', false);
        xhr.setRequestHeader('Accept', 'application/json');
        if (xhr.status === 200) {
          var reply = JSON.parse(xhr.responseText || '{}');
          if (reply && reply.value && typeof reply.value === 'object') cache = reply.value;
        }
      } catch (e) {}
    }
    try {
      if (window.name && window.name.indexOf(NAME_PREFIX) === 0) {
        var named = parse(window.name.slice(NAME_PREFIX.length));
        for (var key in named) if (Object.prototype.hasOwnProperty.call(named, key) && !Object.prototype.hasOwnProperty.call(cache, key)) cache[key] = named[key];
      }
    } catch (e) {}
    return cache;
  }
  function persist(){
    var data = cache || {};
    try { window.name = NAME_PREFIX + JSON.stringify(data); } catch (e) {}
    if (!token) return;
    try {
      fetch('/api/app/' + encodeURIComponent(token) + '/kv/lurk-local-storage', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        credentials: 'omit',
        body: JSON.stringify({ value: data })
      }).catch(function(){});
    } catch (e) {}
  }
  var store = {
    getItem: function(key){ var data = load(); key = String(key); return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null; },
    setItem: function(key, value){ var data = load(); data[String(key)] = String(value); persist(); },
    removeItem: function(key){ var data = load(); delete data[String(key)]; persist(); },
    clear: function(){ cache = {}; persist(); },
    key: function(index){ var keys = Object.keys(load()); index = Number(index); return index >= 0 && index < keys.length ? keys[index] : null; }
  };
  try { Object.defineProperty(store, 'length', { get: function(){ return Object.keys(load()).length; } }); } catch (e) {}
  try { Object.defineProperty(window, 'localStorage', { configurable: true, get: function(){ return store; } }); } catch (e) { try { window.localStorage = store; } catch (e2) {} }
})();`;

const LURK_APP_RUNTIME = `(function(){
  if (window.LurkApp && window.LurkApp.__lurkHosted) return;
  function previewToken(){
    var match = String(location.pathname || '').match(/\\/api\\/preview\\/([^/]+)/);
    if (!match) return '';
    try { return decodeURIComponent(match[1]); } catch (e) { return match[1]; }
  }
  var token = previewToken();
  var hosted = Boolean(token);
  var ns = 'lurk-app:' + (token || location.pathname || 'local');
  var sessionKey = ns + ':session';
  function readJson(key, fallback){
    try { var raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; } catch (e) { return fallback; }
  }
  function writeJson(key, value){
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
  }
  function uid(){ return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function sessionToken(){
    try { return localStorage.getItem(sessionKey) || ''; } catch (e) { return ''; }
  }
  function setSessionToken(value){
    try { if (value) localStorage.setItem(sessionKey, value); else localStorage.removeItem(sessionKey); } catch (e) {}
  }
  function api(method, path, body){
    var headers = { 'Accept': 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    var bearer = sessionToken();
    if (bearer) headers.Authorization = 'Bearer ' + bearer;
    return fetch('/api/app/' + encodeURIComponent(token) + path, {
      method: method,
      headers: headers,
      credentials: 'omit',
      body: body === undefined ? undefined : JSON.stringify(body)
    }).then(function(res){
      return res.json().catch(function(){ return {}; }).then(function(data){
        if (!res.ok) {
          var err = new Error((data && data.error) || ('Request failed (' + res.status + ')'));
          err.status = res.status;
          throw err;
        }
        return data;
      });
    });
  }
  function localDb(collection){
    return readJson(ns + ':db:' + collection, []);
  }
  function saveLocalDb(collection, rows){
    writeJson(ns + ':db:' + collection, rows);
  }
  function matches(row, query){
    if (!query) return true;
    for (var key in query) {
      if (!Object.prototype.hasOwnProperty.call(query, key) || key === 'limit') continue;
      if (String(row[key]) !== String(query[key])) return false;
    }
    return true;
  }
  function hashPassword(password, salt){
    var text = salt + ':' + password;
    var h = 2166136261;
    for (var i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(16);
  }
  var localAuth = {
    users: function(){ return readJson(ns + ':users', []); },
    saveUsers: function(users){ writeJson(ns + ':users', users); },
    current: function(){ return readJson(ns + ':user', null); }
  };
  window.LurkApp = {
    __lurkHosted: hosted,
    token: token,
    db: {
      list: function(collection, query){
        if (hosted) {
          var params = new URLSearchParams();
          if (query) Object.keys(query).forEach(function(key){ if (query[key] !== undefined && query[key] !== null) params.set(key, String(query[key])); });
          var suffix = params.toString() ? ('?' + params.toString()) : '';
          return api('GET', '/db/' + encodeURIComponent(collection) + suffix).then(function(data){ return data.records || []; });
        }
        var rows = localDb(collection).filter(function(row){ return matches(row, query); });
        var limit = query && query.limit ? Number(query.limit) : rows.length;
        return Promise.resolve(rows.slice(0, limit));
      },
      get: function(collection, id){
        if (hosted) return api('GET', '/db/' + encodeURIComponent(collection) + '/' + encodeURIComponent(id)).then(function(data){ return data.record; });
        var found = localDb(collection).filter(function(row){ return String(row.id) === String(id); })[0] || null;
        return Promise.resolve(found);
      },
      create: function(collection, item){
        if (hosted) return api('POST', '/db/' + encodeURIComponent(collection), item || {}).then(function(data){ return data.record; });
        var now = Date.now();
        var record = Object.assign({}, item || {}, { id: uid(), createdAt: now, updatedAt: now });
        var rows = localDb(collection); rows.push(record); saveLocalDb(collection, rows);
        return Promise.resolve(record);
      },
      update: function(collection, id, patch){
        if (hosted) return api('PATCH', '/db/' + encodeURIComponent(collection) + '/' + encodeURIComponent(id), patch || {}).then(function(data){ return data.record; });
        var rows = localDb(collection);
        var next = null;
        rows = rows.map(function(row){
          if (String(row.id) !== String(id)) return row;
          next = Object.assign({}, row, patch || {}, { id: row.id, createdAt: row.createdAt, updatedAt: Date.now() });
          return next;
        });
        saveLocalDb(collection, rows);
        return Promise.resolve(next);
      },
      remove: function(collection, id){
        if (hosted) return api('DELETE', '/db/' + encodeURIComponent(collection) + '/' + encodeURIComponent(id)).then(function(){ return true; });
        saveLocalDb(collection, localDb(collection).filter(function(row){ return String(row.id) !== String(id); }));
        return Promise.resolve(true);
      }
    },
    kv: {
      get: function(key){
        if (hosted) return api('GET', '/kv/' + encodeURIComponent(key)).then(function(data){ return data.value; }).catch(function(err){ if (err && err.status === 404) return null; throw err; });
        var store = readJson(ns + ':kv', {});
        return Promise.resolve(Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null);
      },
      set: function(key, value){
        if (hosted) return api('PUT', '/kv/' + encodeURIComponent(key), { value: value }).then(function(data){ return data.value; });
        var store = readJson(ns + ':kv', {}); store[key] = value; writeJson(ns + ':kv', store);
        return Promise.resolve(value);
      },
      del: function(key){
        if (hosted) return api('DELETE', '/kv/' + encodeURIComponent(key)).then(function(){ return true; }).catch(function(err){ if (err && err.status === 404) return false; throw err; });
        var store = readJson(ns + ':kv', {}); var had = Object.prototype.hasOwnProperty.call(store, key); delete store[key]; writeJson(ns + ':kv', store);
        return Promise.resolve(had);
      }
    },
    auth: {
      register: function(profile){
        profile = profile || {};
        if (hosted) return api('POST', '/auth/register', profile).then(function(data){ setSessionToken(data.token); return data.user; });
        var users = localAuth.users();
        var email = profile.email ? String(profile.email).trim().toLowerCase() : '';
        var username = profile.username ? String(profile.username).trim() : '';
        if (!email && !username) return Promise.reject(new Error('Email or username is required.'));
        if (!profile.password || String(profile.password).length < 8) return Promise.reject(new Error('Password must be at least 8 characters.'));
        if (users.some(function(user){ return (email && user.email === email) || (username && user.username === username); })) {
          return Promise.reject(new Error('That account already exists.'));
        }
        var salt = uid();
        var user = { id: uid(), email: email || null, username: username || null, salt: salt, passwordHash: hashPassword(String(profile.password), salt), createdAt: Date.now() };
        users.push(user); localAuth.saveUsers(users);
        var publicUser = { id: user.id, email: user.email, username: user.username, createdAt: user.createdAt };
        writeJson(ns + ':user', publicUser); setSessionToken('local-' + user.id);
        return Promise.resolve(publicUser);
      },
      login: function(profile){
        profile = profile || {};
        if (hosted) return api('POST', '/auth/login', profile).then(function(data){ setSessionToken(data.token); return data.user; });
        var login = String(profile.login || profile.email || profile.username || '').trim();
        var users = localAuth.users();
        var user = users.filter(function(entry){
          return (entry.email && entry.email === login.toLowerCase()) || (entry.username && entry.username === login);
        })[0];
        if (!user || user.passwordHash !== hashPassword(String(profile.password || ''), user.salt)) {
          return Promise.reject(new Error('Email, username, or password is incorrect.'));
        }
        var publicUser = { id: user.id, email: user.email, username: user.username, createdAt: user.createdAt };
        writeJson(ns + ':user', publicUser); setSessionToken('local-' + user.id);
        return Promise.resolve(publicUser);
      },
      me: function(){
        if (hosted) {
          if (!sessionToken()) return Promise.resolve(null);
          return api('GET', '/auth/me').then(function(data){ return data.user || null; }).catch(function(){ setSessionToken(''); return null; });
        }
        return Promise.resolve(localAuth.current());
      },
      logout: function(){
        if (hosted) {
          return api('POST', '/auth/logout', {}).catch(function(){ return { ok: true }; }).then(function(){ setSessionToken(''); return true; });
        }
        try { localStorage.removeItem(ns + ':user'); } catch (e) {}
        setSessionToken('');
        return Promise.resolve(true);
      }
    },
    secrets: {
      list: function(){
        if (!hosted) return Promise.resolve([]);
        return api('GET', '/secrets').then(function(data){ return data.secrets || []; });
      },
      fetch: function(secretName, url, header){
        if (!hosted) return Promise.reject(new Error('Secrets are only available in the hosted preview.'));
        return api('POST', '/secrets/fetch', { secretName: secretName, url: url, header: header || 'Authorization' });
      }
    }
  };
})();`;

const ERROR_RUNTIME = `(function(){
  if (window.__lurkPreviewRuntime) return;
  window.__lurkPreviewRuntime = true;
  function send(payload){
    try { parent.postMessage(Object.assign({ source: 'lurk-preview' }, payload), '*'); } catch (e) {}
  }
  window.addEventListener('error', function(event){
    var err = event.error;
    send({
      type: 'error',
      message: event.message || (err && err.message) || 'Script error',
      stack: err && err.stack ? String(err.stack) : '',
      filename: event.filename || '',
      lineno: event.lineno || 0,
      colno: event.colno || 0
    });
  });
  window.addEventListener('unhandledrejection', function(event){
    var reason = event.reason;
    send({
      type: 'error',
      message: reason && reason.message ? String(reason.message) : String(reason || 'Unhandled promise rejection'),
      stack: reason && reason.stack ? String(reason.stack) : ''
    });
  });
  var originalError = console.error;
  console.error = function(){
    try { originalError.apply(console, arguments); } catch (e) {}
    var text = Array.prototype.map.call(arguments, function(item){
      if (item && item.stack) return String(item.stack);
      return String(item);
    }).join(' ');
    send({ type: 'console', level: 'error', text: text.slice(0, 2000) });
  };
  send({ type: 'ready' });
})();`;

const RUNTIME = `${LOCAL_STORAGE_SHIM}\n${LURK_APP_RUNTIME}\n${ERROR_RUNTIME}`;

/** Inject the preview error reporter and LurkApp helper. Saved project files stay unchanged. */
export function injectPreviewRuntime(html: string): string {
  if (!html || html.includes(PREVIEW_RUNTIME_ATTR)) return html;
  const tag = `<script ${PREVIEW_RUNTIME_ATTR}="1">${RUNTIME}</script>`;
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, (open) => `${open}\n${tag}`);
  if (/<\/body\s*>/i.test(html)) return html.replace(/<\/body\s*>/i, `${tag}\n</body>`);
  return `${tag}\n${html}`;
}
