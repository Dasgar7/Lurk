import React from 'react';
import { navigateTo } from '../auth/routing';

interface SiteFooterProps {
  className?: string;
}

function go(event: React.MouseEvent<HTMLAnchorElement>, path: string): void {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
  event.preventDefault();
  navigateTo(path);
}

export const SiteFooter: React.FC<SiteFooterProps> = ({ className }) => (
  <footer className={`site-footer${className ? ` ${className}` : ''}`}>
    <a href="/privacy" onClick={(event) => go(event, '/privacy')}>
      Privacy Policy
    </a>
    <span aria-hidden="true">·</span>
    <a href="/terms" onClick={(event) => go(event, '/terms')}>
      Terms of Service
    </a>
  </footer>
);

export default SiteFooter;
