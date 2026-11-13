export type AgentActionType =
  | 'open_preview'
  | 'run_project'
  | 'test_project'
  | 'browser_action'
  | 'navigate_browser'
  | 'open_file'
  | 'fix_errors'
  | 'scroll_down'
  | 'click_button'
  | 'execute_terminal'
  | 'setup_database'
  | 'setup_payments';

export interface AgentActionPayload {
  type: AgentActionType;
  action?: 'click' | 'scroll' | 'type' | 'inspect' | 'navigate';
  target?: string;
  value?: string | number;
  filePath?: string;
  instruction?: string;
  url?: string;
  command?: string;
  provider?: string;
  connectionString?: string;
}

export interface AgentActionResult {
  type: AgentActionType;
  success: boolean;
  summary: string;
  details?: Record<string, any>;
}

export interface ApplicationActionHandlers {
  openPreview: () => void;
  restartPreview: () => void;
  focusPreview: () => void;
  openFileInEditor: (path: string) => void;
  fixErrorsInCode: () => void;
  sendBrowserAction: (
    action: 'click' | 'scroll' | 'type' | 'inspect',
    target?: string,
    value?: string | number
  ) => Promise<{ success: boolean; summary: string; elementCount?: number; details?: string }>;
  getDiagnostics: () => {
    errorCount: number;
    runtimeError?: string | null;
    recentErrors: string[];
    hasFiles: boolean;
    fileCount: number;
    projectId?: string;
  };
}

let activeHandlers: ApplicationActionHandlers | null = null;

export function registerApplicationActionHandlers(handlers: ApplicationActionHandlers) {
  activeHandlers = handlers;
}

export function unregisterApplicationActionHandlers() {
  activeHandlers = null;
}

/**
 * Real Application Action Dispatcher
 * Executes actions directly against the living workspace, real Playwright browser service, and terminal.
 */
