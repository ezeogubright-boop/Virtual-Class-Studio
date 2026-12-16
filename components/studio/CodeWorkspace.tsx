// components/studio/CodeWorkspace.tsx
'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import {
  ChevronDown,
  ChevronUp,
  Eye,
  Lock,
  Maximize2,
  Minimize2,
  Monitor,
  Play,
  RefreshCw,
  Smartphone,
  Tablet,
  Terminal as TerminalIcon,
  Trash2,
  X,
} from 'lucide-react';
import type { CursorUpdate, ProjectFileItem, TerminalLogEntry } from './types';

interface CodeWorkspaceProps {
  files: ProjectFileItem[];
  activePath: string;
  openTabs: string[];
  canEdit: boolean;
  isInstructor: boolean;
  instructorName?: string;
  mobilePane?: 'code' | 'preview' | 'terminal' | 'all';
  remoteCursor: CursorUpdate | null;
  remoteScrollTop: number;
  previewRevision: number;
  terminalLogs: TerminalLogEntry[];
  terminalCwd?: string;
  onSelectTab: (path: string) => void;
  onCloseTab: (path: string) => void;
  onCodeChange: (path: string, content: string) => void;
  onCursorChange: (cursor: CursorUpdate) => void;
  onScrollChange: (scrollTop: number) => void;
  onRunCode: () => Promise<void>;
  onRunTerminalCommand: (cmd: string) => Promise<void>;
  onClearTerminal: () => void;
  onAppendPreviewLog: (level: 'info' | 'warn' | 'error' | 'stdout', text: string) => void;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeRefPath(rawRef: string): string {
  return rawRef
    .split('?')[0]
    .split('#')[0]
    .replace(/^\.?\//, '');
}

export function CodeWorkspace({
  files,
  activePath,
  openTabs,
  canEdit,
  isInstructor,
  instructorName = 'Instructor',
  mobilePane = 'all',
  remoteCursor,
  remoteScrollTop,
  previewRevision,
  terminalLogs,
  terminalCwd = '',
  onSelectTab,
  onCloseTab,
  onCodeChange,
  onCursorChange,
  onScrollChange,
  onRunCode,
  onRunTerminalCommand,
  onClearTerminal,
  onAppendPreviewLog,
}: CodeWorkspaceProps) {
  const [showPreview, setShowPreview] = useState(true);
  const [showTerminal, setShowTerminal] = useState(true);
  const [terminalExpanded, setTerminalExpanded] = useState(false);
  const [previewFullscreen, setPreviewFullscreen] = useState(false);
  const [viewportMode, setViewportMode] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const [followInstructor, setFollowInstructor] = useState(true);
  const [terminalCmd, setTerminalCmd] = useState('');
  const [runningCmd, setRunningCmd] = useState(false);
  const [cmdHistory, setCmdHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState<number>(-1);
  const [manualReloadKey, setManualReloadKey] = useState(0);
  const [debouncedFiles, setDebouncedFiles] = useState<ProjectFileItem[]>(files);

  const editorRef = useRef<Parameters<OnMount>[0] | null>(null);
  const monacoRef = useRef<Parameters<OnMount>[1] | null>(null);
  const decorationsRef = useRef<string[]>([]);
  const terminalScrollRef = useRef<HTMLDivElement | null>(null);
  const terminalInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedFiles(files);
    }, 180);
    return () => clearTimeout(timer);
  }, [files]);

  // Auto-scroll terminal to newest entry
  useEffect(() => {
    if (terminalScrollRef.current) {
      terminalScrollRef.current.scrollTop = terminalScrollRef.current.scrollHeight;
    }
  }, [terminalLogs]);

  const activeFile = files.find((f) => f.path === activePath && !f.isFolder);

  const webOrMdPreview = useMemo(() => {
    const activeDoc = debouncedFiles.find((f) => f.path === activePath && !f.isFolder);
    const htmlFile =
      (activeDoc?.path.endsWith('.html') || activeDoc?.path.endsWith('.htm') ? activeDoc : null) ||
      debouncedFiles.find((f) => f.path === 'index.html') ||
      debouncedFiles.find((f) => f.path.endsWith('.html') || f.path.endsWith('.htm'));

    if (!htmlFile) {
      if (activeDoc?.path.endsWith('.md')) {
        const lines = activeDoc.content.split('\n').map((line) => {
          if (line.startsWith('# ')) return `<h1 style="font-size:1.5rem;margin:0 0 0.75rem;color:#F5F5F7;">${escapeHtml(line.slice(2))}</h1>`;
          if (line.startsWith('## ')) return `<h2 style="font-size:1.15rem;margin:1rem 0 0.5rem;color:#8B7CFF;">${escapeHtml(line.slice(3))}</h2>`;
          if (line.startsWith('- ')) return `<li style="margin:0.25rem 0;color:#D0D1DC;">${escapeHtml(line.slice(2))}</li>`;
          return `<p style="margin:0.4rem 0;color:#A0A1AD;line-height:1.6;">${escapeHtml(line)}</p>`;
        });
        return {
          previewLabel: `Markdown · ${activeDoc.path}`,
          previewSrcDoc: `<!DOCTYPE html><html><body style="background:#0E0F13;color:#F5F5F7;font-family:system-ui,sans-serif;padding:24px;">${lines.join('')}</body></html>`,
        };
      }
      return null;
    }

    let html = htmlFile.content || '';
    if (!/<html[\s>]/i.test(html)) {
      html = `<!DOCTYPE html><html><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /></head><body>${html}</body></html>`;
    }

    const cssFiles = debouncedFiles.filter((f) => !f.isFolder && f.path.endsWith('.css'));
    const jsFiles = debouncedFiles.filter(
      (f) => !f.isFolder && (f.path.endsWith('.js') || f.path.endsWith('.mjs'))
    );

    html = html.replace(/<link\b[^>]*>/gi, (tag) => {
      const hrefMatch = tag.match(/href=["']([^"']+)["']/i);
      if (!hrefMatch) return tag;
      const ref = normalizeRefPath(hrefMatch[1]);
      const matchedCss = cssFiles.find((c) => c.path === ref || c.name === ref);
      return matchedCss ? `<style data-vcs-file="${escapeHtml(matchedCss.path)}">\n${matchedCss.content}\n</style>` : tag;
    });

    const unlinkedCss = cssFiles.filter((c) => !html.includes(`data-vcs-file="${c.path}"`));
    if (unlinkedCss.length > 0 && unlinkedCss.some((c) => c.path === 'styles.css' || c.path === 'style.css')) {
      const styleTags = unlinkedCss
        .map((c) => `<style data-vcs-file="${escapeHtml(c.path)}">\n${c.content}\n</style>`)
        .join('\n');
      html = html.includes('</head>') ? html.replace('</head>', `${styleTags}\n</head>`) : `${styleTags}\n${html}`;
    }

    html = html.replace(/<script\b([^>]*)><\/script>/gi, (fullTag, attrs) => {
      const srcMatch = String(attrs).match(/src=["']([^"']+)["']/i);
      if (!srcMatch) return fullTag;
      const ref = normalizeRefPath(srcMatch[1]);
      const matchedJs = jsFiles.find((j) => j.path === ref || j.name === ref);
      if (!matchedJs) return fullTag;
      const isModule = /type=["']module["']/i.test(String(attrs));
      return `<script${isModule ? ' type="module"' : ''} data-vcs-file="${escapeHtml(matchedJs.path)}">\n${matchedJs.content}\n<\/script>`;
    });

    const unlinkedPrimaryJs = jsFiles.filter(
      (j) => !html.includes(`data-vcs-file="${j.path}"`) && (j.path === 'script.js' || j.path === 'app.js' || j.path === 'main.js')
    );
    if (unlinkedPrimaryJs.length > 0) {
      const scriptTags = unlinkedPrimaryJs
        .map((j) => `<script data-vcs-file="${escapeHtml(j.path)}">\n${j.content}\n<\/script>`)
        .join('\n');
      html = html.includes('</body>') ? html.replace('</body>', `${scriptTags}\n</body>`) : `${html}\n${scriptTags}`;
    }

    const consoleBridge = `<script>
      (function(){
        const send = (level, args) => {
          try {
            parent.postMessage({ source: 'vcs-preview', level, text: args.map(a => {
              if (typeof a === 'object') { try { return JSON.stringify(a); } catch(e){ return String(a); } }
              return String(a);
            }).join(' ') }, '*');
          } catch(e){}
        };
        const showErr = (msg) => {
          const existing = document.getElementById('__vcs_runtime_err');
          const el = existing || document.createElement('div');
          el.id = '__vcs_runtime_err';
          el.style.cssText = 'position:fixed;bottom:10px;left:10px;right:10px;z-index:99999;background:#241218;color:#F06C79;padding:8px 12px;border-radius:8px;font:12px/1.4 monospace;';
          el.textContent = msg;
          if (!existing && document.body) document.body.appendChild(el);
        };
        const isExtNoise = (msg, src) => {
          const c = (String(msg || '') + ' ' + String(src || '')).toLowerCase();
          return c.includes('chrome-extension://') || c.includes('moz-extension://') || c.includes('safari-extension://') || c.includes('scripts/inpage.js') || c.includes('failed to connect to metamask');
        };
        const origLog = console.log;
        const origErr = console.error;
        const origWarn = console.warn;
        console.log = (...a) => { send('stdout', a); origLog.apply(console, a); };
        console.error = (...a) => { if (a.some((x) => isExtNoise(x, x && x.stack))) return; send('error', a); origErr.apply(console, a); };
        console.warn = (...a) => { send('warn', a); origWarn.apply(console, a); };
        window.addEventListener('error', (ev) => {
          if (isExtNoise(ev.message, (ev.filename || '') + ' ' + (ev.error && ev.error.stack || ''))) {
            ev.preventDefault();
            ev.stopImmediatePropagation();
            return;
          }
          const m = (ev.message || 'Script error') + (ev.lineno ? ' (line ' + ev.lineno + ')' : '');
          send('error', [m]);
          showErr(m);
        }, true);
        window.addEventListener('unhandledrejection', (ev) => {
          const msg = ev.reason && ev.reason.message ? ev.reason.message : String(ev.reason || '');
          const stk = ev.reason && ev.reason.stack ? ev.reason.stack : '';
          if (isExtNoise(msg, stk)) {
            ev.preventDefault();
            ev.stopImmediatePropagation();
            return;
          }
          const m = 'Unhandled Promise Rejection: ' + msg;
          send('error', [m]);
          showErr(m);
        }, true);
      })();
    <\/script>`;

    const finalDoc = html.includes('</head>')
      ? html.replace('</head>', `${consoleBridge}</head>`)
      : `${consoleBridge}${html}`;

    return {
      previewLabel: `Live Preview · ${htmlFile.path}`,
      previewSrcDoc: finalDoc,
    };
  }, [debouncedFiles, activePath]);

  const { previewSrcDoc, previewLabel } = useMemo(() => {
    if (webOrMdPreview) return webOrMdPreview;

    // Live Output Preview for Python / Node / TypeScript classrooms
    const outputLines = terminalLogs
      .filter((l) => l.level === 'stdout' || l.level === 'error' || l.level === 'info')
      .slice(-24);

    const renderedOutput =
      outputLines.length > 0
        ? outputLines
            .map((l) => {
              const color =
                l.level === 'error' ? '#F06C79' : l.level === 'info' ? '#8B7CFF' : '#E6E7EE';
              return `<div style="color:${color};margin-bottom:4px;white-space:pre-wrap;word-break:break-word;">${escapeHtml(l.text)}</div>`;
            })
            .join('')
        : `<div style="color:#71727F;">Waiting for execution. ${
            isInstructor ? 'Click Run to execute the active file.' : 'Live execution output will appear here as the instructor runs code.'
          }</div>`;

    return {
      previewLabel: `Live Output · ${activePath}`,
      previewSrcDoc: `<!DOCTYPE html><html><body style="margin:0;background:#0E0F13;color:#F5F5F7;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;padding:18px;font-size:12.5px;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;padding:10px 14px;border-radius:10px;background:#14151B;">
          <span style="color:#8B7CFF;font-weight:600;">${escapeHtml(activePath || 'workspace')}</span>
          <span style="color:#35C98A;font-size:11px;">Runtime Console Sync</span>
        </div>
        <div style="padding:14px;border-radius:12px;background:#12131A;line-height:1.55;">${renderedOutput}</div>
      </body></html>`,
    };
  }, [webOrMdPreview, terminalLogs, activePath, isInstructor]);

  // Listen for sandboxed iframe console logs
  useEffect(() => {
    const handler = (ev: MessageEvent) => {
      if (ev.data?.source === 'vcs-preview') {
        onAppendPreviewLog(ev.data.level || 'stdout', String(ev.data.text || ''));
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [onAppendPreviewLog]);

  // Apply remote instructor cursor & scroll sync when observing
  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (!editor || !monaco || isInstructor) return;

    if (remoteCursor && remoteCursor.filePath === activePath) {
      decorationsRef.current = editor.deltaDecorations(decorationsRef.current, [
        {
          range: new monaco.Range(
            remoteCursor.lineNumber,
            remoteCursor.column,
            remoteCursor.lineNumber,
            remoteCursor.column + 1
          ),
          options: {
            className: 'vcs-instructor-cursor',
            hoverMessage: { value: `Instructor (${remoteCursor.authorName || 'Live'})` },
          },
        },
      ]);
      if (followInstructor) {
        editor.revealLineInCenterIfOutsideViewport(remoteCursor.lineNumber);
      }
    } else {
      decorationsRef.current = editor.deltaDecorations(decorationsRef.current, []);
    }
  }, [remoteCursor, activePath, isInstructor, followInstructor]);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || isInstructor || !followInstructor) return;
    if (typeof remoteScrollTop === 'number' && remoteScrollTop >= 0) {
      editor.setScrollTop(remoteScrollTop);
    }
  }, [remoteScrollTop, isInstructor, followInstructor]);

  const handleEditorMount: OnMount = (editor, monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;

    monaco.editor.defineTheme('vcs-dark', {
      base: 'vs-dark',
      inherit: true,
      rules: [],
      colors: {
        'editor.background': '#14151B',
        'editor.lineHighlightBackground': '#1B1C24',
        'editorLineNumber.foreground': '#71727F',
        'editorLineNumber.activeForeground': '#8B7CFF',
        'editorCursor.foreground': '#8B7CFF',
      },
    });
    monaco.editor.setTheme('vcs-dark');

    editor.onDidChangeCursorPosition((ev) => {
      if (!canEdit) return;
      onCursorChange({
        filePath: activePath,
        lineNumber: ev.position.lineNumber,
        column: ev.position.column,
      });
    });

    editor.onDidScrollChange((ev) => {
      if (!canEdit) return;
      onScrollChange(ev.scrollTop);
    });
  };

  const executeCliCommand = async (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed || runningCmd) return;
    setTerminalCmd('');
    setHistoryIdx(-1);
    setCmdHistory((prev) => (prev[prev.length - 1] === trimmed ? prev : [...prev.slice(-49), trimmed]));

    if (trimmed === 'clear' || trimmed === 'cls') {
      onClearTerminal();
      return;
    }
    setRunningCmd(true);
    try {
      await onRunTerminalCommand(trimmed);
    } finally {
      setRunningCmd(false);
      terminalInputRef.current?.focus();
    }
  };

  const handleTerminalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeCliCommand(terminalCmd);
  };

  const handleTerminalKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.ctrlKey && e.key.toLowerCase() === 'l') {
      e.preventDefault();
      onClearTerminal();
      return;
    }
    if (e.key === 'ArrowUp') {
      if (cmdHistory.length === 0) return;
      e.preventDefault();
      const nextIdx = historyIdx === -1 ? cmdHistory.length - 1 : Math.max(0, historyIdx - 1);
      setHistoryIdx(nextIdx);
      setTerminalCmd(cmdHistory[nextIdx] || '');
      return;
    }
    if (e.key === 'ArrowDown') {
      if (historyIdx === -1) return;
      e.preventDefault();
      if (historyIdx >= cmdHistory.length - 1) {
        setHistoryIdx(-1);
        setTerminalCmd('');
      } else {
        const nextIdx = historyIdx + 1;
        setHistoryIdx(nextIdx);
        setTerminalCmd(cmdHistory[nextIdx] || '');
      }
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      const parts = terminalCmd.split(/\s+/);
      const last = parts[parts.length - 1] || '';
      if (!last) return;
      const match = files.find(
        (f) => f.path.startsWith(last) || f.name.startsWith(last)
      );
      if (match) {
        parts[parts.length - 1] = match.path;
        setTerminalCmd(parts.join(' '));
      }
    }
  };

  const viewportWidthClass =
    viewportMode === 'mobile'
      ? 'w-[375px] max-w-full mx-auto shadow-2xl rounded-xl'
      : viewportMode === 'tablet'
      ? 'w-[768px] max-w-full mx-auto shadow-2xl rounded-xl'
      : 'w-full';

  const hideEditorOnMobile = mobilePane === 'preview' || mobilePane === 'terminal';
  const hidePreviewOnMobile = mobilePane === 'code' || mobilePane === 'terminal';
  const forceShowPreviewOnMobile = mobilePane === 'preview';
  const hideTerminalOnMobile = mobilePane === 'code' || mobilePane === 'preview';
  const forceShowTerminalOnMobile = mobilePane === 'terminal';
  const displayCwd = terminalCwd ? `~/workspace/${terminalCwd}` : '~/workspace';

  return (
    <div className="flex-1 min-w-0 flex flex-col bg-[#14151B] min-h-0">
      {/* File Tabs + View Toggles */}
      <div className="min-h-[44px] lg:min-h-[40px] bg-[#101116] flex items-center justify-between px-2 py-1 gap-2">
        <div className="flex items-center gap-1 overflow-x-auto min-w-0">
          {openTabs.map((tabPath) => {
            const active = tabPath === activePath;
            const name = tabPath.split('/').pop() || tabPath;
            return (
              <div
                key={tabPath}
                onClick={() => onSelectTab(tabPath)}
                className={`group min-h-[36px] lg:min-h-[30px] flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-mono cursor-pointer transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#1C1D26] text-[#F5F5F7]'
                    : 'text-[#71727F] hover:text-[#A0A1AD] hover:bg-white/[0.03]'
                }`}
              >
                <span className={active ? 'text-[#8B7CFF] font-medium' : ''}>{name}</span>
                {openTabs.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onCloseTab(tabPath);
                    }}
                    className="p-0.5 rounded opacity-70 hover:opacity-100 hover:bg-white/10"
                    aria-label={`Close ${name}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!isInstructor && (
            <label className="flex items-center gap-1.5 text-[11px] text-[#A0A1AD] cursor-pointer px-2 py-1 rounded-lg bg-[#16171F]">
              <input
                type="checkbox"
                checked={followInstructor}
                onChange={(e) => setFollowInstructor(e.target.checked)}
                className="rounded bg-[#14151B] accent-[#8B7CFF]"
              />
              <span className="hidden sm:inline">Follow Instructor</span>
              <span className="sm:hidden">Sync</span>
            </label>
          )}
          <button
            type="button"
            onClick={() => setShowPreview((v) => !v)}
            className={`hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs transition-colors ${
              showPreview ? 'bg-[#8B7CFF]/15 text-[#8B7CFF]' : 'text-[#71727F] hover:text-[#F5F5F7]'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Preview</span>
          </button>
          <button
            type="button"
            onClick={() => setShowTerminal((v) => !v)}
            className={`hidden lg:inline-flex items-center gap-1.5 min-h-[28px] px-2.5 py-1 rounded-lg text-xs transition-colors ${
              showTerminal ? 'bg-[#22232D] text-[#F5F5F7]' : 'text-[#71727F] hover:text-[#F5F5F7]'
            }`}
          >
            <TerminalIcon className="w-3.5 h-3.5" />
            <span>Terminal</span>
          </button>
        </div>
      </div>

      {/* Main Editor + Live Preview Split */}
      <div
        className={`${
          forceShowTerminalOnMobile ? 'hidden lg:flex' : 'flex'
        } flex-1 min-h-0 flex-col lg:flex-row gap-0.5 bg-[#0E0F13]`}
      >
          {/* Monaco Code Editor */}
          {!previewFullscreen && (
            <div
              className={`${
                hideEditorOnMobile ? 'hidden lg:flex' : 'flex'
              } flex-1 min-w-0 min-h-[240px] flex-col relative bg-[#14151B]`}
            >
              {!canEdit && (
                <div className="px-3 py-1.5 bg-[#111218] flex items-center justify-between text-[11px]">
                  <span className="inline-flex items-center gap-1.5 text-[#35C98A] font-medium">
                    <Lock className="w-3 h-3" />
                    <span>Read-Only Live Sync · Watching {instructorName}</span>
                  </span>
                  <span className="text-[#71727F] font-mono hidden sm:inline">{activePath}</span>
                </div>
              )}
              <div className="flex-1 min-h-0 relative">
                <Editor
                  height="100%"
                  path={activeFile?.path || 'index.html'}
                  language={activeFile?.language || 'plaintext'}
                  value={activeFile?.content ?? ''}
                  theme="vcs-dark"
                  onMount={handleEditorMount}
                  onChange={(val) => {
                    if (canEdit && activeFile) {
                      onCodeChange(activeFile.path, val ?? '');
                    }
                  }}
                  options={{
                    readOnly: !canEdit,
                    domReadOnly: !canEdit,
                    fontFamily: 'var(--font-mono), JetBrains Mono, monospace',
                    fontSize: 13,
                    lineHeight: 21,
                    minimap: { enabled: false },
                    automaticLayout: true,
                    scrollBeyondLastLine: false,
                    tabSize: 2,
                    wordWrap: 'on',
                    padding: { top: 12 },
                  }}
                />
              </div>
            </div>
          )}

          {/* Sandboxed Live Application Preview */}
          {(showPreview || forceShowPreviewOnMobile) && (
            <div
              className={`${
                hidePreviewOnMobile ? 'hidden lg:flex' : 'flex'
              } ${
                previewFullscreen
                  ? 'flex-1'
                  : forceShowPreviewOnMobile
                  ? 'flex-1 lg:flex-none lg:w-[44%]'
                  : 'lg:w-[44%]'
              } flex-col bg-[#0E0F13] min-h-[260px]`}
            >
              <div className="min-h-[40px] lg:min-h-[36px] px-3 bg-[#101116] flex items-center justify-between gap-2 shrink-0">
                <span className="text-[11px] font-medium text-[#A0A1AD] truncate">
                  {previewLabel}
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setViewportMode('desktop')}
                    title="Desktop viewport"
                    className={`p-1.5 rounded-lg ${
                      viewportMode === 'desktop' ? 'text-[#8B7CFF] bg-[#8B7CFF]/12' : 'text-[#71727F]'
                    }`}
                  >
                    <Monitor className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewportMode('tablet')}
                    title="Tablet viewport"
                    className={`hidden sm:inline-flex p-1.5 rounded-lg ${
                      viewportMode === 'tablet' ? 'text-[#8B7CFF] bg-[#8B7CFF]/12' : 'text-[#71727F]'
                    }`}
                  >
                    <Tablet className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewportMode('mobile')}
                    title="Mobile viewport"
                    className={`p-1.5 rounded-lg ${
                      viewportMode === 'mobile' ? 'text-[#8B7CFF] bg-[#8B7CFF]/12' : 'text-[#71727F]'
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setManualReloadKey((k) => k + 1)}
                    title="Refresh preview"
                    className="p-1.5 rounded-lg text-[#71727F] hover:text-[#F5F5F7]"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewFullscreen((v) => !v)}
                    title="Toggle fullscreen preview"
                    className="hidden lg:inline-flex p-1.5 rounded-lg text-[#71727F] hover:text-[#F5F5F7]"
                  >
                    {previewFullscreen ? (
                      <Minimize2 className="w-3.5 h-3.5" />
                    ) : (
                      <Maximize2 className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>
              <div className="flex-1 min-h-0 flex flex-col overflow-auto bg-[#0E0F13] p-1">
                <iframe
                  key={`${previewRevision}-${manualReloadKey}`}
                  title="Live Classroom Preview"
                  sandbox="allow-scripts"
                  srcDoc={previewSrcDoc}
                  className={`flex-1 min-h-[280px] border-0 bg-[#0E0F13] ${viewportWidthClass}`}
                />
              </div>
            </div>
          )}
        </div>

      {/* Real-Time VS Code-Style Integrated Terminal */}
      {(showTerminal || forceShowTerminalOnMobile) && !previewFullscreen && (
        <div
          className={`${
            hideTerminalOnMobile
              ? 'hidden lg:flex'
              : forceShowTerminalOnMobile
              ? 'flex-1 min-h-0 flex'
              : 'flex'
          } ${
            forceShowTerminalOnMobile
              ? ''
              : terminalExpanded
              ? 'h-72 shrink-0'
              : 'h-48 shrink-0'
          } bg-[#0B0C10] flex-col`}
        >
          {/* VS Code Terminal Header */}
          <div className="min-h-[38px] px-3 bg-[#101116] flex items-center justify-between gap-2 text-[11px] text-[#A0A1AD] shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="font-semibold tracking-wider uppercase text-[#F5F5F7] inline-flex items-center gap-1.5 shrink-0">
                <TerminalIcon className="w-3.5 h-3.5 text-[#35C98A]" />
                <span>TERMINAL</span>
              </span>
              <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-md bg-[#181922] text-[10px] font-mono text-[#8B7CFF]">
                bash · vcs-sandbox
              </span>
              <span className="hidden md:inline text-[10px] font-mono text-[#71727F] truncate">
                {displayCwd}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {isInstructor && (
                <>
                  <button
                    type="button"
                    onClick={() => executeCliCommand('ls -la')}
                    className="hidden sm:inline-flex items-center px-2 py-1 rounded-lg bg-[#181922] text-[10px] font-mono text-[#A0A1AD] hover:text-[#F5F5F7]"
                    title="List workspace files"
                  >
                    ls -la
                  </button>
                  <button
                    type="button"
                    onClick={onRunCode}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#35C98A]/15 text-[#35C98A] hover:bg-[#35C98A]/25 font-medium"
                  >
                    <Play className="w-3 h-3" />
                    <span>Run File</span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={onClearTerminal}
                className="p-1.5 rounded-lg text-[#71727F] hover:text-[#F5F5F7]"
                title="Clear terminal (Ctrl+L)"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
              {!forceShowTerminalOnMobile && (
                <button
                  type="button"
                  onClick={() => setTerminalExpanded((v) => !v)}
                  className="hidden lg:inline-flex p-1.5 rounded-lg text-[#71727F] hover:text-[#F5F5F7]"
                  title={terminalExpanded ? 'Restore terminal height' : 'Maximize terminal'}
                >
                  {terminalExpanded ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronUp className="w-3.5 h-3.5" />
                  )}
                </button>
              )}
            </div>
          </div>

          {/* Terminal Output Stream */}
          <div
            ref={terminalScrollRef}
            onClick={() => {
              if (isInstructor) terminalInputRef.current?.focus();
            }}
            className="flex-1 overflow-y-auto p-3 font-mono text-xs leading-5 space-y-1 cursor-text"
          >
            {terminalLogs.length === 0 ? (
              <p className="text-[#71727F]">
                {isInstructor
                  ? 'vcs-sandbox initialized. Type "help", "ls -la", "node script.js", or click Run File.'
                  : 'Live classroom terminal ready. Instructor commands and program output stream here in real time.'}
              </p>
            ) : (
              terminalLogs.map((log) => {
                if (log.level === 'cmd') {
                  const splitIdx = log.text.indexOf('$ ');
                  const promptPart = splitIdx !== -1 ? log.text.slice(0, splitIdx + 1) : '';
                  const cmdPart = splitIdx !== -1 ? log.text.slice(splitIdx + 2) : log.text;
                  return (
                    <div key={log.id} className="whitespace-pre-wrap break-words pt-0.5">
                      {promptPart && <span className="text-[#35C98A] font-medium">{promptPart} </span>}
                      <span className="text-[#F5F5F7] font-semibold">{cmdPart}</span>
                    </div>
                  );
                }
                return (
                  <div
                    key={log.id}
                    className={`whitespace-pre-wrap break-words ${
                      log.level === 'error'
                        ? 'text-[#F06C79]'
                        : log.level === 'warn'
                        ? 'text-[#F5B942]'
                        : log.level === 'info'
                        ? 'text-[#8B7CFF]'
                        : 'text-[#E6E7EE]'
                    }`}
                  >
                    {log.text}
                  </div>
                );
              })
            )}
          </div>

          {/* Interactive Shell Prompt (Instructor) / Read-Only Sync Notice (Student) */}
          {isInstructor ? (
            <form
              onSubmit={handleTerminalSubmit}
              className="bg-[#111218] px-3 py-2 flex items-center gap-2 font-mono text-xs shrink-0"
            >
              <span className="text-[#35C98A] font-medium shrink-0">
                instructor@vcs:{displayCwd}$
              </span>
              <input
                ref={terminalInputRef}
                type="text"
                value={terminalCmd}
                onChange={(e) => setTerminalCmd(e.target.value)}
                onKeyDown={handleTerminalKeyDown}
                disabled={runningCmd}
                placeholder='Type command (ls, cd, cat, node, python3, touch, help) · ↑↓ history · Tab'
                className="flex-1 min-w-0 bg-transparent text-[#F5F5F7] placeholder:text-[#71727F]/70 focus:outline-none"
                autoComplete="off"
                spellCheck={false}
              />
              {runningCmd && (
                <span className="text-[10px] text-[#8B7CFF] shrink-0">running...</span>
              )}
            </form>
          ) : (
            <div className="bg-[#111218] px-3 py-1.5 flex items-center justify-between text-[11px] font-mono text-[#71727F] shrink-0">
              <span className="inline-flex items-center gap-1.5">
                <Lock className="w-3 h-3 text-[#8B7CFF]" />
                <span>Read-Only Live Terminal · Streaming {instructorName}&apos;s shell</span>
              </span>
              <span className="hidden sm:inline text-[#35C98A]">Synced</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
