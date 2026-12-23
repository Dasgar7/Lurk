export const PREVIEW_RUNTIME_ATTR = 'data-lurk-preview-runtime';

const RUNTIME = `(function(){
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

/** Inject a tiny error reporter into preview HTML. The saved project file is unchanged. */
export function injectPreviewRuntime(html: string): string {
  if (!html || html.includes(PREVIEW_RUNTIME_ATTR)) return html;
  const tag = `<script ${PREVIEW_RUNTIME_ATTR}="1">${RUNTIME}</script>`;
  if (/<\/body\s*>/i.test(html)) return html.replace(/<\/body\s*>/i, `${tag}\n</body>`);
  return `${html}\n${tag}`;
}
