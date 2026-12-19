import React from 'react';
import { createPortal } from 'react-dom';

export interface ModalPortalProps {
  children: React.ReactNode;
  /**
   * Preserves `.theme-adaptive-module` dark-mode & compact-mode CSS scoping
   * via `display: contents` without introducing any layout box or stacking context.
   */
  adaptiveTheme?: boolean;
  dir?: 'rtl' | 'ltr';
}

/**
 * Renders modals directly under `document.body` so they are never clipped or
 * occluded by ancestor stacking contexts, `overflow-hidden`, `z-index`, or
 * CSS `transform` containers (such as sidebars or animated tab wrappers).
 */
export const ModalPortal: React.FC<ModalPortalProps> = ({
  children,
  adaptiveTheme = false,
  dir = 'rtl',
}) => {
  if (typeof document === 'undefined') {
    return null;
  }

  const content = adaptiveTheme ? (
    <div className="theme-adaptive-module contents" dir={dir}>
      {children}
    </div>
  ) : (
    children
  );

  return createPortal(content, document.body);
};