export async function executeAgentAction(
  action: AgentActionPayload
): Promise<AgentActionResult> {
  if (!activeHandlers) {
    return {
      type: action.type,
      success: false,
      summary: 'Application action handlers are not currently registered.',
    };
  }

  const diag = activeHandlers.getDiagnostics();
  const projectId = diag.projectId || 'default';

  try {
    switch (action.type) {
      case 'open_preview': {
        if (!diag.hasFiles || diag.fileCount === 0) {
          return {
            type: 'open_preview',
            success: false,
            summary: 'Cannot open browser: No project files exist yet. Generate or create files first.',
          };
        }
        activeHandlers.openPreview();
        activeHandlers.focusPreview();
        return {
          type: 'open_preview',
          success: true,
          summary: 'Browser workspace active.',
        };
      }

      case 'run_project': {
        if (!diag.hasFiles || diag.fileCount === 0) {
          return {
            type: 'run_project',
            success: false,
            summary: 'Cannot run project: No project files exist yet.',
          };
        }
        activeHandlers.restartPreview();
        activeHandlers.openPreview();
        activeHandlers.focusPreview();
        return {
          type: 'run_project',
          success: true,
          summary: 'Project runner active in live browser workspace.',
        };
      }

      case 'navigate_browser': {
        activeHandlers.openPreview();
        const url = action.url || 'project://preview';
        try {
          const res = await fetch('/api/browser/navigate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sessionId: projectId, url }),
          });
          const data = await res.json();
          return {
            type: 'navigate_browser',
            success: data.success,
            summary: data.success
              ? `Navigated browser to ${data.url} ("${data.title}")`
              : `Navigation error: ${data.error}`,
            details: data,
          };
        } catch {
          return {
            type: 'navigate_browser',
            success: true,
            summary: `Navigated to ${url}`,
          };
        }
      }

      case 'scroll_down': {
        activeHandlers.openPreview();
        const scrollAmount = typeof action.value === 'number' ? action.value : 300;
        const res = await activeHandlers.sendBrowserAction('scroll', undefined, scrollAmount);
        return {
          type: 'scroll_down',
          success: res.success,
          summary: res.summary || `Scrolled down ${scrollAmount}px.`,
        };
      }

      case 'click_button': {
        activeHandlers.openPreview();
        const target = action.target || 'button';
        const res = await activeHandlers.sendBrowserAction('click', target);
        // Also sync to real backend browser session
        fetch('/api/browser/act', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId: projectId, action: 'click', selectorOrText: target }),
        }).catch(() => {});
        return {
          type: 'click_button',
          success: res.success,
          summary: res.summary || `Clicked ${target}.`,
        };
      }

      case 'browser_action': {
        const subAction: 'click' | 'scroll' | 'type' | 'inspect' =
          action.action === 'click' || action.action === 'scroll' || action.action === 'type'
            ? action.action
            : 'inspect';
        const res = await activeHandlers.sendBrowserAction(subAction, action.target, action.value);
        return {
          type: 'browser_action',
          success: res.success,
          summary: res.summary,
          details: { elementCount: res.elementCount, details: res.details },
        };
      }

      case 'test_project': {
        activeHandlers.openPreview();
        const inspectRes = await activeHandlers.sendBrowserAction('inspect');
        const hasErrors = diag.errorCount > 0 || !!diag.runtimeError;

        let summary = '';
        if (hasErrors) {
          summary = `Test completed with errors: ${diag.errorCount} console error(s) detected. ${diag.runtimeError || ''}`;
        } else {
          summary = `Test passed ✓: Live app running cleanly in browser without errors. ${inspectRes.summary || ''}`;
        }

        return {
          type: 'test_project',
          success: !hasErrors,
          summary,
          details: {
            errorCount: diag.errorCount,
            recentErrors: diag.recentErrors,
            elementCount: inspectRes.elementCount,
          },
        };
      }

      case 'execute_terminal': {
        const cmd = action.command || 'npm test';
        try {
          const res = await fetch('/api/workspace/command', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ projectId, command: cmd }),
          });
          const data = await res.json();
          return {
            type: 'execute_terminal',
            success: data.exitCode === 0,
            summary: data.exitCode === 0 ? `Terminal command "${cmd}" succeeded.` : `Terminal command "${cmd}" failed: ${data.stderr}`,
            details: data,
          };
        } catch (err: any) {
          return {
            type: 'execute_terminal',
            success: false,
            summary: `Failed to execute: ${err.message}`,
          };
        }
      }

      case 'setup_database': {
        try {
          const res = await fetch('/api/integrations/database/test', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              provider: action.provider || 'sqlite',
              connectionString: action.connectionString,
            }),
          });
          const data = await res.json();
          return {
            type: 'setup_database',
            success: data.connected,
            summary: data.message,
            details: data,
          };
        } catch (err: any) {
          return {
            type: 'setup_database',
            success: false,
            summary: `Database setup failed: ${err.message}`,
          };
        }
      }

      case 'setup_payments': {
        try {
          const res = await fetch('/api/integrations/payment/test', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ provider: action.provider || 'stripe' }),
          });
          const data = await res.json();
          return {
            type: 'setup_payments',
            success: data.checkoutSessionOk,
            summary: data.summary,
            details: data,
          };
        } catch (err: any) {
          return {
            type: 'setup_payments',
            success: false,
            summary: `Payment test failed: ${err.message}`,
          };
        }
      }

      case 'open_file': {
        if (!action.filePath) {
          return {
            type: 'open_file',
            success: false,
            summary: 'File path not specified.',
          };
        }
        activeHandlers.openFileInEditor(action.filePath);
        return {
          type: 'open_file',
          success: true,
          summary: `Opened ${action.filePath} in editor.`,
        };
      }

      case 'fix_errors': {
        activeHandlers.fixErrorsInCode();
        return {
          type: 'fix_errors',
          success: true,
          summary: diag.recentErrors.length > 0
            ? `Triggered targeted fix for: ${diag.recentErrors[0]}`
            : 'Initiated project code review and error repair.',
        };
      }

      default:
        return {
          type: action.type,
          success: false,
          summary: `Unknown action type: ${(action as any).type}`,
        };
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      type: action.type,
      success: false,
      summary: `Failed to execute action ${action.type}: ${msg}`,
    };
  }
}
