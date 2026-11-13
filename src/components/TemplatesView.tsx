import React from 'react';
import { ArrowRight } from 'lucide-react';
import { ALL_BLUEPRINTS } from '../data/projectBlueprints';
import { TemplateBlueprint } from '../types/lurk';

interface TemplatesViewProps {
  onSelectTemplate: (blueprint: TemplateBlueprint) => void;
}

export const TemplatesView: React.FC<TemplatesViewProps> = ({
  onSelectTemplate,
}) => {
  return (
    <div className="flex-1 overflow-y-auto p-6 sm:p-8 bg-[#09090B]">
      <div className="max-w-5xl mx-auto">
        <header className="pb-6 border-b border-zinc-800/80 mb-6">
          <h1 className="text-2xl font-bold text-white tracking-tight">
            Starter Templates & Game Engines
          </h1>
          <p className="text-sm text-zinc-400 mt-1">
            Launch a full browser project from a curated blueprint and customize it with Lurk.
          </p>
        </header>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {ALL_BLUEPRINTS.map((tpl) => (
            <div
              key={tpl.id}
              className="bg-[#121216] border border-zinc-800/90 hover:border-zinc-700 rounded-xl p-5 flex flex-col justify-between gap-4 transition-colors"
            >
              <div>
                <h3 className="text-base font-semibold text-white">
                  {tpl.name}
                </h3>
                <div className="flex items-center gap-2 text-xs text-zinc-400 mt-1 font-mono tabular-nums">
                  <span>{tpl.type}</span>
                  <span aria-hidden="true">·</span>
                  <span>{tpl.todos.length} build steps</span>
                  <span aria-hidden="true">·</span>
                  <span>{tpl.files.length} source files</span>
                </div>
                <p className="text-xs text-zinc-300 mt-3 leading-relaxed">
                  {tpl.summary}
                </p>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-zinc-800/80">
                <span className="text-xs text-zinc-500 font-mono truncate max-w-[210px]">
                  “{tpl.prompt}”
                </span>
                <button
                  type="button"
                  onClick={() => onSelectTemplate(tpl)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span>Build Template</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
