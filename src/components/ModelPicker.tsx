import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface ModelOption {
  id: string;
  label: string;
  provider: string;
  tag: string;
}

let cachedModels: ModelOption[] | null = null;

export function useModelList(): ModelOption[] {
  const [models, setModels] = useState<ModelOption[]>(cachedModels || [{ id: 'claude-opus-5-6', label: 'Claude Opus 5.6', provider: 'Anthropic', tag: 'Default builder' }]);
  useEffect(() => {
    if (cachedModels) return;
    let alive = true;
    fetch('/api/models')
      .then((r) => r.json())
      .then((data) => {
        if (!alive) return;
        const list: ModelOption[] = Array.isArray(data?.models) && data.models.length ? data.models : [];
        if (list.length) {
          cachedModels = list;
          setModels(list);
        }
      })
      .catch(() => {
        // Keep Claude Opus 5.6 as the default builder fallback.
      });
    return () => {
      alive = false;
    };
  }, []);
  return models;
}

export const DEFAULT_MODEL = 'claude-opus-5-6';

export function modelLogo(m: { id: string; label: string }): string {
  const key = `${m.id} ${m.label}`.toLowerCase();
  if (key.includes('gnx')) return '/genex-swirl.png';
  if (key.includes('gpt') || key.includes('openai')) return '/logos/openai.svg';
  if (key.includes('llama') || key.includes('meta')) return '/logos/meta.svg';
  if (key.includes('deepseek')) return '/logos/deepseek-color.svg';
  if (key.includes('mistral')) return '/logos/mistral-color.svg';
  if (key.includes('glm') || key.includes('z-ai') || key.includes('zhipu')) return '/logos/zhipu-color.svg';
  if (key.includes('kimi') || key.includes('moonshot')) return '/logos/kimi-color.svg';
  if (key.includes('minimax')) return '/logos/minimax-color.svg';
  if (key.includes('qwen')) return '/logos/qwen-color.svg';
  if (key.includes('gemini')) return '/logos/googlegemini.svg';
  if (key.includes('claude') || key.includes('anthropic') || key.includes('opus')) return '/logos/anthropic.svg';
  if (key.includes('nemotron') || key.includes('nvidia')) return '/logos/nvidia.svg';
  return '/genex-swirl.png';
}

export function readStoredModel(): string {
  try {
    return localStorage.getItem('lurk_model') || DEFAULT_MODEL;
  } catch {
    return DEFAULT_MODEL;
  }
}

export function storeModel(id: string): void {
  try {
    localStorage.setItem('lurk_model', id);
  } catch {
    // ignore storage errors
  }
}

interface ModelPickerProps {
  model: string;
  onChange: (id: string) => void;
  compact?: boolean;
}

export const ModelPicker: React.FC<ModelPickerProps> = ({ model, onChange, compact }) => {
  const models = useModelList();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
    };
  }, [open]);

  const current = models.find((m) => m.id === model) || models[0];

  return (
    <div className={`model-picker ${compact ? 'compact' : ''} ${open ? 'open' : ''}`} ref={rootRef}>
      <button
        type="button"
        className="model-picker-btn"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Model: ${current.label}`}
      >
        <img src={modelLogo(current)} alt="" className="model-logo" width={16} height={16} />
        <span className="model-picker-name">{current.label}</span>
        <ChevronDown size={14} className="model-picker-chev" />
      </button>
      {open && <div className="model-picker-backdrop" onClick={() => setOpen(false)} aria-hidden="true" />}
      {open && (
        <div className="model-picker-menu" role="listbox" aria-label="Choose a model">
          <div className="model-picker-handle" aria-hidden="true" />
          <div className="model-picker-title">Choose a model</div>
          {models.map((m) => (
            <button
              key={m.id}
              type="button"
              role="option"
              aria-selected={m.id === current.id}
              className={`model-picker-item ${m.id === current.id ? 'selected' : ''}`}
              onClick={() => {
                onChange(m.id);
                storeModel(m.id);
                setOpen(false);
              }}
            >
              <span className="model-picker-item-main">
                <img src={modelLogo(m)} alt="" className="model-logo" width={18} height={18} />
                <strong>{m.label}</strong>
              </span>
              {m.id === current.id && <Check size={16} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
