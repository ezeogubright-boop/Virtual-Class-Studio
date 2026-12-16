// app/api/v1/projects/[id]/run/route.ts
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { and, eq } from 'drizzle-orm';
import { db } from '@/src/db/index.ts';
import { classrooms, projectFiles, projects } from '@/src/db/schema.ts';
import { authenticateRequest } from '@/src/lib/auth-server.ts';
import { getRealtimeHub } from '@/src/lib/realtime-hub.ts';

const execFileAsync = promisify(execFile);

const runSchema = z.object({
  entryPath: z.string().max(180).optional(),
  command: z.string().max(500).optional(),
  cwd: z.string().max(180).optional(),
});

function inferLanguage(filePath: string): string {
  const ext = filePath.split('.').pop()?.toLowerCase() || '';
  const map: Record<string, string> = {
    html: 'html',
    htm: 'html',
    css: 'css',
    js: 'javascript',
    jsx: 'javascript',
    mjs: 'javascript',
    ts: 'typescript',
    tsx: 'typescript',
    json: 'json',
    py: 'python',
    java: 'java',
    kt: 'kotlin',
    php: 'php',
    sql: 'sql',
    md: 'markdown',
  };
  return map[ext] || 'plaintext';
}

function tokenizeCommand(input: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (quote) {
      if (ch === '\\' && quote === '"' && i + 1 < input.length) {
        current += input[i + 1];
        i += 1;
      } else if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (current.length > 0) tokens.push(current);
  return tokens;
}

function normalizeWorkspacePath(cwd: string, target: string): string | null {
  const joined = target.startsWith('/')
    ? path.posix.normalize(target)
    : path.posix.normalize(path.posix.join('/', cwd || '', target));
  const clean = joined.replace(/^\/+/, '');
  if (clean.split('/').some((seg) => seg === '..')) return null;
  return clean === '.' ? '' : clean;
}

async function runIsolatedProcess(
  binary: string,
  args: string[],
  cwd: string
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  try {
    const { stdout, stderr } = await execFileAsync(binary, args, {
      cwd,
      timeout: 5000,
      maxBuffer: 256 * 1024,
      env: {
        NODE_ENV: 'production',
        PATH: '/usr/local/bin:/usr/bin:/bin',
        HOME: cwd,
        TMPDIR: cwd,
        NODE_NO_WARNINGS: '1',
      },
    });
    return { stdout: stdout || '', stderr: stderr || '', exitCode: 0 };
  } catch (err: unknown) {
    const e = err as {
      stdout?: string;
      stderr?: string;
      code?: number | string;
      killed?: boolean;
      message?: string;
    };
    const timeoutMsg = e.killed ? '\n[Execution timed out after 5s limit]' : '';
    return {
      stdout: e.stdout || '',
      stderr: (e.stderr || e.message || 'Execution error') + timeoutMsg,
      exitCode: typeof e.code === 'number' ? e.code : 1,
    };
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  let tempDir: string | null = null;
  try {
    const user = await authenticateRequest(req);
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { id } = await context.params;
    const projectId = Number(id);
    const [proj] = await db.select().from(projects).where(eq(projects.id, projectId)).limit(1);
    if (!proj) return NextResponse.json({ error: 'Project not found.' }, { status: 404 });

    const [cls] = await db
      .select()
      .from(classrooms)
      .where(eq(classrooms.id, proj.classroomId))
      .limit(1);
    if (!cls || (cls.instructorId !== user.id && user.role !== 'admin')) {
      return NextResponse.json(
        { error: 'Only the instructor can execute classroom code.' },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const parsed = runSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid execution request.' }, { status: 400 });
    }

    const files = await db
      .select()
      .from(projectFiles)
      .where(eq(projectFiles.projectId, projectId));

    // Materialize project files inside an isolated ephemeral temp directory
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'vcs-sandbox-'));
    for (const f of files) {
      const target = path.resolve(tempDir, f.path);
      if (!target.startsWith(tempDir + path.sep)) continue;
      if (f.isFolder) {
        await fs.mkdir(target, { recursive: true });
      } else {
        await fs.mkdir(path.dirname(target), { recursive: true });
        await fs.writeFile(target, f.content, 'utf8');
      }
    }

    const hub = getRealtimeHub();
    const rt = hub.getRoomRuntime(cls.id);
    const currentCwd =
      typeof parsed.data.cwd === 'string' ? normalizeWorkspacePath('', parsed.data.cwd) ?? '' : rt.terminalCwd;
    const promptPrefix = currentCwd ? `~/workspace/${currentCwd}` : '~/workspace';
    const cmd = (parsed.data.command || '').trim();

    if (cmd) {
      hub.appendTerminalLog(cls.id, 'cmd', `instructor@vcs:${promptPrefix}$ ${cmd}`);
      const tokens = tokenizeCommand(cmd);
      const bin = tokens[0] || '';
      const args = tokens.slice(1);

      if (bin === 'help') {
        const msg = [
          'Virtual Class Studio Sandbox Terminal — Supported Commands:',
          '  pwd, cd <dir>, ls [-la], cat <file>, head [-n N] <file>, tail [-n N] <file>',
          '  touch <file>, mkdir <dir>, rm <file>, echo "<text>" [> <file>]',
          '  node <file.js>, node -e "<code>", node -v',
          '  python3 <file.py>, python3 -c "<code>", python3 --version',
          '  whoami, uname [-a], date, which <bin>, clear',
        ].join('\n');
        hub.appendTerminalLog(cls.id, 'info', msg);
        return NextResponse.json({ stdout: msg, stderr: '', exitCode: 0, cwd: currentCwd });
      }

      if (bin === 'pwd') {
        const out = currentCwd ? `/workspace/${currentCwd}` : '/workspace';
        hub.appendTerminalLog(cls.id, 'stdout', out);
        return NextResponse.json({ stdout: out, stderr: '', exitCode: 0, cwd: currentCwd });
      }

      if (bin === 'whoami') {
        hub.appendTerminalLog(cls.id, 'stdout', 'instructor');
        return NextResponse.json({ stdout: 'instructor', stderr: '', exitCode: 0, cwd: currentCwd });
      }

      if (bin === 'uname') {
        const out = args.includes('-a')
          ? 'Linux vcs-sandbox 6.8.0-studio x86_64 GNU/Linux'
          : 'Linux';
        hub.appendTerminalLog(cls.id, 'stdout', out);
        return NextResponse.json({ stdout: out, stderr: '', exitCode: 0, cwd: currentCwd });
      }

      if (bin === 'date') {
        const out = new Date().toUTCString();
        hub.appendTerminalLog(cls.id, 'stdout', out);
        return NextResponse.json({ stdout: out, stderr: '', exitCode: 0, cwd: currentCwd });
      }

      if (bin === 'which') {
        const targetBin = args[0] || '';
        const foundPath =
          targetBin === 'node'
            ? '/usr/local/bin/node'
            : targetBin === 'python3' || targetBin === 'python'
            ? '/usr/bin/python3'
            : '';
        if (foundPath) {
          hub.appendTerminalLog(cls.id, 'stdout', foundPath);
          return NextResponse.json({ stdout: foundPath, stderr: '', exitCode: 0, cwd: currentCwd });
        }
        const err = `${targetBin} not found`;
        hub.appendTerminalLog(cls.id, 'error', err);
        return NextResponse.json({ stdout: '', stderr: err, exitCode: 1, cwd: currentCwd });
      }

      if (bin === 'cd') {
        const dest = args[0] || '';
        if (!dest || dest === '~' || dest === '/') {
          rt.terminalCwd = '';
          hub.broadcastToRoom(cls.id, 'terminal:cwd', { cwd: '' });
          return NextResponse.json({ stdout: '', stderr: '', exitCode: 0, cwd: '' });
        }
        const nextPath = normalizeWorkspacePath(currentCwd, dest);
        if (nextPath === null) {
          const err = `cd: ${dest}: Permission denied`;
          hub.appendTerminalLog(cls.id, 'error', err);
          return NextResponse.json({ stdout: '', stderr: err, exitCode: 1, cwd: currentCwd });
        }
        if (nextPath === '') {
          rt.terminalCwd = '';
          hub.broadcastToRoom(cls.id, 'terminal:cwd', { cwd: '' });
          return NextResponse.json({ stdout: '', stderr: '', exitCode: 0, cwd: '' });
        }
        const dirExists = files.some(
          (f) => (f.isFolder && f.path === nextPath) || f.path.startsWith(`${nextPath}/`)
        );
        if (!dirExists) {
          const err = `cd: ${dest}: No such directory`;
          hub.appendTerminalLog(cls.id, 'error', err);
          return NextResponse.json({ stdout: '', stderr: err, exitCode: 1, cwd: currentCwd });
        }
        rt.terminalCwd = nextPath;
        hub.broadcastToRoom(cls.id, 'terminal:cwd', { cwd: nextPath });
        return NextResponse.json({ stdout: '', stderr: '', exitCode: 0, cwd: nextPath });
      }

      if (bin === 'ls' || bin === 'll') {
        const longFormat = bin === 'll' || args.some((a) => a.startsWith('-') && a.includes('l'));
        const dirArg = args.find((a) => !a.startsWith('-')) || '';
        const targetDir = dirArg ? normalizeWorkspacePath(currentCwd, dirArg) : currentCwd;
        if (targetDir === null) {
          const err = `ls: cannot access '${dirArg}': Permission denied`;
          hub.appendTerminalLog(cls.id, 'error', err);
          return NextResponse.json({ stdout: '', stderr: err, exitCode: 1, cwd: currentCwd });
        }

        const directEntries = new Map<string, { isFolder: boolean; size: number; updatedAt?: Date }>();
        for (const f of files) {
          const rel = targetDir
            ? f.path.startsWith(`${targetDir}/`)
              ? f.path.slice(targetDir.length + 1)
              : null
            : f.path;
          if (!rel) continue;
          const firstSeg = rel.split('/')[0];
          const isSubFolder = rel.includes('/') || f.isFolder;
          const existing = directEntries.get(firstSeg);
          if (!existing || !isSubFolder) {
            directEntries.set(firstSeg, {
              isFolder: isSubFolder,
              size: isSubFolder ? 4096 : Buffer.byteLength(f.content || '', 'utf8'),
              updatedAt: f.updatedAt,
            });
          }
        }

        const sortedNames = Array.from(directEntries.keys()).sort((a, b) => a.localeCompare(b));
        const list = longFormat
          ? sortedNames
              .map((name) => {
                const entry = directEntries.get(name)!;
                const perm = entry.isFolder ? 'drwxr-xr-x' : '-rw-r--r--';
                const sizeStr = String(entry.size).padStart(6, ' ');
                const dateStr = (entry.updatedAt ? new Date(entry.updatedAt) : new Date())
                  .toISOString()
                  .slice(0, 16)
                  .replace('T', ' ');
                return `${perm}  1 instructor studio ${sizeStr} ${dateStr} ${name}${
                  entry.isFolder ? '/' : ''
                }`;
              })
              .join('\n')
          : sortedNames
              .map((name) => (directEntries.get(name)!.isFolder ? `${name}/` : name))
              .join('  ');

        hub.appendTerminalLog(cls.id, 'stdout', list || '(empty directory)');
        return NextResponse.json({ stdout: list, stderr: '', exitCode: 0, cwd: currentCwd });
      }

      if (bin === 'cat' || bin === 'head' || bin === 'tail') {
        let lineCount = 10;
        let fileArg = '';
        for (let i = 0; i < args.length; i += 1) {
          if (args[i] === '-n' && args[i + 1]) {
            lineCount = Math.max(1, Math.min(200, Number(args[i + 1]) || 10));
            i += 1;
          } else if (!args[i].startsWith('-')) {
            fileArg = args[i];
          }
        }
        const resolved = fileArg ? normalizeWorkspacePath(currentCwd, fileArg) : null;
        const matched = resolved ? files.find((f) => f.path === resolved && !f.isFolder) : null;
        if (!matched) {
          const err = `${bin}: ${fileArg || ''}: No such file in workspace`;
          hub.appendTerminalLog(cls.id, 'error', err);
          return NextResponse.json({ stdout: '', stderr: err, exitCode: 1, cwd: currentCwd });
        }
        const lines = matched.content.split('\n');
        const out =
          bin === 'head'
            ? lines.slice(0, lineCount).join('\n')
            : bin === 'tail'
            ? lines.slice(-lineCount).join('\n')
            : matched.content;
        hub.appendTerminalLog(cls.id, 'stdout', out || '(empty file)');
        return NextResponse.json({ stdout: out, stderr: '', exitCode: 0, cwd: currentCwd });
      }

      if (bin === 'echo') {
        const redirectIdx = args.indexOf('>');
        if (redirectIdx !== -1 && args[redirectIdx + 1]) {
          const textToWrite = args.slice(0, redirectIdx).join(' ');
          const targetRel = normalizeWorkspacePath(currentCwd, args[redirectIdx + 1]);
          if (!targetRel) {
            const err = 'echo: Invalid file path';
            hub.appendTerminalLog(cls.id, 'error', err);
            return NextResponse.json({ stdout: '', stderr: err, exitCode: 1, cwd: currentCwd });
          }
          const existingFile = files.find((f) => f.path === targetRel && !f.isFolder);
          if (existingFile) {
            const [updated] = await db
              .update(projectFiles)
              .set({ content: textToWrite, updatedAt: new Date() })
              .where(eq(projectFiles.id, existingFile.id))
              .returning();
            hub.broadcastToRoom(cls.id, 'project:file-updated', updated);
          } else {
            const parts = targetRel.split('/');
            const [created] = await db
              .insert(projectFiles)
              .values({
                projectId,
                path: targetRel,
                name: parts[parts.length - 1],
                isFolder: false,
                parentPath: parts.slice(0, -1).join('/'),
                language: inferLanguage(targetRel),
                content: textToWrite,
              })
              .returning();
            hub.broadcastToRoom(cls.id, 'project:file-created', created);
          }
          hub.appendTerminalLog(cls.id, 'info', `Wrote ${textToWrite.length} bytes to ${targetRel}`);
          return NextResponse.json({ stdout: '', stderr: '', exitCode: 0, cwd: currentCwd });
        }
        const out = args.join(' ');
        hub.appendTerminalLog(cls.id, 'stdout', out);
        return NextResponse.json({ stdout: out, stderr: '', exitCode: 0, cwd: currentCwd });
      }

      if (bin === 'touch' || bin === 'mkdir') {
        const rawTarget = args.find((a) => !a.startsWith('-'));
        const targetRel = rawTarget ? normalizeWorkspacePath(currentCwd, rawTarget) : null;
        if (!targetRel) {
          const err = `${bin}: missing valid operand`;
          hub.appendTerminalLog(cls.id, 'error', err);
          return NextResponse.json({ stdout: '', stderr: err, exitCode: 1, cwd: currentCwd });
        }
        const existingFile = files.find((f) => f.path === targetRel);
        if (!existingFile) {
          const parts = targetRel.split('/');
          const [created] = await db
            .insert(projectFiles)
            .values({
              projectId,
              path: targetRel,
              name: parts[parts.length - 1],
              isFolder: bin === 'mkdir',
              parentPath: parts.slice(0, -1).join('/'),
              language: bin === 'mkdir' ? 'plaintext' : inferLanguage(targetRel),
              content: '',
            })
            .returning();
          hub.broadcastToRoom(cls.id, 'project:file-created', created);
        }
        hub.appendTerminalLog(
          cls.id,
          'info',
          `${bin === 'mkdir' ? 'Created directory' : 'Created file'}: ${targetRel}`
        );
        return NextResponse.json({ stdout: '', stderr: '', exitCode: 0, cwd: currentCwd });
      }

      if (bin === 'rm') {
        const rawTarget = args.find((a) => !a.startsWith('-'));
        const targetRel = rawTarget ? normalizeWorkspacePath(currentCwd, rawTarget) : null;
        const matched = targetRel ? files.find((f) => f.path === targetRel) : null;
        if (!matched) {
          const err = `rm: cannot remove '${rawTarget || ''}': No such file`;
          hub.appendTerminalLog(cls.id, 'error', err);
          return NextResponse.json({ stdout: '', stderr: err, exitCode: 1, cwd: currentCwd });
        }
        await db
          .delete(projectFiles)
          .where(and(eq(projectFiles.id, matched.id), eq(projectFiles.projectId, projectId)));
        hub.broadcastToRoom(cls.id, 'project:file-deleted', {
          fileId: matched.id,
          path: matched.path,
        });
        hub.appendTerminalLog(cls.id, 'info', `Removed ${matched.path}`);
        return NextResponse.json({ stdout: '', stderr: '', exitCode: 0, cwd: currentCwd });
      }

      if (bin === 'node' && (args[0] === '-v' || args[0] === '--version')) {
        const res = await runIsolatedProcess('node', ['-v'], tempDir);
        hub.appendTerminalLog(cls.id, 'stdout', res.stdout.trim());
        return NextResponse.json({ ...res, cwd: currentCwd });
      }

      if ((bin === 'python3' || bin === 'python') && (args[0] === '--version' || args[0] === '-V')) {
        const res = await runIsolatedProcess('python3', ['--version'], tempDir);
        hub.appendTerminalLog(cls.id, 'stdout', (res.stdout || res.stderr).trim());
        return NextResponse.json({ ...res, cwd: currentCwd });
      }

      if (bin === 'node' && args[0] === '-e' && args[1]) {
        const res = await runIsolatedProcess('node', ['-e', args.slice(1).join(' ')], tempDir);
        if (res.stdout) hub.appendTerminalLog(cls.id, 'stdout', res.stdout.trimEnd());
        if (res.stderr) hub.appendTerminalLog(cls.id, 'error', res.stderr.trimEnd());
        return NextResponse.json({ ...res, cwd: currentCwd });
      }

      if ((bin === 'python3' || bin === 'python') && args[0] === '-c' && args[1]) {
        const res = await runIsolatedProcess('python3', ['-c', args.slice(1).join(' ')], tempDir);
        if (res.stdout) hub.appendTerminalLog(cls.id, 'stdout', res.stdout.trimEnd());
        if (res.stderr) hub.appendTerminalLog(cls.id, 'error', res.stderr.trimEnd());
        return NextResponse.json({ ...res, cwd: currentCwd });
      }

      if ((bin === 'node' || bin === 'python3' || bin === 'python' || bin === 'tsx') && args[0] && !args[0].startsWith('-')) {
        const rel = normalizeWorkspacePath(currentCwd, args[0]);
        if (!rel) {
          return NextResponse.json({ error: 'Path outside workspace.' }, { status: 400 });
        }
        const target = path.resolve(tempDir, rel);
        if (!target.startsWith(tempDir + path.sep)) {
          return NextResponse.json({ error: 'Path outside workspace.' }, { status: 400 });
        }
        const actualBin =
          bin === 'python'
            ? 'python3'
            : bin === 'tsx'
            ? path.resolve(process.cwd(), 'node_modules/.bin/tsx')
            : bin;
        const res = await runIsolatedProcess(actualBin, [target], tempDir);
        if (res.stdout) hub.appendTerminalLog(cls.id, 'stdout', res.stdout.trimEnd());
        if (res.stderr) hub.appendTerminalLog(cls.id, 'error', res.stderr.trimEnd());
        hub.appendTerminalLog(
          cls.id,
          res.exitCode === 0 ? 'info' : 'error',
          `[Process exited with code ${res.exitCode}]`
        );
        return NextResponse.json({ ...res, cwd: currentCwd });
      }

      const denied = `bash: ${bin}: command not allowed in classroom sandbox. Type "help" for supported commands.`;
      hub.appendTerminalLog(cls.id, 'warn', denied);
      return NextResponse.json({ stdout: '', stderr: denied, exitCode: 127, cwd: currentCwd });
    }

    // Run active/entry file
    const entryPath = parsed.data.entryPath || proj.activeFilePath;
    const entryFile = files.find((f) => f.path === entryPath && !f.isFolder);
    if (!entryFile) {
      return NextResponse.json({ error: 'Entry file not found.' }, { status: 404 });
    }

    if (entryFile.path.endsWith('.py')) {
      const target = path.resolve(tempDir, entryFile.path);
      hub.appendTerminalLog(cls.id, 'cmd', `instructor@vcs:~/workspace$ python3 ${entryFile.path}`);
      const res = await runIsolatedProcess('python3', [target], tempDir);
      if (res.stdout) hub.appendTerminalLog(cls.id, 'stdout', res.stdout.trimEnd());
      if (res.stderr) hub.appendTerminalLog(cls.id, 'error', res.stderr.trimEnd());
      hub.appendTerminalLog(
        cls.id,
        res.exitCode === 0 ? 'info' : 'error',
        `[Process exited with code ${res.exitCode}]`
      );
      return NextResponse.json({ ...res, cwd: currentCwd });
    }

    if (entryFile.path.endsWith('.ts') || entryFile.path.endsWith('.tsx')) {
      if (entryFile.content.includes('document.') || entryFile.content.includes('window.')) {
        hub.appendTerminalLog(cls.id, 'cmd', `instructor@vcs:~/workspace$ preview --sync ${entryFile.path}`);
        hub.appendTerminalLog(cls.id, 'info', `Live Web Preview synchronized (${entryFile.path})`);
        hub.broadcastToRoom(cls.id, 'preview:updated', { revision: Date.now() });
        return NextResponse.json({
          stdout: `Browser preview synchronized (${entryFile.path})`,
          stderr: '',
          exitCode: 0,
          mode: 'web-preview',
          cwd: currentCwd,
        });
      }
      const target = path.resolve(tempDir, entryFile.path);
      const tsxBin = path.resolve(process.cwd(), 'node_modules/.bin/tsx');
      hub.appendTerminalLog(cls.id, 'cmd', `instructor@vcs:~/workspace$ tsx ${entryFile.path}`);
      const res = await runIsolatedProcess(tsxBin, [target], tempDir);
      if (res.stdout) hub.appendTerminalLog(cls.id, 'stdout', res.stdout.trimEnd());
      if (res.stderr) hub.appendTerminalLog(cls.id, 'error', res.stderr.trimEnd());
      hub.appendTerminalLog(
        cls.id,
        res.exitCode === 0 ? 'info' : 'error',
        `[Process exited with code ${res.exitCode}]`
      );
      return NextResponse.json({ ...res, cwd: currentCwd });
    }

    if (entryFile.path.endsWith('.js') || entryFile.path.endsWith('.mjs')) {
      if (entryFile.content.includes('document.') || entryFile.content.includes('window.')) {
        hub.appendTerminalLog(cls.id, 'cmd', `instructor@vcs:~/workspace$ preview --sync ${entryFile.path}`);
        hub.appendTerminalLog(cls.id, 'info', `Live Web Preview synchronized (${entryFile.path})`);
        hub.broadcastToRoom(cls.id, 'preview:updated', { revision: Date.now() });
        return NextResponse.json({
          stdout: 'Browser preview synchronized to all connected students.',
          stderr: '',
          exitCode: 0,
          mode: 'web-preview',
          cwd: currentCwd,
        });
      }
      const target = path.resolve(tempDir, entryFile.path);
      hub.appendTerminalLog(cls.id, 'cmd', `instructor@vcs:~/workspace$ node ${entryFile.path}`);
      const res = await runIsolatedProcess('node', [target], tempDir);
      if (res.stdout) hub.appendTerminalLog(cls.id, 'stdout', res.stdout.trimEnd());
      if (res.stderr) hub.appendTerminalLog(cls.id, 'error', res.stderr.trimEnd());
      hub.appendTerminalLog(
        cls.id,
        res.exitCode === 0 ? 'info' : 'error',
        `[Process exited with code ${res.exitCode}]`
      );
      return NextResponse.json({ ...res, cwd: currentCwd });
    }

    // HTML / CSS / Markdown -> trigger live preview refresh
    hub.appendTerminalLog(cls.id, 'cmd', `instructor@vcs:~/workspace$ preview --sync ${entryFile.path}`);
    hub.appendTerminalLog(cls.id, 'info', `Live Preview updated from ${entryFile.path}`);
    hub.broadcastToRoom(cls.id, 'preview:updated', { revision: Date.now() });
    return NextResponse.json({
      stdout: `Preview synchronized from ${entryFile.path}`,
      stderr: '',
      exitCode: 0,
      mode: 'web-preview',
      cwd: currentCwd,
    });
  } catch (error) {
    console.error('Sandbox run error:', error);
    return NextResponse.json({ error: 'Execution sandbox failed.' }, { status: 500 });
  } finally {
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}
