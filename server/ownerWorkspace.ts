import type { Express, Request, Response } from 'express';
import { getUser } from './auth';
import {
  inspectProjectBackend,
  deleteKv,
  deleteRecord,
  ProjectBackendError,
  resetProjectBackend,
} from './projectBackend';
import { deleteProjectSecret, listProjectSecrets, setProjectSecret } from './projectSecrets';
import {
  ensurePreviewToken,
  listProjectVersions,
  loadProject,
  restoreProjectVersion,
  type LurkProject,
} from './projects';

function previewWithPath(uid: string, project: LurkProject): LurkProject & { previewPath: string } {
  const token = ensurePreviewToken(uid, project);
  return { ...project, previewPath: `/api/preview/${encodeURIComponent(token)}/index.html` };
}

function requireOwnerProject(req: Request, res: Response): { uid: string; project: LurkProject } | null {
  const user = getUser(req, res);
  if (user.kind !== 'user') {
    res.status(401).json({ error: 'Sign in to manage this project.' });
    return null;
  }
  const project = loadProject(user.id, String(req.params.id || ''));
  if (!project) {
    res.status(404).json({ error: 'Project not found.' });
    return null;
  }
  return { uid: user.id, project };
}

function sendBackendError(res: Response, error: unknown): void {
  if (error instanceof ProjectBackendError) {
    res.status(error.status).json({ error: error.message });
    return;
  }
  res.status(500).json({ error: 'The app backend could not complete that request.' });
}

export function registerOwnerWorkspaceRoutes(app: Express): void {
  app.get('/api/projects/:id/versions', (req: Request, res: Response) => {
    const owned = requireOwnerProject(req, res);
    if (!owned) return;
    res.setHeader('Cache-Control', 'no-store');
    res.json({ versions: listProjectVersions(owned.uid, owned.project.id) });
  });

  app.post('/api/projects/:id/versions/:versionId/restore', (req: Request, res: Response) => {
    const owned = requireOwnerProject(req, res);
    if (!owned) return;
    const versionId = String(req.params.versionId || '').trim();
    if (!versionId) {
      res.status(400).json({ error: 'A version id is required.' });
      return;
    }
    const restored = restoreProjectVersion(owned.uid, owned.project, versionId);
    if (!restored) {
      res.status(404).json({ error: 'That checkpoint was not found.' });
      return;
    }
    res.json({
      project: previewWithPath(owned.uid, restored.project),
      versions: restored.versions,
    });
  });

  app.get('/api/projects/:id/backend', (req: Request, res: Response) => {
    const owned = requireOwnerProject(req, res);
    if (!owned) return;
    res.setHeader('Cache-Control', 'no-store');
    res.json(inspectProjectBackend(owned.uid, owned.project.id));
  });

  app.delete('/api/projects/:id/backend/collections/:collection/:recordId', async (req: Request, res: Response) => {
    const owned = requireOwnerProject(req, res);
    if (!owned) return;
    try {
      await deleteRecord(owned.uid, owned.project.id, String(req.params.collection || ''), String(req.params.recordId || ''));
      res.json({ ok: true, backend: inspectProjectBackend(owned.uid, owned.project.id) });
    } catch (error) {
      sendBackendError(res, error);
    }
  });

  app.delete('/api/projects/:id/backend/kv/:key', async (req: Request, res: Response) => {
    const owned = requireOwnerProject(req, res);
    if (!owned) return;
    try {
      await deleteKv(owned.uid, owned.project.id, decodeURIComponent(String(req.params.key || '')));
      res.json({ ok: true, backend: inspectProjectBackend(owned.uid, owned.project.id) });
    } catch (error) {
      sendBackendError(res, error);
    }
  });

  app.get('/api/projects/:id/secrets', (req: Request, res: Response) => {
    const owned = requireOwnerProject(req, res);
    if (!owned) return;
    res.setHeader('Cache-Control', 'no-store');
    res.json({ secrets: listProjectSecrets(owned.uid, owned.project.id) });
  });

  app.put('/api/projects/:id/secrets/:name', (req: Request, res: Response) => {
    const owned = requireOwnerProject(req, res);
    if (!owned) return;
    try {
      const secret = setProjectSecret(owned.uid, owned.project.id, req.params.name, req.body?.value);
      res.json({ secret, secrets: listProjectSecrets(owned.uid, owned.project.id) });
    } catch (error) {
      sendBackendError(res, error);
    }
  });

  app.delete('/api/projects/:id/secrets/:name', (req: Request, res: Response) => {
    const owned = requireOwnerProject(req, res);
    if (!owned) return;
    try {
      deleteProjectSecret(owned.uid, owned.project.id, req.params.name);
      res.json({ ok: true, secrets: listProjectSecrets(owned.uid, owned.project.id) });
    } catch (error) {
      sendBackendError(res, error);
    }
  });

  app.post('/api/projects/:id/backend/reset', async (req: Request, res: Response) => {
    const owned = requireOwnerProject(req, res);
    if (!owned) return;
    try {
      await resetProjectBackend(owned.uid, owned.project.id);
      res.json({ ok: true, backend: inspectProjectBackend(owned.uid, owned.project.id) });
    } catch (error) {
      sendBackendError(res, error);
    }
  });
}
