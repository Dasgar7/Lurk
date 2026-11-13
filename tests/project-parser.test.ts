import { describe, it, expect } from 'vitest';
import {
  normalizeAssetPath,
  inferAssetMimeType,
  buildPreviewSrcDoc,
} from '../src/utils/previewCompiler';
import { ProjectFile } from '../src/types/lurk';

describe('Project File Normalization & Preview Compiler', () => {
  describe('normalizeAssetPath', () => {
    it('strips leading slashes and dot-slashes', () => {
      expect(normalizeAssetPath('./src/App.tsx')).toBe('src/App.tsx');
      expect(normalizeAssetPath('/index.html')).toBe('index.html');
      expect(normalizeAssetPath('././public/logo.png')).toBe('public/logo.png');
    });

    it('strips query strings and hash anchors', () => {
      expect(normalizeAssetPath('assets/style.css?v=123')).toBe('assets/style.css');
      expect(normalizeAssetPath('index.html#main-heading')).toBe('index.html');
    });
  });

  describe('inferAssetMimeType', () => {
    it('infers correct image mime types', () => {
      expect(inferAssetMimeType('icon.png')).toBe('image/png');
      expect(inferAssetMimeType('photo.jpg')).toBe('image/jpeg');
      expect(inferAssetMimeType('photo.jpeg')).toBe('image/jpeg');
      expect(inferAssetMimeType('banner.webp')).toBe('image/webp');
      expect(inferAssetMimeType('vector.svg')).toBe('image/svg+xml');
    });

    it('infers audio and media mime types', () => {
      expect(inferAssetMimeType('sound.mp3')).toBe('audio/mpeg');
      expect(inferAssetMimeType('effect.wav')).toBe('audio/wav');
      expect(inferAssetMimeType('video.mp4')).toBe('video/mp4');
    });
  });

  describe('buildPreviewSrcDoc', () => {
    it('compiles HTML and injects CSS and JS files into iframe srcDoc', () => {
      const files: ProjectFile[] = [
        {
          path: 'index.html',
          language: 'html',
          content: '<!DOCTYPE html><html><head></head><body><h1>Hello Lurk</h1></body></html>',
          updatedAt: Date.now(),
        },
        {
          path: 'style.css',
          language: 'css',
          content: 'body { background: #000; color: #fff; }',
          updatedAt: Date.now(),
        },
        {
          path: 'main.js',
          language: 'javascript',
          content: 'console.log("App loaded");',
          updatedAt: Date.now(),
        },
      ];

      const srcDoc = buildPreviewSrcDoc(files, 'test-project');
      expect(srcDoc).toContain('Hello Lurk');
      expect(srcDoc).toContain('body { background: #000; color: #fff; }');
      expect(srcDoc).toContain('App loaded');
    });

    it('returns building placeholder if no HTML file exists', () => {
      const files: ProjectFile[] = [
        {
          path: 'README.md',
          language: 'markdown',
          content: '# Project docs',
          updatedAt: Date.now(),
        },
      ];

      const srcDoc = buildPreviewSrcDoc(files, 'test-project');
      expect(srcDoc).toContain('Building… see Chat');
    });
  });
});
