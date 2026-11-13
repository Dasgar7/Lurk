import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { config } from './config';

export interface WorkspaceCommandResult {
  command: string;
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
}

export interface WorkspaceFile {
  path: string;
  content: string;
  size: number;
  updatedAt: number;
}

const WORKSPACE_BASE_DIR = path.resolve(process.cwd(), '.lurk_workspaces');

// Ensure base workspaces directory exists
if (!fs.existsSync(WORKSPACE_BASE_DIR)) {
  fs.mkdirSync(WORKSPACE_BASE_DIR, { recursive: true });
}

/**
 * Checks whether targetPath is strictly inside or equal to workspaceDir using path.relative.
 * Correctly rejects sibling-prefix directories (e.g. /workspace_sibling).
 */
export function isPathContained(targetPath: string, workspaceDir: string): boolean {
  const rel = path.relative(path.resolve(workspaceDir), path.resolve(targetPath));
  return !rel.startsWith('..') && !path.isAbsolute(rel);
}

// Track active commands per user
const activeUserCommands = new Map<string, number>();

/**
 * Command Allowlist specification
 */
const ALLOWED_BINARIES = new Set([
  'npm',
  'npx',
  'node',
  'ls',
  'cat',
  'head',
  'tail',
  'wc',
  'mkdir',
  'cp',
  'mv',
  'rm',
  'touch',
  'pwd',
  'echo',
  'git',
  'find',
  'test',
]);

const ALLOWED_NPM_SUBCOMMANDS = new Set([
  'install',
  'i',
  'run',
  'test',
  'build',
  'ci',
  'list',
  'ls',
  'init',
  'outdated',
]);

const ALLOWED_NPX_PACKAGES = new Set([
  'vite',
  'tsc',
  'typescript',
  'prettier',
  'eslint',
  'vitest',
  'rimraf',
  'tailwindcss',
]);

/**
 * Simple quote-aware shell command tokenizer
 */
export function tokenizeCommand(cmdStr: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let inQuotes: '"' | "'" | null = null;
  let escaped = false;

  for (let i = 0; i < cmdStr.length; i++) {
    const char = cmdStr[i];

    if (escaped) {
      current += char;
      escaped = false;
      continue;
    }

    if (char === '\\') {
      escaped = true;
      continue;
    }

    if (inQuotes) {
      if (char === inQuotes) {
        inQuotes = null;
      } else {
        current += char;
      }
      continue;
    }

    if (char === '"' || char === "'") {
      inQuotes = char;
      continue;
    }

    if (/\s/.test(char)) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
      continue;
    }

    current += char;
  }

  if (current.length > 0) {
    tokens.push(current);
  }

  return tokens;
}

/**
 * Validates whether a command line is safe under the strict sandboxed allowlist.
 */
export function validateCommandSafety(cmdStr: string): { valid: boolean; safe: boolean; reason?: string; binary?: string; args?: string[] } {
  if (!cmdStr || typeof cmdStr !== 'string') {
    return { valid: false, safe: false, reason: 'Command string must not be empty.' };
  }

  const trimmed = cmdStr.trim();

  // Reject all shell operators, chaining, expansions, and redirections
  const shellOperators = [';', '&&', '||', '|', '`', '$(', '>', '<', '\n', '\r'];
  for (const op of shellOperators) {
    if (trimmed.includes(op)) {
      return { valid: false, safe: false, reason: `Shell operator "${op}" is prohibited in sandboxed workspace.` };
    }
  }

  const tokens = tokenizeCommand(trimmed);
  if (tokens.length === 0) {
    return { valid: false, safe: false, reason: 'Empty command token stream.' };
  }

  const binary = tokens[0].toLowerCase();

  // Check binary allowlist
  if (!ALLOWED_BINARIES.has(binary)) {
    return { valid: false, safe: false, reason: `Command "${binary}" is not in the permitted sandbox allowlist.` };
  }

  const args = tokens.slice(1);

  // Validate arguments against traversal, secret leaks, and root paths
  for (const arg of args) {
    // Traversal check
    if (arg === '..' || arg.includes('../') || arg.includes('/..')) {
      return { valid: false, safe: false, reason: `Argument "${arg}" contains directory traversal ("..").` };
    }

    // Absolute paths starting with root or home
    if (path.isAbsolute(arg) || arg.startsWith('~') || arg.startsWith('/')) {
      return { valid: false, safe: false, reason: `Absolute paths are prohibited in sandbox argument: "${arg}".` };
    }

    // Prevent inspection of any .env file or wildcard (.e*)
    if (/\.env($|\.|\/)/i.test(arg) || /\.e(\*|$)/i.test(arg)) {
      return { valid: false, safe: false, reason: `Access to environment secrets file "${arg}" is prohibited.` };
    }
  }

  // Specialized checks per binary
  if (binary === 'npm') {
    if (args.length > 0) {
      const sub = args[0].toLowerCase();
      if (!ALLOWED_NPM_SUBCOMMANDS.has(sub)) {
        return { valid: false, safe: false, reason: `npm subcommand "${sub}" is not permitted.` };
      }
    }
  } else if (binary === 'npx') {
    if (args.length === 0) {
      return { valid: false, safe: false, reason: 'npx requires a package command name.' };
    }
    const pkg = args[0].toLowerCase();
    if (!ALLOWED_NPX_PACKAGES.has(pkg)) {
      return { valid: false, safe: false, reason: `npx package "${pkg}" is not in the permitted list.` };
    }
  } else if (binary === 'rm') {
    // Prevent rm -rf / or rm -rf *
    for (const arg of args) {
      if (arg === '*' || arg === '.' || arg === './' || arg === '/') {
        return { valid: false, safe: false, reason: 'Destructive wildcard deletion is prohibited.' };
      }
    }
  }

  return { valid: true, safe: true, binary, args };
}

