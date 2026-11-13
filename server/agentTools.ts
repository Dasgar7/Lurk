import { browserService, BrowserSnapshot } from './browserService';
import { workspaceService, WorkspaceCommandResult } from './workspaceService';
import { databaseManager, DatabaseTestResult, SchemaRecommendation } from './databaseAdapter';
import { paymentManager, PaymentFlowTestResult } from './paymentAdapter';

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, any>;
}

export interface ToolExecutionResult {
  tool: string;
  success: boolean;
  summary: string;
  data?: any;
  error?: string;
}

export const AGENT_TOOLS: ToolDefinition[] = [
  {
    name: 'browser_navigate',
    description: 'Navigate the real browser session to a URL, route, or the current project preview.',
    parameters: {
      url: { type: 'string', description: 'The destination URL or project://preview' },
      device: { type: 'string', enum: ['desktop', 'mobile', 'tablet'], description: 'Target viewport device' },
    },
  },
  {
    name: 'browser_inspect',
    description: 'Inspect the live rendered page, extracting accessible elements, forms, buttons, and console errors.',
    parameters: {
      includeScreenshot: { type: 'boolean', description: 'Whether to include a base64 visual screenshot' },
    },
  },
  {
    name: 'browser_click',
    description: 'Click an interactive button, link, or element using selector or visible text.',
    parameters: {
      selectorOrText: { type: 'string', description: 'CSS selector, button label, or text content' },
    },
  },
  {
    name: 'browser_type',
    description: 'Type text into an input field, search box, or form element.',
    parameters: {
      selector: { type: 'string', description: 'Input selector, placeholder, or name' },
      text: { type: 'string', description: 'The text value to enter' },
    },
  },
  {
    name: 'browser_scroll',
    description: 'Scroll the active browser viewport up or down.',
    parameters: {
      direction: { type: 'string', enum: ['up', 'down'], description: 'Scroll direction' },
      amount: { type: 'number', description: 'Pixels to scroll (default 400)' },
    },
  },
  {
    name: 'browser_screenshot',
    description: 'Capture a high-fidelity visual screenshot of the current browser page.',
    parameters: {},
  },
  {
    name: 'file_read',
    description: 'Read the contents of a project file.',
    parameters: {
      path: { type: 'string', description: 'File path relative to project root' },
    },
  },
  {
    name: 'file_write',
    description: 'Create or update a project file with complete content.',
    parameters: {
      path: { type: 'string', description: 'File path relative to project root' },
      content: { type: 'string', description: 'Complete file code or text' },
    },
  },
  {
    name: 'terminal_exec',
    description: 'Execute a shell command inside the project workspace directory (e.g. npm test, npm install).',
    parameters: {
      command: { type: 'string', description: 'Shell command string' },
      timeoutMs: { type: 'number', description: 'Timeout in ms (default 30000)' },
    },
  },
  {
    name: 'database_setup',
    description: 'Configure and test database connection, generate schemas, and run migrations.',
    parameters: {
      provider: { type: 'string', enum: ['sqlite', 'postgres', 'supabase'], description: 'Database provider' },
      action: { type: 'string', enum: ['recommend', 'test', 'migrate'], description: 'Action to perform' },
      connectionString: { type: 'string', description: 'Optional connection string' },
      schemaSql: { type: 'string', description: 'Optional DDL migration SQL' },
    },
  },
  {
    name: 'payment_setup',
    description: 'Configure payment provider (Stripe or Sandbox), verify webhooks, and test checkout flows.',
    parameters: {
      provider: { type: 'string', enum: ['stripe', 'sandbox'], description: 'Payment provider' },
      secretKey: { type: 'string', description: 'Stripe secret key (sk_test_...)' },
      action: { type: 'string', enum: ['test_flow', 'create_checkout'], description: 'Action to perform' },
    },
  },
];