export class WorkspaceService {
  public getProjectDir(projectId: string): string {
    const safeId = projectId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const projectDir = path.resolve(WORKSPACE_BASE_DIR, safeId);
    if (!fs.existsSync(projectDir)) {
      fs.mkdirSync(projectDir, { recursive: true });
    }
    return projectDir;
  }

  /**
   * Sync memory project files to local workspace directory.
   * Path containment is strictly enforced using path.relative.
   */
  public async syncFilesToWorkspace(
    projectId: string,
    files: Array<{ path: string; content: string; encoding?: 'utf8' | 'base64' }>
  ): Promise<string> {
    const projectDir = this.getProjectDir(projectId);

    for (const f of files) {
      if (!f || !f.path) continue;
      const cleanPath = f.path.replace(/^\/+/, '').replace(/^(\.\/)+/, '');
      const fullPath = path.resolve(projectDir, cleanPath);

      // Strict containment check
      if (!isPathContained(fullPath, projectDir)) {
        console.warn(`[Workspace] Rejected file outside workspace root: ${f.path}`);
        continue;
      }

      const dir = path.dirname(fullPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }

      if (f.encoding === 'base64') {
        const buf = Buffer.from(f.content, 'base64');
        await fs.promises.writeFile(fullPath, buf);
      } else {
        await fs.promises.writeFile(fullPath, f.content, 'utf8');
      }
    }

    return projectDir;
  }

  /**
   * Read files from the workspace directory.
   */
  public readWorkspaceFiles(projectId: string): WorkspaceFile[] {
    const projectDir = this.getProjectDir(projectId);
    const results: WorkspaceFile[] = [];

    function scan(dir: string, base: string) {
      if (!fs.existsSync(dir)) return;
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const ent of entries) {
        if (ent.name === 'node_modules' || ent.name === '.git') continue;
        const full = path.join(dir, ent.name);
        const rel = path.join(base, ent.name);

        if (!isPathContained(full, projectDir)) continue;

        if (ent.isDirectory()) {
          scan(full, rel);
        } else {
          try {
            const stat = fs.statSync(full);
            const content = fs.readFileSync(full, 'utf8');
            results.push({
              path: rel,
              content,
              size: stat.size,
              updatedAt: stat.mtimeMs,
            });
          } catch {
            // skip unreadable/binary
          }
        }
      }
    }