export async function executeAgentTool(
  toolName: string,
  args: Record<string, any>,
  context: {
    projectId: string;
    projectFiles?: Array<{ path: string; content: string }>;
    previewHtml?: string;
  }
): Promise<ToolExecutionResult> {
  const { projectId } = context;

  try {
    switch (toolName) {
      case 'browser_navigate': {
        const session = await browserService.getOrCreateSession(projectId, args.device || 'desktop');
        if (args.device) {
          await session.setViewport(args.device);
        }
        const url = args.url || 'project://preview';
        const rawHtml = url === 'project://preview' ? context.previewHtml : undefined;
        const res = await session.navigate(url, rawHtml);
        return {
          tool: toolName,
          success: res.success,
          summary: res.success
            ? `Browser navigated to ${res.url} ("${res.title}")`
            : `Failed to navigate to ${url}: ${res.error}`,
          data: res,
          error: res.error,
        };
      }

      case 'browser_inspect': {
        const session = await browserService.getOrCreateSession(projectId);
        const snapshot = await session.getSnapshot(args.includeScreenshot ?? true);
        const errCount = snapshot.consoleErrors.length;
        const netFailures = snapshot.networkFailures.length;
        return {
          tool: toolName,
          success: true,
          summary: `Page "${snapshot.title}" at ${snapshot.url}. Detected ${snapshot.interactiveElements.length} interactive elements, ${errCount} console error(s), and ${netFailures} network failure(s).`,
          data: snapshot,
        };
      }

      case 'browser_click': {
        const session = await browserService.getOrCreateSession(projectId);
        const res = await session.click(args.selectorOrText);
        return {
          tool: toolName,
          success: res.success,
          summary: res.message,
          error: res.success ? undefined : res.message,
        };
      }

      case 'browser_type': {
        const session = await browserService.getOrCreateSession(projectId);
        const res = await session.type(args.selector, args.text || '');
        return {
          tool: toolName,
          success: res.success,
          summary: res.message,
          error: res.success ? undefined : res.message,
        };
      }

      case 'browser_scroll': {
        const session = await browserService.getOrCreateSession(projectId);
        const res = await session.scroll(args.direction || 'down', args.amount || 400);
        return {
          tool: toolName,
          success: res.success,
          summary: res.message,
        };
      }

      case 'browser_screenshot': {
        const session = await browserService.getOrCreateSession(projectId);
        const snapshot = await session.getSnapshot(true);
        return {
          tool: toolName,
          success: !!snapshot.screenshotBase64,
          summary: `Captured visual screenshot of ${snapshot.title} (${snapshot.viewport.width}x${snapshot.viewport.height})`,
          data: { screenshotBase64: snapshot.screenshotBase64, url: snapshot.url, title: snapshot.title },
        };
      }

      case 'file_read': {
        const clean = (args.path || '').replace(/^\/+/, '');
        const found = context.projectFiles?.find((f) => f.path.replace(/^\/+/, '') === clean);
        if (!found) {
          return {
            tool: toolName,
            success: false,
            summary: `File not found: ${args.path}`,
            error: 'Not found',
          };
        }
        return {
          tool: toolName,
          success: true,
          summary: `Read ${clean} (${found.content.length} chars)`,
          data: { path: clean, content: found.content },
        };
      }

      case 'file_write': {
        const clean = (args.path || '').replace(/^\/+/, '');
        workspaceService.writeFile(projectId, clean, args.content || '');
        return {
          tool: toolName,
          success: true,
          summary: `Wrote file ${clean} (${(args.content || '').length} characters)`,
          data: { path: clean, length: (args.content || '').length },
        };
      }

      case 'terminal_exec': {
        // Sync project files first
        if (context.projectFiles) {
          await workspaceService.syncFilesToWorkspace(projectId, context.projectFiles);
        }
        const res = await workspaceService.executeCommand(projectId, args.command, {
          timeoutMs: args.timeoutMs,
        });
        const summary =
          res.exitCode === 0
            ? `Command "${args.command}" succeeded (${res.durationMs}ms)`
            : `Command "${args.command}" failed with exit code ${res.exitCode}`;

        return {
          tool: toolName,
          success: res.exitCode === 0,
          summary,
          data: res,
          error: res.exitCode === 0 ? undefined : res.stderr || res.stdout,
        };
      }

      case 'database_setup': {
        const provider = args.provider || 'sqlite';
        const adapter = databaseManager.getAdapter(provider);
        const action = args.action || 'recommend';

        if (action === 'recommend') {
          const rec = adapter.generateSchema('Web application with users and items');
          return {
            tool: toolName,
            success: true,
            summary: `Generated ${adapter.name} schema with ${rec.tables.length} tables.`,
            data: rec,
          };
        }

        if (action === 'test') {
          const testRes = await adapter.testConnection({
            provider,
            connectionString: args.connectionString,
          });
          return {
            tool: toolName,
            success: testRes.connected,
            summary: testRes.message,
            data: testRes,
            error: testRes.error,
          };
        }

        if (action === 'migrate') {
          const migRes = await adapter.applyMigrations(
            { provider, connectionString: args.connectionString },
            args.schemaSql || ''
          );
          return {
            tool: toolName,
            success: migRes.success,
            summary: migRes.success
              ? `Applied ${migRes.appliedStatements} database migration statements successfully.`
              : `Migration failed: ${migRes.error}`,
            data: migRes,
            error: migRes.error,
          };
        }

        return { tool: toolName, success: false, summary: `Unknown database action: ${action}` };
      }

      case 'payment_setup': {
        const provider = args.provider || 'stripe';
        const adapter = paymentManager.getAdapter(provider);
        const testRes = await adapter.testPaymentFlow({
          provider,
          secretKey: args.secretKey,
        });

        return {
          tool: toolName,
          success: testRes.checkoutSessionOk,
          summary: testRes.summary,
          data: testRes,
        };
      }

      default:
        return {
          tool: toolName,
          success: false,
          summary: `Unrecognized tool: ${toolName}`,
          error: 'Unrecognized tool',
        };
    }
  } catch (err: any) {
    return {
      tool: toolName,
      success: false,
      summary: `Tool error: ${err.message || String(err)}`,
      error: err.message || String(err),
    };
  }
}