    scan(projectDir, '');
    return results;
  }

  /**
   * Write or modify a specific file in the workspace with path traversal protection.
   */
  public writeFile(
    projectId: string,
    relPath: string,
    content: string
  ): { success: boolean; path: string; error?: string } {
    try {
      const projectDir = this.getProjectDir(projectId);
      const clean = relPath.replace(/^\/+/, '').replace(/^(\.\/)+/, '');
      const fullPath = path.resolve(projectDir, clean);

      if (!isPathContained(fullPath, projectDir)) {
        throw new Error('Path cannot escape project workspace root.');
      }

      const dir = path.dirname(fullPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }

      fs.writeFileSync(fullPath, content, 'utf8');
      return { success: true, path: clean };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return { success: false, path: relPath, error: msg };
    }
  }

  /**
   * Execute a shell command inside the project's isolated workspace sandbox.
   * - Enforces command allowlist
   * - Strips dangerous environment variables (no secret leakage)
   * - Enforces concurrent command limits per user
   * - Enforces timeout (max 60s) and output truncation (max 256 KB)
   */
  public async executeCommand(
    projectId: string,
    command: string,
    options: {
      userId?: string;
      timeoutMs?: number;
      env?: Record<string, string>;
    } = {}
  ): Promise<WorkspaceCommandResult> {
    const userKey = options.userId || 'anon_default';
    const activeCount = activeUserCommands.get(userKey) || 0;

    if (activeCount >= config.maxConcurrentCommandsPerUser) {
      return {
        command,
        exitCode: 429,
        stdout: '',
        stderr: `Limit of ${config.maxConcurrentCommandsPerUser} concurrent commands per user reached. Please wait for current command to complete.`,
        durationMs: 0,
      };
    }

    // Safety validation
    const check = validateCommandSafety(command);
    if (!check.valid || !check.binary || !check.args) {
      return {
        command,
        exitCode: 1,
        stdout: '',
        stderr: `Security rejection: ${check.reason || 'Command disallowed'}`,
        durationMs: 0,
      };
    }

    const projectDir = this.getProjectDir(projectId);
    const timeout = Math.min(options.timeoutMs || 30000, config.maxCommandTimeoutMs);
    const t0 = Date.now();

    activeUserCommands.set(userKey, activeCount + 1);

    // Scrubbed environment: only essential system vars, NO API keys
    const scrubbedEnv: NodeJS.ProcessEnv = {
      PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin',
      HOME: projectDir,
      NODE_ENV: 'test',
      LANG: 'en_US.UTF-8',
      ...options.env,
    };

    return new Promise<WorkspaceCommandResult>((resolve) => {
      let stdout = '';
      let stderr = '';
      let timedOut = false;
      const maxBytes = config.maxCommandOutputBytes;

      const child = spawn(check.binary!, check.args!, {
        cwd: projectDir,
        env: scrubbedEnv,
        shell: false, // Prevents shell injection
      });

      const timer = setTimeout(() => {
        timedOut = true;
        child.kill('SIGKILL');
      }, timeout);

      child.stdout?.on('data', (chunk: Buffer) => {
        if (stdout.length < maxBytes) {
          stdout += chunk.toString('utf8');
          if (stdout.length >= maxBytes) {
            stdout = stdout.slice(0, maxBytes) + '\n[Output truncated: exceeded 256 KB limit]';
          }
        }
      });

      child.stderr?.on('data', (chunk: Buffer) => {
        if (stderr.length < maxBytes) {
          stderr += chunk.toString('utf8');
          if (stderr.length >= maxBytes) {
            stderr = stderr.slice(0, maxBytes) + '\n[Error output truncated: exceeded 256 KB limit]';
          }
        }
      });

      child.on('error', (err) => {
        clearTimeout(timer);
        const cur = activeUserCommands.get(userKey) || 1;
        activeUserCommands.set(userKey, Math.max(0, cur - 1));

        resolve({
          command,
          exitCode: 1,
          stdout: stdout.trim(),
          stderr: (stderr ? `${stderr}\n` : '') + `Execution failure: ${err.message}`,
          durationMs: Date.now() - t0,
        });
      });

      child.on('close', (code) => {
        clearTimeout(timer);
        const cur = activeUserCommands.get(userKey) || 1;
        activeUserCommands.set(userKey, Math.max(0, cur - 1));

        const finalExit = timedOut ? 124 : (code ?? 0);
        const errMsg = timedOut
          ? (stderr ? `${stderr}\n` : '') + `Command timed out after ${timeout}ms.`
          : stderr.trim();

        resolve({
          command,
          exitCode: finalExit,
          stdout: stdout.trim(),
          stderr: errMsg,
          durationMs: Date.now() - t0,
        });
      });
    });
  }

  /**
   * Run automated tests for a project
   */
  public async runProjectTests(projectId: string, userId?: string): Promise<{
    passed: boolean;
    output: string;
    durationMs: number;
    testCount?: number;
    failedCount?: number;
  }> {
    const projectDir = this.getProjectDir(projectId);
    const pkgJsonPath = path.join(projectDir, 'package.json');

    let hasTestScript = false;
    if (fs.existsSync(pkgJsonPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
        if (pkg.scripts && pkg.scripts.test) {
          hasTestScript = true;
        }
      } catch {}
    }

    if (hasTestScript) {
      const res = await this.executeCommand(projectId, 'npm test', { userId, timeoutMs: 30000 });
      return {
        passed: res.exitCode === 0,
        output: `${res.stdout}\n${res.stderr}`.trim(),
        durationMs: res.durationMs,
      };
    }

    // Default syntax compilation check via tsc / node
    const res = await this.executeCommand(projectId, 'npx tsc --noEmit', { userId, timeoutMs: 30000 });
    const passed = res.exitCode === 0;

    return {
      passed,
      output: passed ? 'All TypeScript & syntax validations passed ✓' : `${res.stdout}\n${res.stderr}`.trim(),
      durationMs: res.durationMs,
    };
  }
}

export const workspaceService = new WorkspaceService();
